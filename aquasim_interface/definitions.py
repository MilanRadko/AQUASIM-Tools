"""Generate AQUASIM output definition files (.def).

A .def file describes which model results AQUASIM should export when
executing a parameter sweep in batch mode (-r).

Each output row contains seven whitespace-separated fields:
    variable calculation compartment zone time position coordinate_mode

This module only generates and checks the text file. It does not read the
.aqu model, run AQUASIM, or validate whether identifiers exist in a model.
"""

# AI provenance: Generated with OpenAI ChatGPT (GPT-6) | Date: 2026-10-13 | Human validation: pending

from collections.abc import Mapping, Sequence
from pathlib import Path
import math


_REQUIRED_FIELDS = {
    "variables",
    "calculation",
    "compartment",
    "zone",
    "times",
    "positions",
    "coordinate_mode",
}


def _identifier(value: object, label: str) -> str:
    """Check that an AQUASIM identifier is one non-empty ASCII token."""
    if not isinstance(value, str) or not value:
        raise ValueError(f"{label} must be a non-empty string.")
    if not value.isascii() or any(char.isspace() for char in value):
        raise ValueError(f"{label} must be ASCII without whitespace: {value!r}")
    return value


def _nonnegative_integer(value: object, label: str) -> int:
    """Validate an integer calculation or zone index."""
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise ValueError(f"{label} must be a non-negative integer: {value!r}")
    return value


def _number(value: object, label: str) -> str:
    """Format a finite numeric time or spatial coordinate for AQUASIM."""
    if isinstance(value, bool):
        raise ValueError(f"{label} must be numeric, not a Boolean.")
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError) as exc:
        raise ValueError(f"{label} must be numeric: {value!r}") from exc
    if not math.isfinite(number):
        raise ValueError(f"{label} must be finite: {value!r}")
    return f"{number:.15g}"


def _items(value: object, label: str) -> Sequence:
    """Require a non-empty sequence, avoiding accidental string iteration."""
    if isinstance(value, (str, bytes)) or not isinstance(value, Sequence) or not value:
        raise ValueError(f"{label} must be a non-empty list or tuple.")
    return value


def write_definition_file(
    file_path: Path,
    requests: Sequence[Mapping[str, object]],
) -> Path:
    """Write a reusable AQUASIM .def file from groups of output requests.

    Parameters
    ----------
    file_path:
        Destination of the generated .def file.
    requests:
        A list of output request dictionaries. Each dictionary must contain:
        - variables: list of AQUASIM variable names
        - calculation: non-negative AQUASIM calculation number
        - compartment: AQUASIM compartment name (case-sensitive)
        - zone: non-negative zone index
        - times: list of numeric output times
        - positions: list of numeric spatial coordinates
        - coordinate_mode: 'a' (absolute) or 'r' (relative)

        A request generates every combination of its variables, times and
        positions. Use separate requests for different output grids.

    Returns
    -------
    Path
        Path to the generated file.

    Notes
    -----
    This writer checks the structure of .def files, not whether the named
    variables, compartments, zones, times or positions are valid in the
    referenced AQUASIM model. No model-dependent validation is performed.
    """
    groups = _items(requests, "requests")
    lines: list[str] = []
    seen: set[str] = set()

    for group_index, request in enumerate(groups, start=1):
        if not isinstance(request, Mapping):
            raise ValueError(f"Request {group_index} must be a dictionary.")

        # Catch missing fields and misspelled configuration keys early.
        missing = _REQUIRED_FIELDS - request.keys()
        extra = request.keys() - _REQUIRED_FIELDS
        if missing or extra:
            raise ValueError(
                f"Request {group_index} has missing fields {sorted(missing)} "
                f"and unknown fields {sorted(extra)}."
            )

        variables = [
            _identifier(name, f"Request {group_index} variable")
            for name in _items(request["variables"], "variables")
        ]
        compartment = _identifier(request["compartment"], "compartment")
        calculation = _nonnegative_integer(request["calculation"], "calculation")
        zone = _nonnegative_integer(request["zone"], "zone")
        times = [
            _number(value, "time")
            for value in _items(request["times"], "times")
        ]
        positions = [
            _number(value, "position")
            for value in _items(request["positions"], "positions")
        ]

        mode = request["coordinate_mode"]
        if mode not in ("a", "r"):
            raise ValueError("coordinate_mode must be 'a' or 'r'.")

        # Keep the order predictable: variable, then time, then position.
        for variable in variables:
            for time in times:
                for position in positions:
                    line = (
                        f"{variable}\t{calculation}\t{compartment}\t{zone}"
                        f"\t{time}\t{position}\t{mode}"
                    )
                    if line in seen:
                        raise ValueError(f"Duplicate output definition: {line}")
                    seen.add(line)
                    lines.append(line)

    # Write only after all requests have passed validation. This prevents
    # an invalid configuration from overwriting a valid previous file.
    destination = Path(file_path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text("\n".join(lines) + "\n", encoding="ascii")
    return destination
