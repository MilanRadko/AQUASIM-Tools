# AI provenance: Anthropic Claude (Opus 5.5) | Contribution: AI-generated code | Generated: 2026-12-03 | Human review: pending
"""Batch simulation (-s with command file) and result listing (-l).

Complements runner.py, which covers -s without command file and -r.
The calls follow Reichert (1998), AQUASIM 2.0 User Manual, section 6.2,
pp. 173-175.
"""

from __future__ import annotations

from pathlib import Path
import re
import shutil
import subprocess
import time


def _check_executable(executable: Path) -> Path:
    executable = Path(executable).resolve()
    if not executable.is_file():
        raise FileNotFoundError(f"AQUASIM executable not found: {executable}")
    if not (executable.parent / "aquasim.ini").is_file():
        raise FileNotFoundError(f"aquasim.ini not found next to {executable}")
    return executable


def write_simulation_commands(path: Path, calc_number: int, init_time: float,
                              step: float, number: int) -> Path:
    """Simulation command file: initialise at init_time, then number steps."""
    path = Path(path)
    path.write_text(f"{calc_number} {init_time:g}\n{calc_number} {step:g} {number}\n",
                    encoding="ascii")
    return path


def simulate(executable: Path, load_file: Path, save_file: Path, log_file: Path,
             command_file: Path | None = None) -> dict:
    """Run ``aquasimb -s``. Without a command file the active calculations
    of the model are executed as stored in the file.

    Returns a dict with ``ok``, ``seconds`` and, on failure, ``abort_time``.
    """
    executable = _check_executable(executable)
    load_file, save_file, log_file = (Path(p).resolve() for p in (load_file, save_file, log_file))
    if load_file == save_file:
        raise ValueError("Load and save file must differ.")
    for file in (save_file, log_file):
        if file.exists():
            file.unlink()
    command = [str(executable), "-s", str(log_file), str(load_file), str(save_file)]
    if command_file is not None:
        command.append(str(Path(command_file).resolve()))
    started = time.perf_counter()
    subprocess.run(command, cwd=executable.parent, stdin=subprocess.DEVNULL,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    seconds = time.perf_counter() - started
    result = {"ok": save_file.is_file(), "seconds": round(seconds, 1), "abort_time": ""}
    if not result["ok"]:
        result["abort_time"] = abort_time(log_file)
    return result


def abort_time(log_file: Path) -> str:
    """Integration time reached before a numerical abort, read from the log."""
    log_file = Path(log_file)
    if not log_file.is_file():
        return "no log"
    text = log_file.read_text(encoding="latin-1", errors="ignore")
    times = re.findall(r"Current integration time:\s*([0-9.eE+-]+)", text)
    if "numerical problems" in text and times:
        return times[-1]
    return "unknown"


def list_plots(executable: Path, load_file: Path, plots: dict[str, Path],
               work_dir: Path, timeout: float = 900) -> dict[str, bool]:
    """Run ``aquasimb -l`` for the given plot names.

    The listing is written into a local work directory first (short paths,
    no cloud-sync folders) and then copied to the requested targets.
    """
    executable = _check_executable(executable)
    work_dir = Path(work_dir)
    work_dir.mkdir(parents=True, exist_ok=True)
    # The student's validated workflow ran -l with aquasim.ini in the working directory.
    shutil.copy(executable.parent / "aquasim.ini", work_dir / "aquasim.ini")
    status = {}
    for plot, target in plots.items():
        target = Path(target)
        local = work_dir / f"{plot}.lis"
        if local.exists():
            local.unlink()
        command_file = work_dir / "list.lcmd"
        command_file.write_text(f"{plot} {local.name}\n", encoding="ascii")
        try:
            subprocess.run([str(executable), "-l", str(work_dir / "list.log"),
                            str(Path(load_file).resolve()), str(command_file)],
                           cwd=work_dir, stdin=subprocess.DEVNULL,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                           timeout=timeout)
        except subprocess.TimeoutExpired:
            status[plot] = False
            continue
        if local.is_file():
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(local, target)
            status[plot] = True
        else:
            status[plot] = False
    return status


def read_listing_columns(path: Path, curves: int) -> list[list[tuple[float, float]]]:
    """Read an AQUASIM list file with ``curves`` (argument, value) column pairs."""
    series: list[list[tuple[float, float]]] = [[] for _ in range(curves)]
    with Path(path).open(encoding="latin-1") as file:
        for line in file:
            parts = [p for p in re.split(r"[\s;]+", line.strip()) if p]
            try:
                numbers = [float(p) for p in parts]
            except ValueError:
                continue
            if len(numbers) < 2 * curves:
                continue
            for k in range(curves):
                series[k].append((numbers[2 * k], numbers[2 * k + 1]))
    return series
