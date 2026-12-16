# AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-16T12:00:00Z | Human review: pending
"""Run a study: many AQUASIM simulations from one model with varied inputs.

A study is described in a TOML file (written by tools/study_builder.html or by
hand). It varies constants and the number of grid points of biofilm
compartments: either every combination of the factor values (full factorial,
the default) or the runs listed explicitly in ``[[run]]`` tables, as written by
the study builder for reduced designs (fractional factorial, Plackett–Burman,
Box–Behnken, central composite, Latin hypercube, Morris, one at a time). Each run gets its
own folder with the changed model, the AQUASIM input files, the result and the
log, and is executed with ``aquasimb -r``. Several runs are executed in
parallel. Finished runs are skipped when the study is started again.

    python -m aquasim_interface.study run   study.toml [--jobs N] [--retry]
    python -m aquasim_interface.study list  study.toml

Study file::

    [study]
    name = "grid_and_decay"
    model = "C:/models/biofilm.aqu"
    result_dir = "C:/results/grid_and_decay"
    aquasim = "C:/Program Files/AQUASIM/aquasimb.exe"   # or environment variable AQUASIM_EXE
    jobs = 3
    end_time = 3000               # optional: simulate the active calculation to this time

    [[factor]]
    kind = "grid_points"          # number of grid points of a biofilm compartment
    name = "Biofilm"              # compartment name
    values = [10, 20, 50, 100]

    [[factor]]
    kind = "constant"
    name = "b_H"
    values = [0.2, 0.4]

    # Optional: explicit runs instead of all combinations (written by the study builder)
    # [design]
    # type = "lhs"
    # [[run]]
    # values = { "grid_points[Biofilm]" = 20, b_H = 0.31 }

    [[output]]                    # one .def request, see definitions.py
    variables = ["X_I", "S_O2"]
    calculation = 0
    compartment = "Biofilm"
    zone = 1
    times = [100, 200]
    positions = [0.0, 0.5, 1.0]
    coordinate_mode = "r"
"""
from __future__ import annotations

import argparse
import csv
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from datetime import datetime, timezone
import itertools
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import threading
import time
import tomllib

from .aqu_tree import MIN_GRID_POINTS, AquModel, aquasim_number
from .definitions import write_definition_file
from .parameters import write_parameter_file
from .results import read_results
from .runner import run_parameter_sweep

KINDS = ("constant", "grid_points")


@dataclass
class Factor:
    kind: str
    name: str
    values: list

    @property
    def key(self) -> str:
        return self.name if self.kind == "constant" else f"grid_points[{self.name}]"


@dataclass
class Study:
    name: str
    model: Path
    result_dir: Path
    aquasim: Path | None
    jobs: int
    factors: list[Factor]
    outputs: list[dict]
    end_time: float | None = None
    source: Path | None = None
    runs: list[dict] = field(default_factory=list)
    design: dict = field(default_factory=lambda: {"type": "full"})


def clean_path(value: str | None) -> str:
    """Remove blanks and the quotes that Windows' "Copy as path" puts around a path."""
    # Windows paths cannot contain double quotes: remove all; single quotes only at the ends.
    return (value or "").replace('"', "").strip().strip("'").strip()


def _path(value: str | None, base: Path) -> Path | None:
    value = clean_path(value)
    if not value:
        return None
    p = Path(os.path.expandvars(os.path.expanduser(value)))
    return p if p.is_absolute() else (base / p)


def load_study(path: str | Path) -> Study:
    """Read and check a study file. Model checks need the .aqu file."""
    path = Path(path).resolve()
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    base = path.parent
    head = data.get("study", {})
    for key in ("name", "model", "result_dir"):
        if not head.get(key):
            raise ValueError(f"[study] needs '{key}'.")
    factors = []
    for i, f in enumerate(data.get("factor", []), start=1):
        if f.get("kind") not in KINDS:
            raise ValueError(f"Factor {i}: kind must be one of {KINDS}.")
        values = list(f.get("values", []))
        if not values and not data.get("run"):
            raise ValueError(f"Factor {i} ({f.get('name')}): no values.")
        if len(set(map(float, values))) != len(values):
            raise ValueError(f"Factor {i} ({f.get('name')}): repeated values.")
        if f["kind"] == "grid_points" and any(int(v) != v or v < MIN_GRID_POINTS for v in values):
            raise ValueError(f"Factor {i} ({f.get('name')}): grid points must be whole numbers >= {MIN_GRID_POINTS} "
                             "(AQUASIM 2.1g does not read fewer).")
        factors.append(Factor(f["kind"], str(f["name"]), values))
    keys = [f.key for f in factors]
    if len(set(keys)) != len(keys):
        raise ValueError("A factor appears twice.")
    outputs = list(data.get("output", []))
    if not outputs:
        raise ValueError("At least one [[output]] is needed.")
    study = Study(
        name=str(head["name"]),
        model=_path(head["model"], base),
        result_dir=_path(head["result_dir"], base),
        aquasim=_path(head.get("aquasim") or os.environ.get("AQUASIM_EXE"), base),
        jobs=int(head.get("jobs", 1)),
        end_time=float(head["end_time"]) if head.get("end_time") is not None else None,
        factors=factors,
        outputs=outputs,
        source=path,
    )
    if data.get("run"):
        study.runs = explicit_runs(data["run"], study.factors)
        study.design = dict(data.get("design", {"type": "explicit"}))
    else:
        study.runs = expand(study.factors)
    return study


def explicit_runs(items: list[dict], factors: list[Factor]) -> list[dict]:
    """Runs given one by one ([[run]] tables): every run sets every factor."""
    keys = [f.key for f in factors]
    kinds = {f.key: f.kind for f in factors}
    runs = []
    for number, item in enumerate(items, start=1):
        values = dict(item.get("values", {}))
        missing = [k for k in keys if k not in values]
        extra = [k for k in values if k not in keys]
        if missing or extra:
            raise ValueError(f"Run {number}: values must set exactly the factors {keys} (missing {missing}, unknown {extra}).")
        for k, v in values.items():
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise ValueError(f"Run {number}: {k} = {v!r} is not a number.")
            if kinds[k] == "grid_points" and (int(v) != v or v < MIN_GRID_POINTS):
                raise ValueError(f"Run {number}: grid points must be whole numbers >= {MIN_GRID_POINTS}.")
        meta = {k: v for k, v in item.items() if k != "values"}
        runs.append({"id": f"run{number:04d}", "values": {k: values[k] for k in keys}, "meta": meta})
    if not runs:
        raise ValueError("[[run]] tables are empty.")
    for f in factors:  # documentation: the levels that occur
        if not f.values:
            f.values = sorted({r["values"][f.key] for r in runs})
    return runs


def expand(factors: list[Factor]) -> list[dict]:
    """Full factorial design: every combination of the factor values."""
    runs = []
    for number, combo in enumerate(itertools.product(*[f.values for f in factors]), start=1):
        values = {f.key: v for f, v in zip(factors, combo)}
        runs.append({"id": f"run{number:04d}", "values": values})
    return runs or [{"id": "run0001", "values": {}}]


def check_model(study: Study) -> AquModel:
    """Check that every factor exists in the model and values lie in range.
    Returns the model with the study's end time applied."""
    model = base_model(study)
    constants = {c.name: c for c in model.constants()}
    films = {c.name for c in model.biofilm_compartments()}
    for f in study.factors:
        if f.kind == "constant":
            if f.name not in constants:
                raise ValueError(f"Constant {f.name} not found in {study.model.name}.")
            c = constants[f.name]
            used = sorted({r["values"][f.key] for r in study.runs}) if study.runs else f.values
            bad = [v for v in used if not c.minimum <= float(v) <= c.maximum]
            if bad:
                raise ValueError(f"{f.name}: values {bad} outside the range [{c.minimum:g}, {c.maximum:g}] set in the model.")
        elif f.name not in films:
            raise ValueError(f"Biofilm compartment {f.name} not found in {study.model.name} (found: {sorted(films)}).")
    names = set(model.variable_names())
    comps = set(model.compartment_names())
    for o in study.outputs:
        unknown = [v for v in o.get("variables", []) if v not in names]
        if unknown:
            raise ValueError(f"Output variables not in the model: {unknown}")
        if o.get("compartment") not in comps:
            raise ValueError(f"Output compartment {o.get('compartment')} not in the model.")
        calc = [c for c in model.calculations() if c.number == int(o.get("calculation", 0)) and c.active]
        if calc:
            outside = [t for t in o.get("times", []) if not calc[0].initial_time <= float(t) <= calc[0].end_time + 1e-9]
            if outside:
                raise ValueError(f"Output times {outside} lie outside calculation {calc[0].number} "
                                 f"({calc[0].initial_time:g} to {calc[0].end_time:g}); AQUASIM would return NA.")
    return model


def base_model(study: Study) -> AquModel:
    """The model as read, with the study's end time applied to the active calculation."""
    model = AquModel.read(study.model)
    if study.end_time is not None:
        active = [c for c in model.calculations() if c.active]
        if len(active) != 1:
            raise ValueError(f"end_time needs exactly one active calculation in the model (found {len(active)}).")
        model.set_end_time(active[0].number, study.end_time)
    return model


def run_model(base: AquModel, study: Study, values: dict) -> tuple[AquModel, dict]:
    """The model of one run and the parameter row for the .par file."""
    model = AquModel(base.text())
    for f in study.factors:
        v = values[f.key]
        if f.kind == "constant":
            model.set_constant(f.name, float(v))
        else:
            model.set_grid_points(f.name, int(v))
    constants = {f.name: float(values[f.key]) for f in study.factors if f.kind == "constant"}
    if not constants:  # -r needs one parameter column: repeat a constant's own value
        first = model.constants()[0]
        constants = {first.name: float(aquasim_number(first.value))}
    return model, constants


def _interface_version() -> str:
    here = Path(__file__).resolve().parent.parent
    try:
        out = subprocess.run(["git", "-C", str(here), "rev-parse", "--short", "HEAD"],
                             capture_output=True, text=True, timeout=10)
        dirty = subprocess.run(["git", "-C", str(here), "status", "--porcelain", "aquasim_interface"],
                               capture_output=True, text=True, timeout=10)
        if out.returncode == 0:
            return out.stdout.strip() + ("+local-changes" if dirty.stdout.strip() else "")
    except (OSError, subprocess.SubprocessError):
        pass
    return "unknown (not a git checkout)"


def _missing_reason(err: Exception | None) -> str:
    return ("AQUASIM could not calculate some requested values (NA in results.res). Common cause: a requested time "
            "outside the calculation (check times against the end time of the calculation).")


def recommended_jobs() -> int:
    """Logical processors minus one, so one stays free for other work."""
    return max(1, (os.cpu_count() or 2) - 1)


class StudyRunner:
    def __init__(self, study: Study, jobs: int | None = None, retry: bool = False, out=print):
        self.study, self.retry, self.out = study, retry, out
        wanted = jobs or study.jobs or 1
        available = os.cpu_count() or 1
        self.jobs = max(1, min(wanted, available, len(study.runs)))
        if wanted > available:
            out(f"Note: {wanted} parallel runs requested, this computer has {available} logical processors; using {self.jobs}.")
        self.lock = threading.Lock()
        self.done = 0

    def write_design(self) -> Path:
        """design.csv: one row per run with the factor values and the design information
        (e.g. trajectory and step of a Morris design, coded levels)."""
        keys = [f.key for f in self.study.factors]
        extra = sorted({k for r in self.study.runs for k in r.get("meta", {})})
        path = self.study.result_dir / "design.csv"
        with path.open("w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh, delimiter=";")
            w.writerow(["run"] + keys + extra)
            for r in self.study.runs:
                w.writerow([r["id"]] + [r["values"][k] for k in keys] + [r.get("meta", {}).get(k, "") for k in extra])
        return path

    def run_dir(self, run: dict) -> Path:
        return self.study.result_dir / "runs" / run["id"]

    def status(self, run: dict) -> dict:
        p = self.run_dir(run) / "status.json"
        return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else {}

    def execute(self) -> int:
        s = self.study
        # Runs recorded as failed by an earlier version but holding results: partial, no new run.
        if s.result_dir.is_dir():
            self.reclassify()
        todo = []
        for run in s.runs:
            st = self.status(run).get("status")
            if st in ("done", "partial") or (st == "failed" and not self.retry):
                continue
            todo.append(run)
        if todo:  # checks are needed only before AQUASIM runs
            if s.aquasim is None or not s.aquasim.is_file():
                raise FileNotFoundError(f"AQUASIM batch program not found: {s.aquasim}. Set 'aquasim' in [study] or AQUASIM_EXE.")
            base = check_model(s)
            s.result_dir.mkdir(parents=True, exist_ok=True)
            info = {"study": s.name, "model": str(s.model), "runs": len(s.runs), "parallel_runs": self.jobs,
                    "interface_version": _interface_version(), "python": sys.version.split()[0],
                    "platform": platform.platform(), "logical_processors": os.cpu_count(),
                    "started": datetime.now(timezone.utc).isoformat(timespec="seconds")}
            (s.result_dir / "study_info.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
            info["design"] = s.design
            (s.result_dir / "study_info.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
            if s.source:
                (s.result_dir / "study.toml").write_text(s.source.read_text(encoding="utf-8"), encoding="utf-8")
            self.write_design()
        else:
            base = base_model(s)
            s.result_dir.mkdir(parents=True, exist_ok=True)
        skipped = len(s.runs) - len(todo)
        self.out(f"{s.name}: {len(s.runs)} runs, {skipped} already finished or failed (use --retry to repeat failed), "
                 f"{len(todo)} to do, {self.jobs} in parallel.")
        started = time.perf_counter()
        with ThreadPoolExecutor(max_workers=self.jobs) as pool:
            futures = [pool.submit(self.one, base, run, len(todo)) for run in todo]
            for _ in as_completed(futures):
                pass
        self.collect()
        self.run_times(base)
        failed = [r["id"] for r in s.runs if self.status(r).get("status") == "failed"]
        partial = [r["id"] for r in s.runs if self.status(r).get("status") == "partial"]
        self.out(f"Finished in {time.perf_counter() - started:.0f} s. Failed runs: {failed or 'none'}. "
                 f"Runs with missing values (NA): {partial or 'none'}. Results: {s.result_dir / 'results.csv'}\n"
                 f"Evaluate: python -m aquasim_interface.evaluate \"{s.result_dir}\" (in the AQUASIM Tools folder)")
        return 1 if failed else 0

    def reclassify(self) -> int:
        """Runs recorded as failed by an earlier version although the simulation ran and only
        some values are NA: mark them as partial (no new AQUASIM run needed)."""
        n = 0
        for run in self.study.runs:
            d = self.run_dir(run)
            st = self.status(run)
            log = d / "aquasim.log"
            if st.get("status") != "failed" or not (d / "results.res").is_file() or not log.is_file():
                continue
            if "only partially successful" not in log.read_text(errors="replace"):
                continue
            try:
                records = read_results(d / "run.par", d / "outputs.def", d / "results.res", allow_missing=True)
            except (ValueError, OSError):
                continue
            st.update(status="partial", missing_values=sum(r["value"] is None for r in records),
                      error=_missing_reason(None))
            (d / "status.json").write_text(json.dumps(st, indent=2), encoding="utf-8")
            n += 1
        if n:
            self.out(f"{n} runs recorded as failed have results with NA values: marked as partial (not run again).")
        return n

    def one(self, base: AquModel, run: dict, total: int) -> None:
        d = self.run_dir(run)
        d.mkdir(parents=True, exist_ok=True)
        status = {"id": run["id"], "values": run["values"], "status": "running",
                  "started": datetime.now(timezone.utc).isoformat(timespec="seconds")}
        (d / "status.json").write_text(json.dumps(status, indent=2), encoding="utf-8")
        t0 = time.perf_counter()
        try:
            model, row = run_model(base, self.study, run["values"])
            model.write(d / "model.aqu")
            write_parameter_file(d / "run.par", [row])
            write_definition_file(d / "outputs.def", self.study.outputs)
            try:
                run_parameter_sweep(self.study.aquasim, d / "model.aqu", d / "run.par", d / "outputs.def",
                                    d / "results.res", d / "aquasim.log")
                status.update(status="done")
            except RuntimeError as err:
                # The simulation ran, but AQUASIM could not calculate some requested values (NA).
                if "only partially successful" not in str(err) or not (d / "results.res").is_file():
                    raise
                status.update(status="partial", error=_missing_reason(err))
            records = read_results(d / "run.par", d / "outputs.def", d / "results.res", allow_missing=True)
            status["missing_values"] = sum(r["value"] is None for r in records)
        except Exception as err:  # noqa: BLE001 - every failure is recorded per run
            status.update(status="failed", error=str(err)[-2000:])
        status["seconds"] = round(time.perf_counter() - t0, 1)
        (d / "status.json").write_text(json.dumps(status, indent=2), encoding="utf-8")
        with self.lock:
            self.done += 1
            values = ", ".join(f"{k}={v}" for k, v in run["values"].items())
            self.out(f"[{self.done}/{total}] {run['id']} {status['status']} in {status['seconds']} s ({values})")
            if status["status"] == "partial":
                self.out(f"      {status['missing_values']} requested values are NA: {status['error']}")
            if status["status"] == "failed":
                lines = [line for line in status["error"].splitlines() if line.strip()][:1]
                log = d / "aquasim.log"
                if log.is_file():
                    tail = [x for x in log.read_text(errors="replace").splitlines() if x.strip()][-4:]
                    lines += ["AQUASIM log, last lines:"] + ["  " + x for x in tail]
                self.out("      " + "\n      ".join(lines) + f"\n      (details: {d / 'status.json'})")

    def run_times(self, base: AquModel) -> Path | None:
        """Measured run times as a profile for the study builder's estimate
        (same layout as benchmark.json): seconds per simulated time unit = a * n^b,
        fitted to the median run time per number of grid points of finished runs."""
        from statistics import median
        from .benchmark import fit_power_law
        span = sum(c.end_time - c.initial_time for c in base.calculations() if c.active)
        films = base.biofilm_compartments()
        if span <= 0:
            return None
        grid_keys = [f.key for f in self.study.factors if f.kind == "grid_points"]
        by_n: dict[int, list[float]] = {}
        for run in self.study.runs:
            st = self.status(run)
            if st.get("status") not in ("done", "partial") or not st.get("seconds"):
                continue
            n = max((int(run["values"][k]) for k in grid_keys), default=max((f.grid_points for f in films), default=0))
            by_n.setdefault(n, []).append(float(st["seconds"]))
        if not by_n:
            return None
        points = [(n, median(t) / span) for n, t in sorted(by_n.items())]
        if films and len(points) >= 2:
            a, b = fit_power_law(points)
        elif films and points[-1][0] > 0:  # one grid size only: assume run time proportional to n
            a, b = points[-1][1] / points[-1][0], 1.0
        else:
            a, b = points[-1][1], 0.0
        profile = {"label": f"{self.study.name} (measured)", "model": self.study.model.name, "biofilm": bool(films),
                   "time_span": span, "a": a, "b": b, "from_study": True,
                   "measurements": [{"grid_points": n, "runs": len(by_n[n]), "median_seconds": median(by_n[n]),
                                     "seconds_per_time_unit": p} for n, p in points]}
        data = {"created": datetime.now(timezone.utc).isoformat(timespec="seconds"), "platform": platform.platform(),
                "processor": platform.processor(), "logical_processors": os.cpu_count(),
                "parallel_runs": self.jobs, "profiles": [profile]}
        path = self.study.result_dir / "run_times.json"
        path.write_text(json.dumps(data, indent=2), encoding="utf-8")
        return path

    def collect(self) -> Path:
        """All results in one table (long format, one row per output value)."""
        s = self.study
        keys = [f.key for f in s.factors]
        path = s.result_dir / "results.csv"
        with path.open("w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh, delimiter=";")
            w.writerow(["run"] + keys + ["status", "seconds", "variable", "calculation", "compartment", "zone",
                                         "time", "position", "coordinate_mode", "value"])
            for run in s.runs:
                st = self.status(run)
                head = [run["id"]] + [run["values"].get(k, "") for k in keys] + [st.get("status", "not run"), st.get("seconds", "")]
                d = self.run_dir(run)
                if st.get("status") not in ("done", "partial"):
                    w.writerow(head + [""] * 8)
                    continue
                for r in read_results(d / "run.par", d / "outputs.def", d / "results.res", allow_missing=True):
                    w.writerow(head + [r["variable"], r["calculation"], r["compartment"], r["zone_index"],
                                       r["time"], r["space_coordinate"], r["coordinate_mode"],
                                       "NA" if r["value"] is None else r["value"]])
        return path


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m aquasim_interface.study", description=__doc__.split("\n\n")[0])
    p.add_argument("command", choices=["run", "list"])
    p.add_argument("study", help="study file (.toml)")
    p.add_argument("--jobs", type=int, help=f"parallel runs (default: from the study file; recommended here: {recommended_jobs()})")
    p.add_argument("--retry", action="store_true", help="repeat failed runs")
    a = p.parse_args(argv)
    study = load_study(a.study)
    if a.command == "list":
        check_model(study)
        print(f"{study.name}: {len(study.runs)} runs")
        for run in study.runs:
            print(run["id"], ", ".join(f"{k}={v}" for k, v in run["values"].items()))
        return 0
    return StudyRunner(study, a.jobs, a.retry).execute()


if __name__ == "__main__":
    sys.exit(main())
