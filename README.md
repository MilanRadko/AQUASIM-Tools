<!-- AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-assisted documentation | Generated: 2026-12-16T12:00:00Z | Human review: pending -->

# AQUASIM Tools

Open tools for [AQUASIM 2.1g](https://www.eawag.ch/en/department/siam/software/), the simulation program for aquatic systems by Peter Reichert (Eawag):

| Tool | What it does |
|---|---|
| [tools/model_viewer.html](tools/model_viewer.html) | Open an `.aqu` model in the browser: parameters, variables with formulas, processes as a matrix, compartments, a dependency graph and the AQUASIM listing; compare parameters with published values; edit the model or build a new one and export it as `.aqu`. [Guide](docs/model_viewer.md) |
| [tools/study_builder.html](tools/study_builder.html) | Choose constants and grid points to vary, the results to record and the folders; get a study file, a Python script and the PowerShell command that runs all simulations, several in parallel, with an estimate of the run time. [Guide](docs/study_builder.md) |
| [aquasim_interface](aquasim_interface) | Python package behind the study builder: reads and writes `.aqu` files, writes AQUASIM's batch input (`.par`, `.def`), runs `aquasimb`, reads the results, runs studies and the run-time benchmark. Standard library only. |

Both HTML tools are single files: download and open them in a browser. Nothing is uploaded; models stay on your computer.

## Requirements
- AQUASIM 2.1g for Windows (not included – obtain it from Eawag). The batch program `aquasimb.exe` and `aquasim.ini` must be in the installation folder.
- For running studies: Python 3.11 or newer (no further packages).
- For the HTML tools: a current browser (Edge, Firefox, Chrome).

## Quick start (studies)
1. Download or clone this repository, e.g. to `C:\tools\aquasim-tools`. `git pull` updates it; existing study scripts then use the new version.
2. Optional, once per computer: measure run times for the time estimate –
   `python -m aquasim_interface.benchmark --aquasim "C:\Program Files\AQUASIM\aquasimb.exe" --model simple=examples\models\biofilm_simple.aqu --grid 10 20 50 100` (run in the repository folder).
3. Open `tools/study_builder.html`, drop your model, choose what to vary and record, fill in the paths, save the two files and run the PowerShell command.

## Status
Study builder: constants, grid points and simulated time; full factorial or reduced designs (one at a time, fractional factorial, Plackett–Burman, Box–Behnken, central composite, Latin hypercube, Morris). Evaluation of studies: effects and response surfaces, Morris μ*/σ, grid convergence (`python -m aquasim_interface.evaluate`). Planned: further model inputs. See [CHANGELOG.md](CHANGELOG.md).

Not an official AQUASIM product. Results depend on the model and its numerical settings; check grid convergence and mass balances for your own application.

## License, authors, citation
[MIT](LICENSE). Maintainer: Ken M. Richter. Much of the code was written with AI assistants; tools and versions are listed in [AUTHORS.md](AUTHORS.md) and in a provenance line in each file ([docs/provenance.md](docs/provenance.md)).
