# AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-16T12:00:00Z | Human review: pending
"""Study runner and .aqu tree, without AQUASIM (a stand-in program writes the files)."""
from pathlib import Path
import csv
import json
import os
import shutil
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from aquasim_interface.aqu_tree import AquModel, aquasim_number  # noqa: E402
from aquasim_interface.benchmark import fit_power_law  # noqa: E402
from aquasim_interface.study import StudyRunner, expand, load_study, Factor  # noqa: E402

MODELS = ROOT / "examples" / "models"
FAKE = ROOT / "tests" / "fake_aquasim" / "aquasimb"


class AquTree(unittest.TestCase):
    def test_round_trip(self):
        for f in MODELS.glob("*.aqu"):
            raw = f.read_bytes().decode("latin-1")
            self.assertEqual(AquModel(raw).text(), raw, f.name)

    def test_set_constant_and_grid(self):
        m = AquModel.read(MODELS / "biofilm_simple.aqu")
        m.set_constant("b_H", 0.3)
        m.set_grid_points("Biofilm", 50)
        again = AquModel(m.text())
        self.assertEqual(again.get_constant("b_H"), 0.3)
        self.assertEqual(again.get_grid_points("Biofilm"), 50)
        changed = [a for a, b in zip(m.text().split("{"), AquModel.read(MODELS / "biofilm_simple.aqu").text().split("{")) if a != b]
        self.assertTrue(changed)

    def test_range_and_names(self):
        m = AquModel.read(MODELS / "biofilm_simple.aqu")
        with self.assertRaises(ValueError):
            m.set_constant("b_H", 50)
        with self.assertRaises(KeyError):
            m.set_constant("nope", 1)
        with self.assertRaises(ValueError):
            m.set_grid_points("Biofilm", 6)  # AQUASIM 2.1g reads 7 or more
        m.set_grid_points("Biofilm", 7)

    def test_number_format(self):
        self.assertEqual([aquasim_number(x) for x in ["3.0", "0.00002", "1e6", "0.1", "-1e-6", "1e15"]],
                         ["3", "2e-005", "1000000", "0.1", "-1e-006", "1e+015"])

    def test_end_time(self):
        m = AquModel.read(MODELS / "biofilm_simple.aqu")
        self.assertEqual(m.set_end_time(0, 150), [(1.0, 150)])
        self.assertEqual(AquModel(m.text()).calculations()[0].end_time, 150)
        m = AquModel.read(MODELS / "biofilm_simple.aqu")
        self.assertEqual(m.set_end_time(0, 60.5), [(1.0, 60), (0.5, 1)])
        with self.assertRaises(ValueError):
            m.set_end_time(0, 0)

    def test_calculation(self):
        c = AquModel.read(MODELS / "biofilm_simple.aqu").calculations()[0]
        self.assertEqual((c.name, c.number, c.end_time, c.active), ("calc", 0, 100.0, True))


class Study(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)

    def write(self, jobs=2, extra=""):
        text = f'''
[study]
name = "test"
model = "{(MODELS / 'biofilm_simple.aqu').as_posix()}"
result_dir = "results"
aquasim = "{FAKE.as_posix()}"
jobs = {jobs}

[[factor]]
kind = "grid_points"
name = "Biofilm"
values = [10, 20, 50]

[[factor]]
kind = "constant"
name = "b_H"
values = [0.2, 0.4]
{extra}
[[output]]
variables = ["X_I", "S"]
calculation = 0
compartment = "Biofilm"
zone = 1
times = [50, 100]
positions = [0.0, 1.0]
coordinate_mode = "r"
'''
        p = self.tmp / "study.toml"
        p.write_text(text, encoding="utf-8")
        return p

    def test_expand(self):
        runs = expand([Factor("grid_points", "B", [10, 20]), Factor("constant", "k", [1, 2, 3])])
        self.assertEqual(len(runs), 6)
        self.assertEqual(runs[-1]["values"], {"grid_points[B]": 20, "k": 3})

    @unittest.skipIf(os.name == "nt", "stand-in program is a POSIX script")
    def test_run_collect_restart(self):
        os.environ["FAKE_AQUASIM_SLEEP"] = "0.15"  # measurable run times for run_times.json
        self.addCleanup(os.environ.pop, "FAKE_AQUASIM_SLEEP")
        study = load_study(self.write())
        self.assertEqual(len(study.runs), 6)
        lines = []
        self.assertEqual(StudyRunner(study, out=lines.append).execute(), 0)
        with (study.result_dir / "results.csv").open(encoding="utf-8") as fh:
            rows = list(csv.DictReader(fh, delimiter=";"))
        self.assertEqual(len(rows), 6 * 8)
        for r in rows:  # stand-in: value = grid points + b_H -> the run's model and .par were used
            self.assertAlmostEqual(float(r["value"]), float(r["grid_points[Biofilm]"]) + float(r["b_H"]))
        model = AquModel.read(study.result_dir / "runs" / "run0006" / "model.aqu")
        self.assertEqual((model.get_grid_points("Biofilm"), model.get_constant("b_H")), (50, 0.4))
        times = json.loads((study.result_dir / "run_times.json").read_text())["profiles"][0]
        self.assertEqual([m["grid_points"] for m in times["measurements"]], [10, 20, 50])
        self.assertGreater(times["a"], 0)
        info = json.loads((study.result_dir / "study_info.json").read_text())
        self.assertEqual(info["runs"], 6)
        lines.clear()
        StudyRunner(load_study(self.write()), out=lines.append).execute()
        self.assertIn("6 already finished", lines[0])

    @unittest.skipIf(os.name == "nt", "stand-in program is a POSIX script")
    def test_failed_run_recorded(self):
        os.environ["FAKE_AQUASIM_FAIL_GRID"] = "50"
        self.addCleanup(os.environ.pop, "FAKE_AQUASIM_FAIL_GRID")
        study = load_study(self.write())
        self.assertEqual(StudyRunner(study, out=lambda s: None).execute(), 1)
        states = [json.loads((study.result_dir / "runs" / r["id"] / "status.json").read_text())["status"] for r in study.runs]
        self.assertEqual(states.count("failed"), 2)

    @unittest.skipIf(os.name == "nt", "stand-in program is a POSIX script")
    def test_partial_results_kept(self):
        os.environ["FAKE_AQUASIM_NA_AFTER"] = "60"  # outputs at t = 100 become NA
        self.addCleanup(os.environ.pop, "FAKE_AQUASIM_NA_AFTER")
        os.environ["FAKE_AQUASIM_SLEEP"] = "0.15"
        self.addCleanup(os.environ.pop, "FAKE_AQUASIM_SLEEP")
        study = load_study(self.write())
        self.assertEqual(StudyRunner(study, out=lambda s: None).execute(), 0)
        st = json.loads((study.result_dir / "runs" / "run0001" / "status.json").read_text())
        self.assertEqual((st["status"], st["missing_values"]), ("partial", 4))
        with (study.result_dir / "results.csv").open(encoding="utf-8") as fh:
            values = [r["value"] for r in csv.DictReader(fh, delimiter=";")]
        self.assertEqual((values.count("NA"), len(values)), (24, 48))
        self.assertTrue((study.result_dir / "run_times.json").is_file())
        # a status file of an earlier version ("failed") is turned into "partial" without a new run
        sf = study.result_dir / "runs" / "run0002" / "status.json"
        st = json.loads(sf.read_text()); st["status"] = "failed"; sf.write_text(json.dumps(st))
        lines = []
        # the old study file asks for a time outside the calculation: no new run is needed, so no refusal
        p = self.write()
        p.write_text(p.read_text().replace("times = [50, 100]", "times = [50, 3500]"))
        StudyRunner(load_study(p), out=lines.append).execute()
        self.assertTrue(any("marked as partial" in x for x in lines))
        self.assertEqual(json.loads(sf.read_text())["status"], "partial")

    @unittest.skipIf(os.name == "nt", "stand-in program is a POSIX script")
    def test_study_end_time(self):
        p = self.write()
        p.write_text(p.read_text().replace("jobs = 2", "jobs = 2\nend_time = 300").replace("times = [50, 100]", "times = [50, 300]"))
        study = load_study(p)
        self.assertEqual(StudyRunner(study, out=lambda s: None).execute(), 0)
        model = AquModel.read(study.result_dir / "runs" / "run0003" / "model.aqu")
        self.assertEqual(model.calculations()[0].end_time, 300)
        self.assertEqual(AquModel.read(MODELS / "biofilm_simple.aqu").calculations()[0].end_time, 100)  # model file unchanged

    def test_output_time_after_end_refused(self):
        from aquasim_interface.study import check_model
        p = self.write()
        p.write_text(p.read_text().replace("times = [50, 100]", "times = [50, 3500]"))
        with self.assertRaisesRegex(ValueError, "outside calculation"):
            check_model(load_study(p))

    def test_only_grid_factor_uses_a_model_constant(self):
        p = self.write()
        p.write_text(p.read_text().replace('[[factor]]\nkind = "constant"\nname = "b_H"\nvalues = [0.2, 0.4]\n', ""))
        from aquasim_interface.study import run_model
        study = load_study(p)
        _, row = run_model(AquModel.read(study.model), study, study.runs[0]["values"])
        self.assertEqual(len(row), 1)

    @unittest.skipIf(os.name == "nt", "stand-in program is a POSIX script")
    def test_explicit_runs(self):
        p = self.write()
        text = p.read_text().replace('values = [10, 20, 50]', 'values = [10, 20]').replace("values = [0.2, 0.4]", "values = [0.2, 0.4, 0.3]")
        text = text.replace("[[output]]", '''[design]
type = "oat"

[[run]]
values = { "grid_points[Biofilm]" = 10, b_H = 0.3 }
changed = "(model values)"

[[run]]
values = { "grid_points[Biofilm]" = 20, b_H = 0.2 }
changed = "b_H"

[[output]]''', 1)
        p.write_text(text)
        study = load_study(p)
        self.assertEqual([r["values"] for r in study.runs], [{"grid_points[Biofilm]": 10, "b_H": 0.3}, {"grid_points[Biofilm]": 20, "b_H": 0.2}])
        self.assertEqual(study.design, {"type": "oat"})
        self.assertEqual(StudyRunner(study, out=lambda s: None).execute(), 0)
        with (study.result_dir / "design.csv").open(encoding="utf-8") as fh:
            rows = list(csv.reader(fh, delimiter=";"))
        self.assertEqual(rows[0], ["run", "grid_points[Biofilm]", "b_H", "changed"])
        self.assertEqual(rows[2], ["run0002", "20", "0.2", "b_H"])
        bad = p.read_text().replace('values = { "grid_points[Biofilm]" = 20, b_H = 0.2 }', 'values = { b_H = 0.2 }')
        p.write_text(bad)
        with self.assertRaisesRegex(ValueError, "missing"):
            load_study(p)

    def test_checks(self):
        from aquasim_interface.study import check_model
        bad = self.write(extra='\n[[factor]]\nkind = "constant"\nname = "f_i"\nvalues = [0.5, 2]\n')
        with self.assertRaisesRegex(ValueError, "outside the range"):
            check_model(load_study(bad))
        p = self.write()
        p.write_text(p.read_text().replace('name = "Biofilm"\nvalues', 'name = "Film"\nvalues'))
        with self.assertRaisesRegex(ValueError, "not found"):
            check_model(load_study(p))


class Paths(unittest.TestCase):
    def test_quotes_from_copy_as_path_removed(self):
        from aquasim_interface.study import clean_path
        self.assertEqual(clean_path(' "C:\\Users\\me\\model.aqu" '), "C:\\Users\\me\\model.aqu")
        self.assertEqual(clean_path("'C:\\a b\\x.aqu'"), "C:\\a b\\x.aqu")
        self.assertEqual(clean_path("C:\\plain"), "C:\\plain")
        self.assertEqual(clean_path('"C:\\models\\only_leading.aqu'), "C:\\models\\only_leading.aqu")

    def test_quoted_model_path_in_study_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            model = (MODELS / "biofilm_simple.aqu").as_posix()
            p = Path(tmp) / "s.toml"
            p.write_text(f'''[study]
name = "q"
model = '"{model}"'
result_dir = "r"
[[output]]
variables = ["S"]
calculation = 0
compartment = "Biofilm"
zone = 1
times = [100]
positions = [0]
coordinate_mode = "r"
''', encoding="utf-8")
            self.assertEqual(load_study(p).model, Path(model))


class Benchmark(unittest.TestCase):
    def test_power_law(self):
        a, b = fit_power_law([(n, 0.002 * n ** 1.5) for n in (10, 20, 50, 100)])
        self.assertAlmostEqual(a, 0.002, places=6)
        self.assertAlmostEqual(b, 1.5, places=6)


if __name__ == "__main__":
    unittest.main()
