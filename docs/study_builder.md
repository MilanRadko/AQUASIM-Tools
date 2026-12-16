<!-- AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-assisted documentation | Generated: 2026-12-16T12:00:00Z | Human review: pending -->

# Study builder and study runner

## Workflow
1. Open `tools/study_builder.html` and drop the model (`.aqu`).
2. **Simulated time** (optional): end time of the model's active calculation for all runs; the output steps continue with the last step size. The model file is not changed; the run-time estimate and the check of output times use the new end time.
3. **What to vary**: tick grid points of a biofilm compartment and/or constants. Values as a list (`10 20 50 100` or `10, 20, 50`; decimal point), as start, step and number, or logarithmically spaced. Values must lie within the range the model sets for the constant. Grid points: at least 7 (= 5 volumes); AQUASIM 2.1g does not read a biofilm compartment with fewer ("problem during reading loadfile", tested 2026-12-16). Every combination is run (full factorial).
4. **What to record**: blocks of variables, compartment, zone, times and positions (relative 0…1 or absolute in m). In a biofilm compartment zone 1 is the biofilm matrix, zone 0 the bulk volume.
5. **Number of runs and run time**: the page shows the number of runs and, once a benchmark file is loaded, the estimated duration for the chosen number of parallel runs.
6. **Files, programs and processors**: paths are pasted (a browser cannot read them from a folder dialog) and remembered in the browser. *Parallel runs*: the page proposes the number of logical processors minus one, so one stays free for other work.
7. **Script and command**: save the study file (`.toml`) and the script (`.py`) into the script folder and run the PowerShell command.

## Designs (reduced experiment plans)
Choose the design at the top of *What to vary*. For every design except the full factorial, each ticked constant gets a **low** and a **high** value (tick **log** for quantities spanning orders of magnitude; the levels are then spread evenly on the log scale). Grid points are not part of a design: every design point is run with each grid setting.

| Design | Runs (k constants) | Use |
|---|---|---|
| Full factorial | product of the numbers of values | few factors, every combination |
| One at a time | 1 + 2k | first look: each factor low and high, others at the model value; local effects only |
| Two-level fractional factorial 2^(k−p) | 2^(k−p) (k = 3…11) | effects and interactions with fewer runs; the page shows generators and resolution (III: main effects aliased with two-factor interactions; IV: main effects clear; V: two-factor interactions clear) |
| Plackett–Burman | 8, 12, 16, 20, 24 or 32 | screening many factors (main effects only) |
| Box–Behnken | 13 / 25 / 41 (k = 3/4/5) | quadratic response surface, three levels, no extreme corners |
| Central composite, face-centred | 2^k (or a resolution V+ fraction for k ≥ 6) + 2k + 1 | quadratic response surface, k = 2…8 |
| Latin hypercube | chosen (rule of thumb 10k) | space-filling exploration, e.g. for a surrogate model; seeded, reproducible |
| Morris | r (k + 1), r trajectories (typically 10–20) | global sensitivity screening: elementary effects give μ* (influence) and σ (non-linearity / interaction) |

Simulations are deterministic, so centre points are run once. The resolution of fractional designs is computed from the generators (Montgomery, *Design and Analysis of Experiments*); Plackett–Burman designs (Plackett & Burman 1946) are checked for orthogonality in the tests.

The study file then lists every run in `[[run]]` tables (factor values and, for Morris, trajectory and step; for one at a time, which factor changed). `design.csv` in the result folder repeats this table next to `results.csv`. ## Evaluation
The generated script evaluates the study when the runs are finished; to repeat it, use the evaluation command shown by the study builder or
`python -m aquasim_interface.evaluate <result folder>` in the AQUASIM Tools folder. It writes into `<result folder>/evaluation`:

- `effects.csv` – per response (variable, place, time) and grid setting: model, R², and the ranked terms with coefficient b (coded units: −1 = lowest, +1 = highest value used; log scale for log factors) and, for main effects, the change from low to high (2·b);
- `morris.csv` – for Morris designs: μ*, μ and σ of the elementary effects per factor;
- `grid.csv` – if several grid settings were run: relative deviation of each response from the finest grid for the same constants;
- `report.html` – overview of all responses, bar charts of the effects (Morris: μ*–σ diagram) and the tables.

Models: main effects for Plackett–Burman and fractional factorials of resolution III/IV; main effects and two-factor interactions for two-level designs of resolution ≥ V; quadratic for Box–Behnken, central composite, Latin hypercube and full factorials with three or more levels. With too few runs the model is reduced. Simulations are deterministic, so there are no p-values; R² shows how much of the variation the model explains. One at a time: change from the model values to each low and high value. Morris: elementary effects along each trajectory (Morris 1991), μ* as in Campolongo et al. (2007).

## What the run does
`python -m aquasim_interface.study run study.toml` (called by the script):
- checks the model: factors exist, values within the ranges, output variables and compartments exist;
- runs every combination of the factor values, or the runs listed in `[[run]]` (reduced designs);
- writes one folder per run under `<results>/<study>/runs/` with `model.aqu` (grid points and constants set), `run.par`, `outputs.def`, `results.res`, `aquasim.log`, `status.json`;
- runs `aquasimb -r` for each run, several in parallel;
- writes `results.csv` (one row per run and output value) and `study_info.json` (interface version from git, Python, computer, time);
- marks a run **partial** when the simulation ran but AQUASIM could not calculate some requested values (`NA` in `results.res`, log: "calculation of model results only partially successful"); its values and run time are kept, missing values are `NA` in `results.csv`;
- refuses output times outside the calculation before starting (they always give `NA`);
- skips finished and partial runs when started again; `--retry` repeats failed runs.

`python -m aquasim_interface.study list study.toml` lists the runs without starting AQUASIM. `design.csv` holds the design table of the study.

## Run-time estimate (benchmark)
Run times depend on the computer and the model. Measure once per computer:

```powershell
python -m aquasim_interface.benchmark --aquasim "C:\Program Files\AQUASIM\aquasimb.exe" `
  --model simple=examples\models\biofilm_simple.aqu --model complex=C:\models\your_model.aqu `
  --grid 10 20 50 100 --out benchmark.json
```

For each model and number of grid points the active calculations are simulated once; the time per simulated time unit is fitted as `a · n^b`. Load `benchmark.json` in the study builder (*Load run times*) and choose the profile closest to your model.

Built in is one measured profile (`data/run_times/`): a nitrogen-removal biofilm model with 14 state variables on a notebook with 8 logical processors, 7 runs in parallel, 7–100 grid points – run time per run about 4 s (7 grid points), 30 s (20), 2.4 min (50) and 7.7 min (100) for 2000 simulated days; fit `a · n^1.77`. Use it only as an order of magnitude.

Every finished study also writes `run_times.json` into its result folder: the median run time per number of grid points, fitted the same way (with only one grid size, run time is assumed proportional to the number of grid points). Load it to estimate the next study with the same model. These times were measured with runs in parallel, so they already include the slow-down from sharing the computer. The estimate is the sum of `a · n^b · (simulated time span)` over all runs, distributed over the parallel runs (longest first). It ignores the effect of parameter values on the solver (stiff cases take longer).

## Notes
- Each run simulates the active calculation as stored in the model, or up to the end time set in the study.
- Check the grid first (vary only the grid points), then vary model parameters on a grid that is fine enough.
- Without AQUASIM the tests use a stand-in program (`tests/fake_aquasim`) that writes files in AQUASIM's layout; it checks the orchestration, not AQUASIM.
