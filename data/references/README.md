<!-- AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-assisted documentation | Generated: 2026-12-16T12:00:00Z | Human review: pending -->

# Built-in reference values

The model viewer builds in the tables in this folder (`python scripts/build_html.py`). Rules:

- Only **published** values, with full citation and location (table, page).
- Every row is checked against the publication by the maintainer before it is added (`status = approved`); the build refuses other rows.
- Values exactly as printed: no conversion, no derived values added. Remarks such as "unit printed as …" describe the print, not a correction.
- Columns (long format): `dataset;parameter;value;unit;source;locator;status;temperature_C;symbol_in_source;note`. `parameter` is the name to match in the model (AQUASIM style, e.g. `mue_H`), `symbol_in_source` the symbol as printed.

Further tables can be loaded in the viewer as CSV at any time without changing this folder.

| File | Source | Rows |
|---|---|---|
| lackner2008.csv | Lackner, S., Terada, A., Smets, B. F. (2008): Heterotrophic activity compromises autotrophic nitrogen removal in membrane-aerated biofilms: Results of a modeling study. *Water Research* 42(4–5), 1102–1112. Supplementary information, Table III (34 parameters) and text pp. 1103–1104 (k_tot); L_f_max page to be added. | 36 |
