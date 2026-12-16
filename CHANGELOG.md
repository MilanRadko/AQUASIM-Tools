<!-- AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-assisted documentation | Generated: 2026-12-16T12:00:00Z | Human review: pending -->

# Changelog

## Unreleased
- Evaluation of studies (`aquasim_interface/evaluate.py`): least-squares models (main effects, interactions, quadratic) chosen by design, one-at-a-time changes, Morris μ*/μ/σ, grid convergence against the finest grid; `effects.csv`, `morris.csv`, `grid.csv`, `report.html`. The generated study script evaluates after the runs; the study builder shows the evaluation command.
- Study builder, stage 2: designs of experiments – one at a time, two-level fractional factorial (k = 3…11, resolution shown), Plackett–Burman, Box–Behnken, central composite (face-centred), Latin hypercube (seeded maximin), Morris trajectories; low/high and log scale per constant; grid points crossed with the design; design preview and CSV. `study.py` runs explicit `[[run]]` lists and writes `design.csv`.
- End time of the simulation per study; default output time follows it; built-in run-time profile; run times of finished studies (`run_times.json`); runs with NA values kept as partial; output times checked against the calculation; quotes removed from pasted paths; grid points at least 7.
- Python interface (from a private development repository, cleaned for publication): `.par`/`.def` writers, result reader, batch runner, list-file reader; new generic `.aqu` reader/writer `aqu_tree.py`; study runner `study.py`; run-time benchmark `benchmark.py`.
- Model viewer and editor (`tools/model_viewer.html`) with the published reference values of Lackner et al. (2008) built in.
- Study builder, stage 1 (`tools/study_builder.html`): constants and grid points, full factorial, outputs, paths, parallel runs, run-time estimate, generated study file, Python script and PowerShell command.
- Example models `examples/models/decay_0D.aqu`, `examples/models/biofilm_simple.aqu`.
