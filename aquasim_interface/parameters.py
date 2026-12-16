
"""
Generate parameter files for AQUASIM batch simulations.

Each parameter set is represented by a dictionary containing
AQUASIM parameter names and their numerical values.
"""

# AI provenance: Generated with OpenAI ChatGPT (GPT-6) | Date: 2026-10-12 | Human validation: pending

from pathlib import Path
from collections.abc import Mapping, Sequence
import math


def write_parameter_file(
    file_path: Path,
    parameter_sets: Sequence[Mapping[str, float]],
) -> Path:
    """
    Write an AQUASIM .par file.

    Parameters
    ----------
    file_path:
        Destination path for the parameter file.

    parameter_sets:
        A sequence of dictionaries.
        Each dictionary represents one simulation scenario.

    Returns
    -------
    Path:
        Path to the generated parameter file.
    """

    # Ensure that at least one parameter set exists.
    if not parameter_sets:
        raise ValueError("No parameter sets provided.")

    # Extract the parameter names from the first scenario.
    # Their order determines the column order in the file.
    parameter_names = list(parameter_sets[0].keys())

    if not parameter_names:
        raise ValueError("Parameter sets must not be empty.")

    # AQUASIM identifiers must not contain whitespace.
    for name in parameter_names:
        if not isinstance(name, str) or not name:
            raise ValueError("Invalid parameter name.")

        if any(character.isspace() for character in name):
            raise ValueError(
                f"Parameter name contains whitespace: {name}"
            )

    # The first line contains the parameter names.
    lines = ["\t".join(parameter_names)]

    # Process each parameter set independently.
    for index, parameter_set in enumerate(parameter_sets, start=1):

        # All scenarios must contain the same parameters.
        if set(parameter_set.keys()) != set(parameter_names):
            raise ValueError(
                f"Inconsistent parameters in scenario {index}."
            )

        values = []

        for name in parameter_names:

            # Convert the parameter value to a floating-point number.
            value = float(parameter_set[name])

            # Reject NaN and infinite values.
            if not math.isfinite(value):
                raise ValueError(
                    f"Invalid value for {name} in scenario {index}."
                )

            # Format the number with up to 15 significant digits.
            values.append(f"{value:.15g}")

        # Add one tab-separated line per simulation scenario.
        lines.append("\t".join(values))

    # Convert the supplied file path into a Path object.
    file_path = Path(file_path)

    # Create the destination directory if necessary.
    file_path.parent.mkdir(parents=True, exist_ok=True)

    # Write the complete parameter table.
    file_path.write_text(
        "\n".join(lines) + "\n",
        encoding="ascii",
    )

    return file_path
