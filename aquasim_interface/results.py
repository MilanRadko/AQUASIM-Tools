"""Read and validate AQUASIM -r parameter sweep results.

The reader is independent of the equations in the AQUASIM model.
It combines the .par, .def and .res files into tidy result records.
"""

# AI provenance: Generated with OpenAI ChatGPT (GPT-6) | Date: 2026-10-12 | Human validation: pending
# AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-assisted development (allow_missing for NA values) | Generated: 2026-12-16T20:00:00Z | Human review: pending

from pathlib import Path
import math


def _nonempty_lines(path: Path) -> list[str]:
    """Read a text file, discarding empty lines only."""
    if not path.is_file():
        raise FileNotFoundError(f"Required file not found: {path}")
    return [line.strip() for line in path.read_text(errors="replace").splitlines()
            if line.strip()]


def _as_float(value: str, context: str) -> float:
    """Convert a number and reject undefined or infinite values."""
    try:
        number = float(value)
    except ValueError as exc:
        raise ValueError(f"Invalid number in {context}: {value!r}") from exc
    if not math.isfinite(number):
        raise ValueError(f"Non-finite number in {context}: {value!r}")
    return number


def _same_number(actual: str, expected: str, context: str) -> None:
    """Compare numeric header fields, allowing for output rounding."""
    if not math.isclose(
        _as_float(actual, context), _as_float(expected, context),
        rel_tol=1e-6, abs_tol=1e-8,
    ):
        raise ValueError(f"Mismatch in {context}: {actual!r} != {expected!r}")


def _coordinate_mode(value: str) -> str:
    """Normalize AQUASIM's abbreviated/full coordinate mode labels."""
    modes = {"a": "abs", "abs": "abs", "r": "rel", "rel": "rel"}
    return modes.get(value.lower(), value.lower())


def read_results(
    parameter_file: Path,
    definition_file: Path,
    result_file: Path,
    allow_missing: bool = False,
) -> list[dict]:
    """Parse an AQUASIM -r result file into one record per output value.

    Parameter columns are prefixed with 'param_' to avoid name collisions
    with result metadata (for example a parameter named 'time').

    Returns a list of dictionaries containing run_id, output metadata,
    value and the complete parameter set for the run.
    """
    parameter_file = Path(parameter_file)
    definition_file = Path(definition_file)
    result_file = Path(result_file)

    # Read the parameter table: first row = names, subsequent rows = runs.
    par_rows = [line.split() for line in _nonempty_lines(parameter_file)]
    parameter_names = par_rows[0]
    if len(set(parameter_names)) != len(parameter_names):
        raise ValueError("Duplicate parameter names in .par file")
    if not par_rows[1:]:
        raise ValueError("No parameter sets in .par file")
    if any(len(row) != len(parameter_names) for row in par_rows[1:]):
        raise ValueError("Inconsistent number of columns in .par file")
    parameter_sets = [
        [_as_float(value, f".par run {i}") for value in row]
        for i, row in enumerate(par_rows[1:], start=1)
    ]

    # Each .def row describes one requested result (7 fields).
    definitions = [line.split() for line in _nonempty_lines(definition_file)]
    if any(len(row) != 7 for row in definitions):
        raise ValueError("Every .def row must contain exactly 7 fields")

    # The AQUASIM result file has a 'Calculations:' marker followed by
    # seven header rows and one data row for each parameter set.
    lines = _nonempty_lines(result_file)
    try:
        start = lines.index("Calculations:") + 1
    except ValueError as exc:
        raise ValueError("Missing 'Calculations:' section in .res file") from exc
    if len(lines) < start + 7:
        raise ValueError("Incomplete .res metadata header")
    header = [line.split() for line in lines[start:start + 7]]
    data_rows = [line.split() for line in lines[start + 7:]]
    output_count = len(definitions)
    expected_header_width = len(parameter_names) + output_count

    # AQUASIM repeats parameter names only on the first header line.
    if header[0] != parameter_names + [d[0] for d in definitions]:
        raise ValueError("Result variables/parameters differ from .par or .def")

    # Header lines 2-7 describe only the result columns, not parameters.
    for header_index, def_index in enumerate((1, 2, 3, 4, 5, 6), start=1):
        if len(header[header_index]) != output_count:
            raise ValueError(f"Unexpected .res header width on line {header_index + 1}")
        for output_index, definition in enumerate(definitions):
            actual = header[header_index][output_index]
            expected = definition[def_index]
            context = f".res header field {header_index}, output {output_index + 1}"
            if def_index in (1, 3, 4, 5):
                _same_number(actual, expected, context)
            elif def_index == 6:
                if _coordinate_mode(actual) != _coordinate_mode(expected):
                    raise ValueError(f"Coordinate mode mismatch in {context}")
            elif actual != expected:
                raise ValueError(f"Identifier mismatch in {context}: {actual!r} != {expected!r}")

    if len(data_rows) != len(parameter_sets):
        raise ValueError(
            f"Expected {len(parameter_sets)} result rows; found {len(data_rows)}"
        )

    records = []
    for run_id, (row, expected_parameters) in enumerate(
        zip(data_rows, parameter_sets), start=1
    ):
        if len(row) != expected_header_width:
            raise ValueError(f"Unexpected number of columns for run {run_id}")
        # AQUASIM writes NA for results it could not calculate (e.g. a time after
        # the end of the calculation). With allow_missing they become None.
        n_par = len(parameter_names)
        numbers = [None if (allow_missing and i >= n_par and value.upper() == "NA")
                   else _as_float(value, f".res run {run_id}") for i, value in enumerate(row)]
        actual_parameters = numbers[:len(parameter_names)]

        for name, actual, expected in zip(parameter_names, actual_parameters, expected_parameters):
            if not math.isclose(actual, expected, rel_tol=1e-6, abs_tol=1e-8):
                raise ValueError(f"Parameter {name!r} mismatch in run {run_id}")

        # Output one record per requested result (long/tidy format).
        parameter_columns = {
            f"param_{name}": value
            for name, value in zip(parameter_names, expected_parameters)
        }
        for definition, value in zip(definitions, numbers[len(parameter_names):]):
            records.append({
                "run_id": run_id,
                **parameter_columns,
                "variable": definition[0],
                "calculation": int(definition[1]),
                "compartment": definition[2],
                "zone_index": int(definition[3]),
                "time": float(definition[4]),
                "space_coordinate": float(definition[5]),
                "coordinate_mode": _coordinate_mode(definition[6]),
                "value": value,
            })
    return records
