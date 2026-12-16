<!-- AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-assisted documentation | Generated: 2026-12-16T12:00:00Z | Human review: pending -->

# Model viewer and editor

Open `tools/model_viewer.html` in a browser and drop an AQUASIM 2.1g system file (`.aqu`). Nothing leaves the browser.

## Tabs
- **Overview** – counts, compartments, calculations, temperature and pH hints.
- **Graph** – which constants, formulas, state variables, processes and compartments depend on each other.
- **Parameters / Variables** – sorted by category (kinetics, stoichiometry, biofilm, transport, operation, temperature/pH, …), the same order in all tabs. Badges mark temperature and pH dependence and parameters that shift the inert (non-active) fraction.
- **Processes** – stoichiometric matrix with rates.
- **Compartments** – settings, initial conditions, loadings, biofilm properties, links, calculations.
- **Reference values** – model parameters next to published values and your own CSV tables; a second `.aqu` can be loaded for comparison (values and structure).
- **Listing (.prn)** – the model in the layout of AQUASIM's printout. Drop a `.prn` printed by AQUASIM to compare line by line.
- **Checks** – unused parameters, inactive variables or processes, unknown names.
- **Changes & export** – change list, undo, check before export, export as `.aqu`.

## Editing and new models
*Edit model* makes values, formulas, rates, stoichiometric coefficients, compartment settings, initial conditions, loadings, biofilm properties, exchange coefficients and calculation steps editable in place. Forms add constants, formula and state variables, dynamic processes, mixed reactors, unconfined biofilm reactors (rigid matrix), diffusive links and calculations; *New model* starts from AQUASIM's empty system. Plots, confined biofilm reactors and parameter estimation are not written.

**Check every exported file once in AQUASIM**: open it, print it (File › Print to file), drop the `.prn` on the viewer with the model loaded – the Listing tab must report "identical".

## Reference values
Built in: published values only (see [data/references](../data/references/README.md)). Your own tables: *Add reference CSV*, UTF-8, semicolon, long format `dataset;parameter;value;unit;source;locator;status;temperature_C;symbol_in_source;note` (`parameter` = name in the model). Values are compared as numbers and units as products of factors (`mg/L` = `g m-3`); nothing is converted.

## What has been checked
| Part | Checked how |
|---|---|
| Reading and writing `.aqu` | unchanged files are written back byte for byte (tests with the example models; during development also with larger biofilm models that are not part of this repository) |
| Listing | compared line by line with AQUASIM 2.1g printouts of biofilm models during development; numbers entered are written as AQUASIM prints them (`3.0` → `3`) and link connection 1 of a biofilm reactor is "Biofilm Base" (found in a check with AQUASIM, 2026-12-15) |
| New models | the example `biofilm_simple.aqu` was built with the editor; **reading it in AQUASIM still has to be confirmed** |

Development: sources in `src/viewer` (`core.js` has no browser dependencies and is tested in Node), assembled with `python scripts/build_html.py`.
