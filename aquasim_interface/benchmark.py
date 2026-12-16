# AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-16T12:00:00Z | Human review: pending
"""Measure how long AQUASIM needs per run for different numbers of grid points.

The study builder estimates the duration of a study from these measurements.
Run times depend strongly on the computer and the model, so every user should
measure once on the own computer, with a simple and a more complex model:

    python -m aquasim_interface.benchmark --aquasim "C:/Program Files/AQUASIM/aquasimb.exe" ^
        --model simple=examples/models/biofilm_simple.aqu --model complex=C:/models/my_model.aqu ^
        --grid 10 20 50 100 --out benchmark.json

For each model and number of grid points the active calculations of the model
are simulated once (``aquasimb -s``) and the wall time is divided by the
simulated time span. A power law  seconds per time unit = a * n^b  is fitted
(least squares on logarithms). Paste the printed profile into the study builder.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import platform
import sys
import tempfile

from .aqu_tree import AquModel
from .batch import simulate


def fit_power_law(points: list[tuple[float, float]]) -> tuple[float, float]:
    """Least squares fit of y = a * x^b on log(x), log(y)."""
    pts = [(math.log(x), math.log(y)) for x, y in points if x > 0 and y > 0]
    if len(pts) < 2:
        raise ValueError("At least two successful measurements are needed for the fit.")
    n = len(pts)
    mx = sum(p[0] for p in pts) / n
    my = sum(p[1] for p in pts) / n
    sxx = sum((p[0] - mx) ** 2 for p in pts)
    b = sum((p[0] - mx) * (p[1] - my) for p in pts) / sxx if sxx else 0.0
    a = math.exp(my - b * mx)
    return a, b


def measure(aquasim: Path, label: str, model_path: Path, grids: list[int], work: Path, out=print) -> dict:
    model = AquModel.read(model_path)
    films = model.biofilm_compartments()
    calcs = [c for c in model.calculations() if c.active]
    span = sum(c.end_time - c.initial_time for c in calcs)
    if not calcs or span <= 0:
        raise ValueError(f"{model_path.name}: no active calculation with a positive time span.")
    rows = []
    for n in (grids if films else [None]):
        m = AquModel(model.text())
        for f in films:
            m.set_grid_points(f.name, n)
        load = m.write(work / f"{label}_{n}.aqu")
        result = simulate(aquasim, load, work / f"{label}_{n}_out.aqu", work / f"{label}_{n}.log")
        row = {"grid_points": n, "seconds": result["seconds"], "ok": result["ok"],
               "seconds_per_time_unit": result["seconds"] / span if result["ok"] else None}
        rows.append(row)
        out(f"{label}: n = {n}: {result['seconds']} s for {span:g} time units ({'ok' if result['ok'] else 'aborted'})")
    profile = {"label": label, "model": model_path.name, "biofilm": bool(films),
               "time_span": span, "measurements": rows}
    good = [(r["grid_points"], r["seconds_per_time_unit"]) for r in rows if r["ok"] and r["grid_points"]]
    if films and len(good) >= 2:
        a, b = fit_power_law(good)
        profile.update(a=a, b=b)
    elif rows and rows[0]["ok"]:
        profile.update(a=rows[0]["seconds_per_time_unit"], b=0.0)
    return profile


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m aquasim_interface.benchmark", description=__doc__.split("\n\n")[0])
    p.add_argument("--aquasim", default=os.environ.get("AQUASIM_EXE"), help="path to aquasimb.exe (or AQUASIM_EXE)")
    p.add_argument("--model", action="append", required=True, metavar="LABEL=PATH", help="model to measure, repeatable")
    p.add_argument("--grid", type=int, nargs="+", default=[10, 20, 50, 100], help="numbers of grid points")
    p.add_argument("--out", default="benchmark.json", help="result file (JSON)")
    a = p.parse_args(argv)
    if not a.aquasim:
        p.error("--aquasim or AQUASIM_EXE is required")
    profiles = []
    with tempfile.TemporaryDirectory(prefix="aquasim_benchmark_") as tmp:
        for spec in a.model:
            label, _, path = spec.partition("=")
            if not path:
                p.error(f"--model needs LABEL=PATH, got {spec!r}")
            profiles.append(measure(Path(a.aquasim), label, Path(path), a.grid, Path(tmp)))
    result = {"created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
              "platform": platform.platform(),
              "processor": platform.processor(), "logical_processors": os.cpu_count(),
              "profiles": profiles}
    Path(a.out).write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(f"\nWritten {a.out}. Load this file in the study builder (section 'Run time').")
    for pr in profiles:
        if "a" in pr:
            print(f"  {pr['label']}: seconds per time unit = {pr['a']:.4g} * n^{pr['b']:.3f}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
