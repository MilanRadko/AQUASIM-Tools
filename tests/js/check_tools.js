// AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-16T12:00:00Z | Human review: pending
// Runs the DOM-free parts of the HTML tools in Node and prints JSON.
// Usage: node tests/js/check_tools.js <repository root>
"use strict";
const fs = require("fs");
const path = require("path");
const root = process.argv[2];
const C = require(path.join(root, "src/viewer/core.js"));
const S = require(path.join(root, "src/builder/study_core.js"));
const D = require(path.join(root, "src/builder/designs.js"));
const models = path.join(root, "examples/models");
const out = { roundTrip: {}, validate: {} };
for (const f of fs.readdirSync(models).filter((f) => f.endsWith(".aqu")).sort()) {
  const t = fs.readFileSync(path.join(models, f), "latin1");
  const m = C.readModel(t);
  out.roundTrip[f] = C.serialize(m) === t;
  out.validate[f] = C.validate(m);
}
out.values = [
  S.values({ mode: "list", text: "10, 20, 50, 100" }, true),
  S.values({ mode: "list", text: "0,1" }),
  S.values({ mode: "step", start: "0.2", step: "0.2", count: "3" }),
  S.values({ mode: "log", from: "0.01", to: "1", count: "3" }),
  S.values({ mode: "list", text: "0.5 2", min: 0, max: 1 }),
  S.values({ mode: "list", text: "2.5" }, true),
  S.values({ mode: "list", text: "5 7 10" }, true),
];
const factors = [{ kind: "grid_points", name: "Biofilm", values: [10, 20, 50, 100] }, { kind: "constant", name: "b_H", values: [0.2, 0.4, 0.6] }];
out.runCount = S.runCount(factors);
out.firstRuns = S.runs(factors).slice(0, 4);
out.estimate = S.estimate(factors, { a: 0.001, b: 1 }, 100, 20, 2);
out.estimateNoGrid = S.estimate([{ kind: "constant", name: "k", values: [1, 2, 3] }], { a: 0.01, b: 1.5 }, 10, 0, 4);
const study = { name: "demo", model: "C:\\models\\m.aqu", resultDir: "C:\\results\\demo", aquasim: "C:\\Program Files\\AQUASIM\\aquasimb.exe",
  interfaceDir: "C:\\tools\\aquasim-tools", python: "C:\\Program Files\\Python312\\python.exe", scriptDir: "C:\\studies", jobs: 3, factors: factors,
  outputs: [{ variables: ["X_I", "S"], calculation: 0, compartment: "Biofilm", zone: 1, times: [100], positions: [0, 0.5, 1], coordinateMode: "r" }],
  created: "2026-12-16" };
out.toml = S.toml(study);
out.tomlEnd = S.toml(Object.assign({}, study, { endTime: 3000, modelEndTime: 2000 }));
out.script = S.script(study);
out.powershell = S.powershell(study);
try { S.toml(Object.assign({}, study, { name: "bad name" })); out.badName = "accepted"; } catch (e) { out.badName = e.message; }
// designs
function orthogonal(c) {
  const k = c[0].length;
  for (let a = 0; a < k; a++) {
    if (c.reduce((t, r) => t + r[a], 0) !== 0) return false;
    for (let b = a + 1; b < k; b++) if (c.reduce((t, r) => t + r[a] * r[b], 0) !== 0) return false;
  }
  return true;
}
out.resolutions = {};
out.fractionalOrthogonal = true;
for (const key of Object.keys(D.GENERATORS)) {
  const [k, p] = key.split("-").map(Number);
  const d = D.fractional(k, p);
  out.resolutions[key] = d.info.resolution;
  if (!orthogonal(d.coded) || d.coded.length !== Math.pow(2, k - p)) out.fractionalOrthogonal = false;
}
out.pb = [7, 11, 15, 19, 23, 31].map((k) => { const d = D.plackettBurman(k); return [k, d.info.runs, orthogonal(d.coded)]; });
out.bbd = [3, 4, 5].map((k) => D.boxBehnken(k).coded.length);
out.ccd = [2, 3, 6, 8].map((k) => D.centralComposite(k).coded.length);
const lhs = D.latinHypercube(3, 12, 7);
out.lhsStrata = [0, 1, 2].map((j) => new Set(lhs.coded.map((r) => Math.floor(r[j] * 12))).size);
out.lhsSameSeed = JSON.stringify(D.latinHypercube(3, 12, 7).coded) === JSON.stringify(lhs.coded);
const mo = D.morris(4, 5, 4, 3);
out.morris = { runs: mo.coded.length, oneChangePerStep: mo.coded.every((r, i) => mo.meta[i].step === 0 ||
  r.filter((v, j) => Math.abs(v - mo.coded[i - 1][j]) > 1e-9).length === 1 &&
  r.every((v, j) => Math.abs(v - mo.coded[i - 1][j]) < 1e-9 || Math.abs(Math.abs(v - mo.coded[i - 1][j]) - 2 / 3) < 1e-9)),
  inRange: mo.coded.every((r) => r.every((v) => v >= -1e-12 && v <= 1 + 1e-12)) };
const made = D.make({ type: "oat" }, [{ low: 0.1, high: 1, log: true, base: 0.5 }, { low: 1, high: 3, log: false, base: 2 }]);
out.oat = made.values;
out.decodeLog = [-1, 0, 1].map((l) => D.decode(l, { low: 0.01, high: 1, log: true }, "pm1"));
process.stdout.write(JSON.stringify(out));
