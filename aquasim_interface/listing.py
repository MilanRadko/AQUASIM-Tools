"""Read AQUASIM list files (.lis) exported from plot definitions.

AQUASIM's "List" function (GUI or batch -l) writes the data of one or more
plot definitions as tab-separated text. Each plot block starts with a line of
asterisks, the header "AQUASIM Version ... - List File", a "Name of plot:"
line and seven metadata rows (Type, Variable, Parameter, CalcNum, Compart.,
Zone, Time/Space, Unit, Legend), followed by data rows of argument/value
pairs, one pair per curve.

The reader is independent of the model equations. It is used as an
independent reference (e.g. a GUI listing) for batch (-r) results.
"""

# AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-03T19:35:35Z | Human review: pending

from pathlib import Path
import math

_METADATA_ROWS = (
    "Type:", "Variable:", "Parameter:", "CalcNum:", "Compart.:",
    "Zone:", "Time/Space:", "Unit:", "Legend:",
)


def _split(line: str) -> list[str]:
    return line.rstrip("\r\n").split("\t")


def _number(text: str, context: str) -> float:
    try:
        value = float(text)
    except ValueError as exc:
        raise ValueError(f"Invalid number in {context}: {text!r}") from exc
    if not math.isfinite(value):
        raise ValueError(f"Non-finite number in {context}: {text!r}")
    return value


def read_list_file(list_file: Path) -> list[dict]:
    """Parse an AQUASIM .lis file into a list of plots.

    Returns one dictionary per plot::

        {"name": str, "series": [ {"variable", "argument", "calculation",
          "compartment", "zone", "time_space", "argument_unit", "unit",
          "parameter", "legend", "points": [(argument, value), ...]}, ... ]}

    "argument" is the name of the abscissa (e.g. "t") or "" for spatial
    profiles, where the abscissa is the space coordinate.
    """
    path = Path(list_file)
    if not path.is_file():
        raise FileNotFoundError(f"Required file not found: {path}")
    lines = path.read_text(errors="replace").splitlines()

    plots: list[dict] = []
    current: dict | None = None
    meta: dict[str, list[str]] = {}

    for line_number, raw in enumerate(lines, start=1):
        line = raw.rstrip("\r")
        stripped = line.strip()
        if stripped.startswith("Name of plot:"):
            current = {"name": stripped.split(":", 1)[1].strip(), "series": []}
            plots.append(current)
            meta = {}
            continue
        if current is None or not stripped or stripped.startswith("*"):
            continue
        fields = _split(line)
        if fields[0] in _METADATA_ROWS:
            meta[fields[0]] = fields[1:]
            if fields[0] == "Legend:":
                current["series"] = _series_from_metadata(meta, current["name"])
            continue
        if not current["series"] or fields[0] != "":
            # Text outside a data block (e.g. "AQUASIM Version ..." headers).
            continue
        # Data row: leading empty field, then argument/value pairs. Curves
        # may have different lengths; missing trailing pairs are empty.
        pairs = fields[1:]
        for index, series in enumerate(current["series"]):
            if 2 * index + 1 >= len(pairs):
                break
            argument, value = pairs[2 * index], pairs[2 * index + 1]
            if argument == "" and value == "":
                continue
            context = f"{path.name}, line {line_number}, curve {index + 1}"
            series["points"].append((_number(argument, context), _number(value, context)))

    for plot in plots:
        if not plot["series"]:
            raise ValueError(f"Plot {plot['name']!r} has no metadata/curves")
    return plots


def _series_from_metadata(meta: dict[str, list[str]], plot_name: str) -> list[dict]:
    missing = [key for key in _METADATA_ROWS if key not in meta]
    if missing:
        raise ValueError(f"Plot {plot_name!r}: missing metadata rows {missing}")
    curves = len(meta["Type:"]) // 2
    if curves == 0:
        raise ValueError(f"Plot {plot_name!r}: no curves declared")

    def pair(key: str, index: int) -> tuple[str, str]:
        row = meta[key] + [""] * (2 * curves)
        return row[2 * index].strip(), row[2 * index + 1].strip()

    series = []
    for i in range(curves):
        argument_name, variable = pair("Variable:", i)
        argument_unit, unit = pair("Unit:", i)
        calculation = pair("CalcNum:", i)[1]
        series.append({
            "variable": variable,
            "argument": argument_name,
            "calculation": int(calculation) if calculation else None,
            "compartment": pair("Compart.:", i)[1],
            "zone": pair("Zone:", i)[1],
            "time_space": _number(pair("Time/Space:", i)[1], f"{plot_name} Time/Space") if pair("Time/Space:", i)[1] else None,
            "argument_unit": argument_unit,
            "unit": unit,
            "parameter": pair("Parameter:", i)[1],
            "legend": pair("Legend:", i)[1],
            "points": [],
        })
    return series


def find_series(plots: list[dict], plot_name: str, variable: str) -> dict:
    """Return the curve of `variable` in the plot named `plot_name`."""
    for plot in plots:
        if plot["name"] == plot_name:
            matches = [s for s in plot["series"] if s["variable"] == variable]
            if len(matches) != 1:
                raise KeyError(f"{len(matches)} curves for {variable!r} in plot {plot_name!r}")
            return matches[0]
    raise KeyError(f"Plot {plot_name!r} not found")
