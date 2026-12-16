# AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-16T12:00:00Z | Human review: pending
"""Assemble the single-file HTML tools from their sources.

    python scripts/build_html.py          # writes tools/model_viewer.html and tools/study_builder.html
    python scripts/build_html.py --check  # fails if the files in tools/ are not up to date

Sources: src/viewer/{shell.html,core.js,ui.js}, src/builder/{shell.html,study_core.js,designs.js,ui.js}
(the builder uses the viewer's core) and the published reference values in
data/references/*.csv (long format; every row must have status "approved"),
for the builder the measured run times in data/run_times/*.json.
"""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
COLUMNS = ["dataset", "parameter", "value", "unit", "source", "locator", "status",
           "temperature_C", "symbol_in_source", "note"]


def references() -> dict:
    rows, sources = [], []
    for path in sorted((ROOT / "data" / "references").glob("*.csv")):
        with path.open(encoding="utf-8", newline="") as fh:
            reader = csv.DictReader(fh, delimiter=";")
            if reader.fieldnames[:len(COLUMNS)] != COLUMNS:
                raise SystemExit(f"{path.name}: columns must start with {';'.join(COLUMNS)}")
            data = list(reader)
        bad = [r["parameter"] for r in data if r["status"] != "approved"]
        if bad:
            raise SystemExit(f"{path.name}: only approved values are built in; not approved: {bad}")
        rows += [[r[c] for c in COLUMNS] for r in data]
        sources.append({"file": f"data/references/{path.name}", "commit": "",
                        "datasets": sorted({r["dataset"] for r in data})})
    return {"repository": "data/references in AQUASIM Tools", "generated": "", "columns": COLUMNS,
            "rows": rows, "sources": sources}


def viewer() -> str:
    src = ROOT / "src" / "viewer"
    html = (src / "shell.html").read_text(encoding="utf-8")
    html = html.replace("/*CORE*/", (src / "core.js").read_text(encoding="utf-8"))
    html = html.replace("/*UI*/", (src / "ui.js").read_text(encoding="utf-8"))
    block = json.dumps(references(), ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    empty = '<script type="application/json" id="ref-builtin">{"rows":[],"sources":[],"columns":[]}</script>'
    if empty not in html:
        raise SystemExit("viewer shell: empty ref-builtin block not found")
    return html.replace(empty, f'<script type="application/json" id="ref-builtin">{block}</script>')


def run_time_profiles() -> list:
    """Built-in run-time profiles for the study builder (data/run_times/*.json)."""
    out = []
    for path in sorted((ROOT / "data" / "run_times").glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        for p in data["profiles"]:
            out.append({"label": p["label"], "model": p["model"], "a": p["a"], "b": p.get("b", 0),
                        "computer": data.get("processor", ""), "parallel": data.get("parallel_runs"),
                        "range": [m["grid_points"] for m in p.get("measurements", []) if m.get("grid_points")],
                        "builtin": True})
    return out


def builder() -> str:
    html = (ROOT / "src" / "builder" / "shell.html").read_text(encoding="utf-8")
    profiles = json.dumps(run_time_profiles(), ensure_ascii=False).replace("</", "<\\/")
    html = html.replace('<script type="application/json" id="profiles-builtin">[]</script>',
                        f'<script type="application/json" id="profiles-builtin">{profiles}</script>')
    html = html.replace("/*CORE*/", (ROOT / "src" / "viewer" / "core.js").read_text(encoding="utf-8"))
    html = html.replace("/*STUDY*/", (ROOT / "src" / "builder" / "study_core.js").read_text(encoding="utf-8"))
    html = html.replace("/*DESIGNS*/", (ROOT / "src" / "builder" / "designs.js").read_text(encoding="utf-8"))
    return html.replace("/*UI*/", (ROOT / "src" / "builder" / "ui.js").read_text(encoding="utf-8"))


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--check", action="store_true")
    a = p.parse_args(argv)
    out = {"tools/model_viewer.html": viewer(), "tools/study_builder.html": builder()}
    stale = []
    for rel, text in out.items():
        path = ROOT / rel
        if a.check:
            if not path.is_file() or path.read_text(encoding="utf-8") != text:
                stale.append(rel)
        else:
            path.parent.mkdir(exist_ok=True)
            path.write_text(text, encoding="utf-8", newline="\n")
            print(f"wrote {rel} ({len(text)} characters)")
    if stale:
        print("Not up to date (run python scripts/build_html.py):", ", ".join(stale))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
