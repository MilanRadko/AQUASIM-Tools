# AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-16T23:00:00Z | Human review: pending
"""Evaluation of studies: known response functions must be recovered."""
from pathlib import Path
import csv
import json
import math
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from aquasim_interface.evaluate import evaluate, lstsq, write_csv, write_report  # noqa: E402

NODE = shutil.which("node")


def design_rows(spec: dict, factors: list[dict]) -> dict:
    """Design from the study builder's own code (src/builder/designs.js)."""
    js = f"""const D=require({json.dumps(str(ROOT / 'src/builder/designs.js'))});
const d=D.make({json.dumps(spec)},{json.dumps(factors)});
process.stdout.write(JSON.stringify({{values:d.values,meta:d.meta,info:d.info}}));"""
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


def write_study(folder: Path, names, rows, ys, design: dict, meta=None, grid=None):
    """A result folder as study.py writes it, with given response values."""
    folder.mkdir(parents=True, exist_ok=True)
    keys = (["grid_points[Film]"] if grid else []) + names
    (folder / "study_info.json").write_text(json.dumps({"study": "t", "design": design}))
    toml = "[study]\nname='t'\nmodel='m'\nresult_dir='r'\n" + "".join(
        ([f"[[factor]]\nkind='grid_points'\nname='Film'\nvalues=[1]\n"] if grid else []) +
        [f"[[factor]]\nkind='constant'\nname='{n}'\nvalues=[1]\n" for n in names])
    (folder / "study.toml").write_text(toml)
    extra = sorted({k for m in (meta or []) for k in m})
    with (folder / "design.csv").open("w", newline="") as fh:
        w = csv.writer(fh, delimiter=";")
        w.writerow(["run"] + keys + extra)
        for i, r in enumerate(rows):
            w.writerow([f"run{i + 1:04d}"] + list(r) + [(meta[i] if meta else {}).get(k, "") for k in extra])
    with (folder / "results.csv").open("w", newline="") as fh:
        w = csv.writer(fh, delimiter=";")
        w.writerow(["run"] + keys + ["status", "seconds", "variable", "calculation", "compartment", "zone", "time", "position", "coordinate_mode", "value"])
        for i, (r, y) in enumerate(zip(rows, ys)):
            w.writerow([f"run{i + 1:04d}"] + list(r) + ["done", 1, "X_I", 0, "Film", 1, 100, 0.5, "r", "NA" if y is None else y])


class Evaluate(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)

    def test_lstsq(self):
        X = [[1, x, x * x] for x in (0, 1, 2, 3, 4)]
        y = [2 + 3 * x - 0.5 * x * x for x in (0, 1, 2, 3, 4)]
        for a, b in zip(lstsq(X, y), [2, 3, -0.5]):
            self.assertAlmostEqual(a, b, places=10)

    @unittest.skipUnless(NODE, "Node.js not installed")
    def test_box_behnken_recovers_quadratic_model(self):
        factors = [{"low": 0.2, "high": 0.6, "log": False}, {"low": 1, "high": 3, "log": False}, {"low": 0.01, "high": 1, "log": True}]
        d = design_rows({"type": "bbd"}, factors)
        def f(v):  # coded: x1, x2 linear; x3 on log scale
            x1 = (v[0] - 0.4) / 0.2
            x2 = (v[1] - 2) / 1
            x3 = (math.log(v[2]) - math.log(0.1)) / math.log(10)
            return 5 + 2 * x1 - 1 * x2 + 0.5 * x3 + 0.8 * x1 * x2 + 1.5 * x1 * x1
        write_study(self.tmp, ["a", "b", "c"], d["values"], [f(v) for v in d["values"]],
                    {"type": "bbd", "ranges": "a linear 0.2…0.6; b linear 1…3; c log 0.01…1"})
        ev = evaluate(self.tmp)
        fit = ev["results"][0]["fit"]
        self.assertEqual(fit["model"], "quadratic")
        self.assertAlmostEqual(fit["r2"], 1.0, places=9)
        coef = {t["term"]: t["coefficient"] for t in fit["terms"]}
        for term, value in {"a": 2, "b": -1, "c": 0.5, "a × b": 0.8, "a²": 1.5, "b²": 0, "c²": 0, "a × c": 0, "b × c": 0}.items():
            self.assertAlmostEqual(coef[term], value, places=8, msg=term)
        self.assertEqual(fit["terms"][0]["term"], "a")
        self.assertAlmostEqual(fit["terms"][0]["low_to_high"], 4)
        files = write_csv(ev, self.tmp / "evaluation") + [write_report(ev, self.tmp / "evaluation")]
        self.assertTrue(all(p.is_file() for p in files))
        self.assertIn("R² = 1.000", (self.tmp / "evaluation" / "report.html").read_text(encoding="utf-8"))

    @unittest.skipUnless(NODE, "Node.js not installed")
    def test_resolution_iii_gives_main_effects_only(self):
        d = design_rows({"type": "fractional", "p": 4}, [{"low": 0, "high": 1, "log": False}] * 7)
        names = list("abcdefg")
        ys = [10 + 3 * (2 * v[0] - 1) - 2 * (2 * v[3] - 1) for v in d["values"]]
        write_study(self.tmp, names, d["values"], ys, {"type": "fractional", "resolution": 3})
        fit = evaluate(self.tmp)["results"][0]["fit"]
        self.assertEqual(fit["model"], "main")
        coef = {t["term"]: t["coefficient"] for t in fit["terms"]}
        self.assertAlmostEqual(coef["a"], 3)
        self.assertAlmostEqual(coef["d"], -2)
        self.assertAlmostEqual(coef["b"], 0)

    @unittest.skipUnless(NODE, "Node.js not installed")
    def test_morris(self):
        factors = [{"low": 0, "high": 1, "log": False}] * 3
        d = design_rows({"type": "morris", "trajectories": 8, "seed": 2}, factors)
        meta = [{"trajectory": m["trajectory"], "step": m["step"]} for m in d["meta"]]
        # y = 4 u1 + 0 u2 + u3² : EE(u1) = 4 exactly, EE(u2) = 0, EE(u3) varies
        ys = [4 * v[0] + v[2] ** 2 for v in d["values"]]
        write_study(self.tmp, ["a", "b", "c"], d["values"], ys, {"type": "morris"}, meta)
        rows = {r["factor"]: r for r in evaluate(self.tmp)["results"][0]["morris"]}
        self.assertAlmostEqual(rows["a"]["mu_star"], 4)
        self.assertAlmostEqual(rows["a"]["sigma"], 0)
        self.assertAlmostEqual(rows["b"]["mu_star"], 0)
        self.assertGreater(rows["c"]["sigma"], 0)
        self.assertEqual(rows["a"]["effects"], 8)
        self.assertEqual(rows["a"]["rank"], 1)

    @unittest.skipUnless(NODE, "Node.js not installed")
    def test_one_at_a_time_and_missing_values(self):
        d = design_rows({"type": "oat"}, [{"low": 1, "high": 3, "log": False, "base": 2}, {"low": 10, "high": 30, "log": False, "base": 20}])
        ys = [v[0] * 10 + v[1] for v in d["values"]]
        ys[-1] = None  # b high has no value (NA)
        write_study(self.tmp, ["a", "b"], d["values"], ys, {"type": "oat"})
        entry = evaluate(self.tmp)["results"][0]
        self.assertEqual(entry["missing"], 1)
        fit = entry["fit"]
        rows = {t["term"]: t for t in fit["terms"]}
        self.assertAlmostEqual(rows["a"]["low_to_high"], 20)
        self.assertIsNone(rows["b"]["to_high"])
        self.assertAlmostEqual(rows["a"]["to_low"], -10)

    def test_grid_convergence(self):
        rows, ys = [], []
        for g, err in ((10, 0.1), (50, 0.01), (100, 0.0)):
            for a in (1.0, 2.0, 3.0):
                rows.append((g, a))
                ys.append(a * 10 * (1 + err))
        write_study(self.tmp, ["a"], rows, ys, {"type": "full"}, grid=True)
        ev = evaluate(self.tmp)
        g = {r["grid"]: r for r in ev["grid"]}
        self.assertAlmostEqual(g["Film: 10"]["max_rel_dev"], 0.1)
        self.assertAlmostEqual(g["Film: 50"]["median_rel_dev"], 0.01)
        self.assertEqual(len(ev["results"]), 3)  # one fit per grid setting


if __name__ == "__main__":
    unittest.main()
