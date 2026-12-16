
"""
Execute AQUASIM simulations through its batch interface.

This module handles:
- File and path validation
- AQUASIM process execution
- Error handling
- Output file verification

It does not contain model-specific simulation settings.
"""

# AI provenance: Generated with OpenAI ChatGPT (GPT-6) | Date: 2026-10-12 | Human validation: pending

from pathlib import Path
import subprocess


def run_simulation(
    executable: Path,
    model_file: Path,
    output_file: Path,
    log_file: Path,
) -> Path:
    """
    Execute an AQUASIM model using batch simulation mode (-s).

    Parameters
    ----------
    executable:
        Path to aquasimb.exe.

    model_file:
        Existing AQUASIM model file (.aqu).

    output_file:
        Destination for the calculated AQUASIM model.

    log_file:
        Destination for the AQUASIM log file.

    Returns
    -------
    Path:
        Path to the calculated AQUASIM model.

    Raises
    ------
    FileNotFoundError:
        If a required input file is missing.

    RuntimeError:
        If AQUASIM fails or does not create its output.
    """

    # ========================================================
    # 1. NORMALIZE FILE PATHS
    # ========================================================

    # Convert all supplied paths into absolute paths.
    executable = Path(executable).resolve()
    model_file = Path(model_file).resolve()
    output_file = Path(output_file).resolve()
    log_file = Path(log_file).resolve()

    # ========================================================
    # 2. VALIDATE INPUT FILES
    # ========================================================

    if not executable.is_file():
        raise FileNotFoundError(
            f"AQUASIM executable not found: {executable}"
        )

    if not model_file.is_file():
        raise FileNotFoundError(
            f"AQUASIM model not found: {model_file}"
        )

    # AQUASIM requires its configuration file.
    aquasim_directory = executable.parent
    ini_file = aquasim_directory / "aquasim.ini"

    if not ini_file.is_file():
        raise FileNotFoundError(
            f"AQUASIM configuration not found: {ini_file}"
        )

    # Never overwrite the original model.
    if model_file == output_file:
        raise ValueError(
            "Input model and output file must be different."
        )

    # Prevent the log file from overwriting the model
    # or the calculated output.
    if log_file in (model_file, output_file):
        raise ValueError(
            "The log file must have a separate path."
        )

    # ========================================================
    # 3. PREPARE OUTPUT DIRECTORIES
    # ========================================================

    output_file.parent.mkdir(parents=True, exist_ok=True)
    log_file.parent.mkdir(parents=True, exist_ok=True)

    # Remove outdated output files before execution.
    # This ensures that old results cannot be mistaken
    # for results from the current simulation.
    for file in (output_file, log_file):
        if file.exists():
            file.unlink()

    # ========================================================
    # 4. BUILD THE AQUASIM COMMAND
    # ========================================================

    # AQUASIM batch simulation syntax:
    #
    # aquasimb -s logfile input_model output_model

    command = [
        str(executable),
        "-s",
        str(log_file),
        str(model_file),
        str(output_file),
    ]

    # ========================================================
    # 5. EXECUTE AQUASIM
    # ========================================================

    # Start AQUASIM and wait for execution to finish.
    # Use the AQUASIM installation directory as the
    # working directory to locate aquasim.ini.

    result = subprocess.run(
        command,
        capture_output=True,
        text=True,
        errors="replace",
        cwd=aquasim_directory,
    )

    # ========================================================
    # 6. VERIFY EXECUTION
    # ========================================================

    # Check whether AQUASIM terminated successfully.
    if result.returncode != 0:
        raise RuntimeError(
            f"AQUASIM execution failed.\n"
            f"Return code: {result.returncode}\n"
            f"Hex code: "
            f"{hex(result.returncode & 0xFFFFFFFF)}\n"
            f"Output:\n{result.stdout}\n"
            f"Errors:\n{result.stderr}"
        )

    # Ensure that AQUASIM created the expected file.
    if not output_file.is_file():
        raise RuntimeError(
            "AQUASIM terminated without creating "
            f"the expected output file: {output_file}"
        )

    # ========================================================
    # 7. RETURN RESULT LOCATION
    # ========================================================

    return output_file


def run_parameter_sweep(
    executable: Path,
    model_file: Path,
    parameter_file: Path,
    definition_file: Path,
    result_file: Path,
    log_file: Path,
) -> Path:
    """
    Execute an AQUASIM parameter sweep using batch mode (-r).

    Parameters
    ----------
    executable:
        Path to the AQUASIM batch executable.

    model_file:
        Existing AQUASIM model (.aqu).

    parameter_file:
        Parameter combinations (.par).

    definition_file:
        Requested simulation outputs (.def).

    result_file:
        Destination for simulation results (.res).

    log_file:
        Destination for the AQUASIM log file.

    Returns
    -------
    Path:
        Path to the generated result file.
    """

    # ========================================================
    # 1. NORMALIZE FILE PATHS
    # ========================================================

    executable = Path(executable).resolve()
    model_file = Path(model_file).resolve()
    parameter_file = Path(parameter_file).resolve()
    definition_file = Path(definition_file).resolve()
    result_file = Path(result_file).resolve()
    log_file = Path(log_file).resolve()

    # ========================================================
    # 2. VALIDATE REQUIRED INPUT FILES
    # ========================================================

    aquasim_directory = executable.parent
    ini_file = aquasim_directory / "aquasim.ini"

    required_files = [
        executable,
        ini_file,
        model_file,
        parameter_file,
        definition_file,
    ]

    for file in required_files:
        if not file.is_file():
            raise FileNotFoundError(
                f"Required file not found: {file}"
            )

    # Prevent output files from overwriting any input files.
    protected_files = set(required_files)

    if (
        result_file in protected_files
        or log_file in protected_files
        or result_file == log_file
    ):
        raise ValueError(
            "Result and log files must have separate paths "
            "that do not overwrite input files."
        )

    # ========================================================
    # 3. PREPARE OUTPUT DIRECTORIES
    # ========================================================

    result_file.parent.mkdir(parents=True, exist_ok=True)
    log_file.parent.mkdir(parents=True, exist_ok=True)

    # Remove previous results to prevent stale output.
    for file in (result_file, log_file):
        if file.exists():
            file.unlink()

    # ========================================================
    # 4. BUILD THE AQUASIM COMMAND
    # ========================================================

    # AQUASIM batch parameter sweep syntax:
    #
    # aquasimb -r logfile model parfile deffile resfile

    command = [
        str(executable),
        "-r",
        str(log_file),
        str(model_file),
        str(parameter_file),
        str(definition_file),
        str(result_file),
    ]

    # ========================================================
    # 5. EXECUTE AQUASIM
    # ========================================================

    result = subprocess.run(
        command,
        capture_output=True,
        text=True,
        errors="replace",
        cwd=aquasim_directory,
    )

    # ========================================================
    # 6. VERIFY EXECUTION
    # ========================================================

    if result.returncode != 0:

        # Include the log content if AQUASIM created one.
        log_content = ""
        if log_file.is_file():
            log_content = log_file.read_text(
                errors="replace"
            )[-3000:]

        raise RuntimeError(
            f"AQUASIM parameter sweep failed.\n"
            f"Return code: {result.returncode}\n"
            f"Hex code: "
            f"{hex(result.returncode & 0xFFFFFFFF)}\n"
            f"Output:\n{result.stdout}\n"
            f"Errors:\n{result.stderr}\n"
            f"Log:\n{log_content}"
        )

    if not result_file.is_file():
        raise RuntimeError(
            "AQUASIM finished without creating a result file."
        )

    if result_file.stat().st_size == 0:
        raise RuntimeError(
            "AQUASIM created an empty result file."
        )

    # ========================================================
    # 7. RETURN RESULT LOCATION
    # ========================================================

    return result_file
