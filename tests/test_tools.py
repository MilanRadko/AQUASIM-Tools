# AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-16T12:00:00Z | Human review: pending
"""HTML tools: DOM-free logic in Node, generated study files read by the Python runner, built files up to date."""
from pathlib import Path
import json
import shutil
import subprocess
import sys
import tempfile
import tomllib
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from aquasim_interface.study import expand, load_study  # noqa: E402

NODE = shutil.which("node")


@unittest.skipUnless(NODE, "Node.js not installed")
class ToolLogic(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        done = subprocess.run([NODE, str(ROOT / "tests" / "js" / "check_tools.js"), str(ROOT)], capture_output=True, text=True, timeout=60)
        if done.returncode:
            raise AssertionError(done.stderr)
        cls.r = json.loads(done.stdout)

    def test_viewer_round_trip_examples(self):
        self.assertTrue(self.r["roundTrip"] and all(self.r["roundTrip"].values()), self.r["roundTrip"])
        for name, v in self.r["validate"].items():
            self.assertEqual(v["errors"], [], name)

    def test_values(self):
        v = self.r["values"]
        self.assertEqual(v[0]["values"], [10, 20, 50, 100])
        self.assertIn("ambiguous", v[1]["error"])
        self.assertEqual(v[2]["values"], [0.2, 0.4, 0.6])
        self.assertEqual(v[3]["values"], [0.01, 0.1, 1])
        self.assertIn("Outside the range", v[4]["error"])
        self.assertIn("whole numbers", v[5]["error"])
        self.assertIn("≥ 7", v[6]["error"])

    def test_runs_and_estimate(self):
        self.assertEqual(self.r["runCount"], 12)
        self.assertEqual(self.r["firstRuns"], [[10, 0.2], [10, 0.4], [10, 0.6], [20, 0.2]])
        e = self.r["estimate"]  # 0.001 * n * 100 s per run: 3 runs each at 10, 20, 50, 100 grid points
        self.assertAlmostEqual(e["total"], 3 * 0.1 * (10 + 20 + 50 + 100))
        self.assertAlmostEqual(e["wall"], 27.0)  # run times 3x1, 3x2, 3x5, 3x10 s, longest first on 2 processors: 27 s each
        self.assertEqual(e["jobs"], 2)
        self.assertEqual(self.r["estimateNoGrid"]["jobs"], 3)

    def test_generated_files(self):
        data = tomllib.loads(self.r["toml"])
        self.assertEqual(data["study"]["aquasim"], "C:\\Program Files\\AQUASIM\\aquasimb.exe")
        self.assertEqual([f["values"] for f in data["factor"]], [[10, 20, 50, 100], [0.2, 0.4, 0.6]])
        self.assertNotIn("end_time", data["study"])
        self.assertEqual(tomllib.loads(self.r["tomlEnd"])["study"]["end_time"], 3000)
        self.assertIn("INTERFACE = Path(r'C:\\tools\\aquasim-tools')", self.r["script"])
        compile(self.r["script"], "demo.py", "exec")
        self.assertEqual(self.r["powershell"], "& 'C:\\Program Files\\Python312\\python.exe' 'C:\\studies\\demo.py'")
        self.assertIn("letters, digits", self.r["badName"])

    def test_designs(self):
        expected = {"3-1": 3, "4-1": 4, "5-1": 5, "5-2": 3, "6-1": 6, "6-2": 4, "6-3": 3, "7-1": 7, "7-2": 4, "7-3": 4,
                    "7-4": 3, "8-2": 5, "8-3": 4, "8-4": 4, "9-3": 4, "9-4": 4, "9-5": 3, "10-4": 4, "10-5": 4,
                    "10-6": 3, "11-5": 4, "11-6": 4, "11-7": 3}  # resolutions of the standard designs
        self.assertEqual(self.r["resolutions"], expected)
        self.assertTrue(self.r["fractionalOrthogonal"])
        self.assertEqual(self.r["pb"], [[7, 8, True], [11, 12, True], [15, 16, True], [19, 20, True], [23, 24, True], [31, 32, True]])
        self.assertEqual(self.r["bbd"], [13, 25, 41])
        self.assertEqual(self.r["ccd"], [9, 15, 45, 81])
        self.assertEqual(self.r["lhsStrata"], [12, 12, 12])  # every interval used once per factor
        self.assertTrue(self.r["lhsSameSeed"])
        self.assertEqual(self.r["morris"], {"runs": 25, "oneChangePerStep": True, "inRange": True})
        self.assertEqual(self.r["oat"], [[0.5, 2], [0.1, 2], [1, 2], [0.5, 1], [0.5, 3]])
        self.assertEqual(self.r["decodeLog"], [0.01, 0.1, 1])

    def test_runner_reads_builder_output_in_the_same_order(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "demo.toml"
            p.write_text(self.r["toml"], encoding="utf-8")
            study = load_study(p)
            self.assertEqual([list(r["values"].values()) for r in study.runs][:4], self.r["firstRuns"])
            self.assertEqual(len(expand(study.factors)), self.r["runCount"])


class Built(unittest.TestCase):
    def test_tools_up_to_date(self):
        done = subprocess.run([sys.executable, str(ROOT / "scripts" / "build_html.py"), "--check"], capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)

    def test_run_time_profile_built_in(self):
        html = (ROOT / "tools" / "study_builder.html").read_text(encoding="utf-8")
        block = html.split('id="profiles-builtin">')[1].split("</script>")[0]
        profiles = json.loads(block.replace("<\\/", "</"))
        self.assertEqual(len(profiles), 1)
        p = profiles[0]
        self.assertAlmostEqual(p["a"] * 100 ** p["b"] * 2000, 480, delta=10)  # measured median 460 s at 100 grid points
        self.assertEqual(p["range"], [7, 10, 20, 50, 100])

    def test_only_published_references_built_in(self):
        html = (ROOT / "tools" / "model_viewer.html").read_text(encoding="utf-8")
        block = html.split('id="ref-builtin">')[1].split("</script>")[0]
        data = json.loads(block.replace("<\\/", "</"))
        status = data["columns"].index("status")
        self.assertTrue(data["rows"])
        self.assertTrue(all(r[status] == "approved" for r in data["rows"]))
        self.assertEqual({r[0] for r in data["rows"]}, {"Lackner et al. 2008"})


if __name__ == "__main__":
    unittest.main()
