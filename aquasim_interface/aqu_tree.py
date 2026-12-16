# AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-16T12:00:00Z | Human review: pending
"""Read, change and write AQUASIM 2.1g system files (.aqu).

An .aqu file is a header followed by a tree of brace groups, wrapped into
lines of 62 characters. A group's content is either text (``{b_H}``) or a
sequence of groups. This module parses the tree, offers a few targeted
changes and writes the file back. Unchanged files are written back byte for
byte (tested). The field positions are the ones verified against AQUASIM
printouts by the model viewer (tools/model_viewer.html):

* constant variable ``CONSTVAR``: {1}{name}{description}{unit}{value}{stdev}{min}{max}{sens}{fit}
* biofilm reactor ``FILMCOMP``: field 21 = number of grid points, field 22 = high resolution
* calculation ``CALC``: {2}{name}{description}{number}{initial time}{FALSE}{{step}{n}...}{sim}{sens}

Only these objects are changed. Everything else is kept as read.
"""
from __future__ import annotations

from dataclasses import dataclass
import math
from pathlib import Path

LINE = 62
# Smallest number of grid points AQUASIM 2.1g accepts for a biofilm compartment
# (7 grid points = 5 volumes; tested 2026-12-16: 5 grid points -> "problem during reading loadfile").
MIN_GRID_POINTS = 7


class AquFormatError(ValueError):
    """The file does not have the expected AQUASIM structure."""


def _parse(body: str) -> list:
    pos = 0

    def group():
        nonlocal pos
        if body[pos] != "{":
            raise AquFormatError(f"Expected '{{' at position {pos}")
        pos += 1
        if pos < len(body) and body[pos] == "{":
            items = []
            while pos < len(body) and body[pos] == "{":
                items.append(group())
            if pos >= len(body) or body[pos] != "}":
                raise AquFormatError(f"Expected '}}' at position {pos}")
            pos += 1
            return items
        end = body.find("}", pos)
        opening = body.find("{", pos)
        if end < 0:
            raise AquFormatError("Unbalanced braces.")
        if 0 <= opening < end:
            raise AquFormatError(f"Mixed text and groups at position {pos}")
        text = body[pos:end]
        pos = end + 1
        return text

    out = []
    while pos < len(body) and body[pos] == "{":
        out.append(group())
    if pos != len(body):
        raise AquFormatError(f"Unexpected text after position {pos}")
    return out


def _text(node) -> str:
    if isinstance(node, list):
        return "{" + "".join(_text(x) for x in node) + "}"
    return "{" + node + "}"


def aquasim_number(value: float | str) -> str:
    """A number as AQUASIM 2.1g writes and prints it (C ``%g`` style with a
    three-digit exponent): 3.0 -> "3", 0.00002 -> "2e-005", 1e6 -> "1000000".
    Checked against AQUASIM printouts for values with up to 6 significant digits."""
    x = float(value)
    if not math.isfinite(x):
        raise ValueError(f"Not a finite number: {value}")
    if x == 0:
        return "0"
    exponent = int(f"{x:e}".split("e")[1])
    if exponent < -4 or exponent >= 15:
        mantissa, exp = f"{x:.14e}".split("e")
        mantissa = mantissa.rstrip("0").rstrip(".")
        exp = int(exp)
        return f"{mantissa}e{'-' if exp < 0 else '+'}{abs(exp):03d}"
    text = f"{x:.15g}"
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text


@dataclass
class Constant:
    name: str
    description: str
    unit: str
    value: float
    minimum: float
    maximum: float
    sensitivity: bool


@dataclass
class BiofilmCompartment:
    name: str
    grid_points: int


@dataclass
class Calculation:
    name: str
    number: int
    initial_time: float
    steps: list[tuple[float, int]]
    active: bool

    @property
    def end_time(self) -> float:
        return self.initial_time + sum(size * n for size, n in self.steps)


class AquModel:
    """An AQUASIM system file as a tree of brace groups."""

    def __init__(self, text: str):
        start = text.find("{AQUASYS}")
        if start < 0:
            raise AquFormatError("Not an AQUASIM system file (no {AQUASYS} found).")
        self.header = text[:start]
        self.eol = "\r\n" if "\r\n" in text else "\n"
        body = text[start:].replace("\r", "").replace("\n", "")
        self.tree = _parse(body)
        if not self.tree or self.tree[0] != "AQUASYS":
            raise AquFormatError("Unexpected start of file.")

    # ------------------------------------------------------------- file I/O

    @classmethod
    def read(cls, path: str | Path) -> "AquModel":
        return cls(Path(path).read_bytes().decode("latin-1"))

    def text(self) -> str:
        body = "".join(_text(x) for x in self.tree)
        lines = [body[i:i + LINE] for i in range(0, len(body), LINE)]
        return self.header + self.eol.join(lines) + self.eol

    def write(self, path: str | Path) -> Path:
        path = Path(path)
        path.write_bytes(self.text().encode("latin-1"))
        return path

    # ------------------------------------------------------------- sections

    def _section(self, tag: str) -> list:
        system = self.tree[1]
        for i in range(0, len(system) - 1, 2):
            if system[i] == tag:
                content = system[i + 1]
                return content if isinstance(content, list) else []
        raise AquFormatError(f"Section {tag} not found.")

    def _objects(self, section: str, tag: str) -> list[list]:
        items = self._section(section)
        return [items[i + 1] for i in range(0, len(items) - 1, 2)
                if items[i] == tag and isinstance(items[i + 1], list)]

    def _find(self, section: str, tag: str, name: str) -> list:
        for fields in self._objects(section, tag):
            if fields[1] == name:
                return fields
        raise KeyError(f"No {tag} named {name!r} in the model.")

    # ------------------------------------------------------------ constants

    def constants(self) -> list[Constant]:
        return [Constant(f[1], f[2], f[3], float(f[4]), float(f[6]), float(f[7]), f[8] == "TRUE")
                for f in self._objects("VARSYS", "CONSTVAR")]

    def get_constant(self, name: str) -> float:
        return float(self._find("VARSYS", "CONSTVAR", name)[4])

    def set_constant(self, name: str, value: float) -> None:
        fields = self._find("VARSYS", "CONSTVAR", name)
        low, high = float(fields[6]), float(fields[7])
        if not low <= float(value) <= high:
            raise ValueError(f"{name} = {value} is outside its range [{fields[6]}, {fields[7]}] in the model.")
        fields[4] = aquasim_number(value)

    # ------------------------------------------------- biofilm compartments

    def biofilm_compartments(self) -> list[BiofilmCompartment]:
        return [BiofilmCompartment(f[1], int(f[21])) for f in self._objects("COMPSYS", "FILMCOMP")]

    def get_grid_points(self, compartment: str) -> int:
        return int(self._find("COMPSYS", "FILMCOMP", compartment)[21])

    def set_grid_points(self, compartment: str, number: int) -> None:
        if int(number) != number or number < MIN_GRID_POINTS:
            raise ValueError(f"The number of grid points must be a whole number of at least {MIN_GRID_POINTS} "
                             "(AQUASIM 2.1g does not read fewer).")
        self._find("COMPSYS", "FILMCOMP", compartment)[21] = str(int(number))

    # --------------------------------------------------------- calculations

    def calculations(self) -> list[Calculation]:
        out = []
        for f in self._objects("CALCSYS", "CALC"):
            raw = f[6] if isinstance(f[6], list) else []
            steps = [(float(raw[i]), int(raw[i + 1])) for i in range(0, len(raw) - 1, 2)]
            out.append(Calculation(f[1], int(f[3]), float(f[4]), steps, f[7] == "TRUE"))
        return out

    def set_end_time(self, number: int, end_time: float) -> list[tuple[float, int]]:
        """Change the end time of calculation ``number`` by changing its output steps:
        the steps are kept up to the new end; a longer calculation continues with the
        size of the last step; a remainder smaller than one step becomes a last step
        of its own. Returns the new steps."""
        for f in self._objects("CALCSYS", "CALC"):
            if int(f[3]) != int(number):
                continue
            t0 = float(f[4])
            if not end_time > t0:
                raise ValueError(f"End time {end_time} must be after the initial time {t0:g}.")
            raw = f[6] if isinstance(f[6], list) else []
            steps = [(float(raw[i]), int(raw[i + 1])) for i in range(0, len(raw) - 1, 2)]
            if not steps:
                raise ValueError(f"Calculation {number} has no output steps.")
            new, t = [], t0
            for size, n in steps:
                k = min(n, int(math.floor((end_time - t) / size + 1e-9)))
                if k > 0:
                    new.append((size, k))
                    t += k * size
                if k < n:
                    break
            size = steps[-1][0]
            if end_time - t > 1e-9 * max(1.0, abs(end_time)):
                k = int(math.floor((end_time - t) / size + 1e-9))
                if k > 0:
                    if new and new[-1][0] == size:
                        new[-1] = (size, new[-1][1] + k)
                    else:
                        new.append((size, k))
                    t += k * size
                rest = end_time - t
                if rest > 1e-9 * max(1.0, abs(end_time)):
                    new.append((rest, 1))
            f[6] = [x for size, n in new for x in (aquasim_number(size), str(n))]
            return new
        raise KeyError(f"No calculation with number {number} in the model.")

    # ------------------------------------------------------- variable names

    def variable_names(self) -> list[str]:
        items = self._section("VARSYS")
        return [items[i + 1][1] for i in range(0, len(items) - 1, 2) if isinstance(items[i + 1], list)]

    def compartment_names(self) -> list[str]:
        items = self._section("COMPSYS")
        return [items[i + 1][1] for i in range(0, len(items) - 1, 2) if isinstance(items[i + 1], list)]
