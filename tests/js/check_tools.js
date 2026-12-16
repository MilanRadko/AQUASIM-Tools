// AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-16T12:00:00Z | Human review: pending
// Runs the DOM-free parts of the HTML tools in Node and prints JSON.
// Usage: node tests/js/check_tools.js <repository root>
"use strict";
const fs = require("fs");
const path = require("path");
const root = process.argv[2];
const C = require(path.join(root, "src/viewer/core.js"));
const S = require(path.join(root, "src/builder/study_core.js"));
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
process.stdout.write(JSON.stringify(out));
