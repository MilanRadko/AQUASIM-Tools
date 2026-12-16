# AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-16T23:00:00Z | Human review: pending
"""Evaluate a finished study: effects of the varied constants on every recorded value.

    python -m aquasim_interface.evaluate <result folder of the study> [--out <folder>]

Reads study_info.json / study.toml, design.csv and results.csv of the study and
writes into <result folder>/evaluation:

* effects.csv  – per response (variable, place, time) and grid setting: fitted
                 coefficients in coded units, ranked; R²
* morris.csv   – for Morris designs: μ, μ* and σ of the elementary effects
* grid.csv     – if several grid settings were run: deviation of each response
                 from the finest grid, for the same constants
* report.html  – the same as tables and bar charts, one response at a time

Method
------
Each constant is coded to −1 … +1 between the lowest and highest value used in the
study (on the log scale for constants marked "log" in the design). Polynomial models
are fitted by least squares:

* Plackett–Burman, fractional factorial of resolution III or IV: main effects
* two-level full factorial, resolution ≥ V: main effects and two-factor interactions
* Box–Behnken, central composite, Latin hypercube, full factorial with ≥ 3 levels:
  quadratic (main effects, two-factor interactions, squares)

If there are not more runs than model terms, the model is reduced (quadratic →
interactions → main effects). The coefficient b_i of a main effect is the change of
the response from the centre to the high value of factor i; 2·b_i is the change from
low to high. Simulations are deterministic: there is no experimental error, so no
p-values are given; R² shows how much of the variation the model explains (the rest
is curvature or interaction the model does not contain).

One at a time: change of the response from the model values to each low and high value.
Morris: elementary effects EE = Δy / Δu along each trajectory (u = coded position
0 … 1); μ* = mean |EE| ranks the influence, σ = standard deviation of EE indicates
non-linearity or interactions (Morris 1991; Campolongo et al. 2007).
"""
from __future__ import annotations

import argparse
import csv
import html
import json
import math
from pathlib import Path
import statistics
import sys
import tomllib


# ------------------------------------------------------------------ reading

def _num(text: str):
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


def load(result_dir: Path) -> dict:
    result_dir = Path(result_dir)
    info = json.loads((result_dir / "study_info.json").read_text(encoding="utf-8")) if (result_dir / "study_info.json").is_file() else {}
    toml = tomllib.loads((result_dir / "study.toml").read_text(encoding="utf-8")) if (result_dir / "study.toml").is_file() else {}
    design = info.get("design") or toml.get("design") or {"type": "full"}
    factors = [(f["kind"], f["name"]) for f in toml.get("factor", [])]
    keys = [n if k == "constant" else f"grid_points[{n}]" for k, n in factors]
    constants = [n for k, n in factors if k == "constant"]
    grids = [f"grid_points[{n}]" for k, n in factors if k == "grid_points"]
    if not (result_dir / "results.csv").is_file():
        raise FileNotFoundError(f"No results.csv in {result_dir} – run the study first.")
    with (result_dir / "results.csv").open(encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh, delimiter=";"))
    if not keys:  # study.toml missing: take the factor columns of results.csv
        fixed = {"run", "status", "seconds", "variable", "calculation", "compartment", "zone", "time", "position", "coordinate_mode", "value"}
        keys = [c for c in rows[0] if c not in fixed] if rows else []
        constants = [k for k in keys if not k.startswith("grid_points[")]
        grids = [k for k in keys if k.startswith("grid_points[")]
    meta = {}
    if (result_dir / "design.csv").is_file():
        with (result_dir / "design.csv").open(encoding="utf-8") as fh:
            for r in csv.DictReader(fh, delimiter=";"):
                meta[r["run"]] = r
    log = set()
    for part in str(design.get("ranges", "")).split(";"):
        bits = part.split()
        if len(bits) >= 2 and bits[1] == "log":
            log.add(bits[0])
    runs: dict[str, dict] = {}
    responses: dict[tuple, dict] = {}
    for r in rows:
        if r.get("status") not in ("done", "partial") or not r.get("variable"):
            continue
        run = runs.setdefault(r["run"], {"values": {k: _num(r[k]) for k in keys}, "meta": meta.get(r["run"], {})})
        key = (r["variable"], r["compartment"], r["zone"], r["calculation"], r["time"], r["position"], r["coordinate_mode"])
        v = _num(r["value"])
        if v is not None and math.isfinite(v):
            responses.setdefault(key, {})[r["run"]] = v
    return {"dir": result_dir, "design": design, "constants": constants, "grids": grids, "log": log,
            "runs": runs, "responses": responses, "study": info.get("study") or toml.get("study", {}).get("name", result_dir.name)}


def response_label(key: tuple) -> str:
    var, comp, zone, calc, t, pos, mode = key
    place = "bulk" if str(zone) == "0" else f"z = {pos}{'' if mode in ('r', 'rel', 'relative') else ' m'}"
    return f"{var} · {comp} {place} · t = {t}"


# ------------------------------------------------------------- linear algebra

def lstsq(X: list[list[float]], y: list[float]) -> list[float]:
    """Least squares by Householder QR (small, dense problems)."""
    n, p = len(X), len(X[0])
    A = [row[:] for row in X]
    b = y[:]
    for j in range(p):
        norm = math.sqrt(sum(A[i][j] ** 2 for i in range(j, n)))
        if norm < 1e-14:
            raise ValueError("Model terms are not independent in this design (aliased).")
        alpha = -norm if A[j][j] >= 0 else norm
        v = [0.0] * n
        v[j] = A[j][j] - alpha
        for i in range(j + 1, n):
            v[i] = A[i][j]
        vv = sum(x * x for x in v[j:])
        if vv == 0:
            continue
        for c in range(j, p):
            s = sum(v[i] * A[i][c] for i in range(j, n)) * 2 / vv
            for i in range(j, n):
                A[i][c] -= s * v[i]
        s = sum(v[i] * b[i] for i in range(j, n)) * 2 / vv
        for i in range(j, n):
            b[i] -= s * v[i]
    coef = [0.0] * p
    for j in range(p - 1, -1, -1):
        if abs(A[j][j]) < 1e-12:
            raise ValueError("Model terms are not independent in this design (aliased).")
        coef[j] = (b[j] - sum(A[j][c] * coef[c] for c in range(j + 1, p))) / A[j][j]
    return coef


# ------------------------------------------------------------------ coding

def coder(values: list[float], is_log: bool):
    lo, hi = min(values), max(values)
    if is_log and lo > 0:
        a, b = math.log(lo), math.log(hi)
        return (lambda v: 0.0 if b == a else 2 * (math.log(v) - a) / (b - a) - 1), (lo, hi)
    return (lambda v: 0.0 if hi == lo else 2 * (v - lo) / (hi - lo) - 1), (lo, hi)


def model_terms(kind: str, k: int, n: int, levels: list[int], resolution) -> tuple[list, str]:
    main = [(i,) for i in range(k)]
    inter = [(i, j) for i in range(k) for j in range(i + 1, k)]
    square = [(i, i) for i in range(k) if levels[i] >= 3]
    if kind in ("pb",) or (kind == "fractional" and str(resolution) in ("3", "4")):
        wanted = "main"
    elif kind in ("bbd", "ccd", "lhs") or (kind in ("full", "explicit") and any(lv >= 3 for lv in levels)):
        wanted = "quadratic"
    else:
        wanted = "interactions"
    order = ["quadratic", "interactions", "main"]
    for m in order[order.index(wanted):]:
        terms = main + (inter if m != "main" else []) + (square if m == "quadratic" else [])
        if n > len(terms) + 1 or m == "main":
            return terms, m
    return main, "main"


def term_name(t: tuple, names: list[str]) -> str:
    if len(t) == 1:
        return names[t[0]]
    if t[0] == t[1]:
        return f"{names[t[0]]}²"
    return f"{names[t[0]]} × {names[t[1]]}"


def fit_polynomial(points: list[tuple[list[float], float]], names: list[str], kind: str, log: set, resolution=None) -> dict:
    k = len(names)
    raw = [[p[0][i] for p in points] for i in range(k)]
    codes, ranges = zip(*[coder(raw[i], names[i] in log) for i in range(k)]) if k else ((), ())
    levels = [len(set(r)) for r in raw]
    active = [i for i in range(k) if levels[i] > 1]
    terms, model = model_terms(kind, len(active), len(points), [levels[i] for i in active], resolution)
    terms = [tuple(active[i] for i in t) for t in terms]
    X, y = [], []
    for vals, out in points:
        c = [codes[i](vals[i]) for i in range(k)]
        X.append([1.0] + [math.prod(c[i] for i in t) for t in terms])
        y.append(out)
    coef = lstsq(X, y)
    tiny = 1e-10 * max(abs(v) for v in y) if y else 0
    coef = [0.0 if abs(c) < tiny else c for c in coef]  # round-off of exact zeros
    fitted = [sum(a * b for a, b in zip(row, coef)) for row in X]
    mean = statistics.fmean(y)
    sst = sum((v - mean) ** 2 for v in y)
    sse = sum((v - f) ** 2 for v, f in zip(y, fitted))
    n, p = len(y), len(terms)
    r2 = 1 - sse / sst if sst > 0 else 1.0
    adj = 1 - (1 - r2) * (n - 1) / (n - p - 1) if n - p - 1 > 0 and sst > 0 else None
    rows = [{"term": term_name(t, names), "kind": "main" if len(t) == 1 else ("square" if t[0] == t[1] else "interaction"),
             "coefficient": c, "low_to_high": 2 * c if len(t) == 1 else None} for t, c in zip(terms, coef[1:])]
    rows.sort(key=lambda r: -abs(r["coefficient"]))
    for rank, r in enumerate(rows, start=1):
        r["rank"] = rank
    return {"model": model, "intercept": coef[0], "terms": rows, "r2": r2, "r2_adj": adj, "n": n, "mean": mean,
            "range_y": (min(y), max(y)), "ranges": dict(zip(names, ranges)), "saturated": n == p + 1}


def oat(points, names, base_run) -> dict:
    """One at a time: change from the model values (first run) to low and high of each factor."""
    base_vals, base_y = base_run
    rows = []
    for i, name in enumerate(names):
        changes = {}
        for vals, out in points:
            diff = [j for j in range(len(names)) if vals[j] != base_vals[j]]
            if diff == [i]:
                changes["low" if vals[i] < base_vals[i] else "high"] = (vals[i], out - base_y)
        if changes:
            span = abs(changes.get("high", (0, 0))[1] - changes.get("low", (0, 0))[1])
            rows.append({"term": name, "kind": "main", "coefficient": span / 2,
                         "low_to_high": changes.get("high", (0, 0))[1] - changes.get("low", (0, 0))[1],
                         "to_low": changes.get("low", (None, None))[1], "to_high": changes.get("high", (None, None))[1]})
    rows.sort(key=lambda r: -abs(r["low_to_high"]))
    for rank, r in enumerate(rows, start=1):
        r["rank"] = rank
    return {"model": "one at a time", "intercept": base_y, "terms": rows, "r2": None, "r2_adj": None,
            "n": len(points), "mean": base_y, "saturated": False}


def morris(runs_in_group: dict, y: dict, names: list[str], log: set) -> list[dict]:
    """Elementary effects from trajectories (design.csv: trajectory, step)."""
    all_vals = [[r["values"][n] for n in names] for r in runs_in_group.values()]
    to_unit = []
    for i, n in enumerate(names):
        col = [v[i] for v in all_vals]
        lo, hi = min(col), max(col)
        if n in log and lo > 0:
            to_unit.append(lambda v, lo=lo, hi=hi: 0.0 if hi == lo else math.log(v / lo) / math.log(hi / lo))
        else:
            to_unit.append(lambda v, lo=lo, hi=hi: 0.0 if hi == lo else (v - lo) / (hi - lo))
    traj: dict[str, list] = {}
    for rid, r in runs_in_group.items():
        m = r["meta"]
        if m.get("trajectory") not in (None, "") and rid in y:
            traj.setdefault(m["trajectory"], []).append((int(float(m.get("step", 0))), r, y[rid]))
    ee = {n: [] for n in names}
    for steps in traj.values():
        steps.sort(key=lambda s: s[0])
        for (s0, r0, y0), (s1, r1, y1) in zip(steps, steps[1:]):
            if s1 != s0 + 1:
                continue  # a missing run breaks the trajectory here
            d = [to_unit[i](r1["values"][n]) - to_unit[i](r0["values"][n]) for i, n in enumerate(names)]
            moved = [i for i, x in enumerate(d) if abs(x) > 1e-9]
            if len(moved) == 1:
                ee[names[moved[0]]].append((y1 - y0) / d[moved[0]])
    out = []
    for n in names:
        e = ee[n]
        out.append({"factor": n, "effects": len(e), "mu": statistics.fmean(e) if e else None,
                    "mu_star": statistics.fmean(abs(x) for x in e) if e else None,
                    "sigma": statistics.stdev(e) if len(e) > 1 else None})
    out.sort(key=lambda r: -(r["mu_star"] or 0))
    for rank, r in enumerate(out, start=1):
        r["rank"] = rank
    return out


# ---------------------------------------------------------------- evaluation

def evaluate(result_dir: Path) -> dict:
    d = load(result_dir)
    kind = str(d["design"].get("type", "full"))
    names, grids, runs = d["constants"], d["grids"], d["runs"]
    groups: dict[tuple, dict] = {}
    for rid, r in runs.items():
        groups.setdefault(tuple(r["values"][g] for g in grids), {})[rid] = r
    results, grid_rows = [], []
    for key, ys in sorted(d["responses"].items()):
        label = response_label(key)
        for gkey, members in sorted(groups.items(), key=lambda x: [v or 0 for v in x[0]]):
            gl = ", ".join(f"{g[12:-1]}: {int(v)}" for g, v in zip(grids, gkey)) or "–"
            pts = [([r["values"][n] for n in names], ys[rid]) for rid, r in members.items() if rid in ys]
            entry = {"response": label, "key": key, "grid": gl, "runs": len(pts), "missing": len(members) - len(pts)}
            try:
                if not names:
                    raise ValueError("No constants varied.")
                if kind == "morris":
                    entry["morris"] = morris(members, ys, names, d["log"])
                elif kind == "oat":
                    first = min(members)
                    if first not in ys:
                        raise ValueError("The run with the model values has no result.")
                    entry["fit"] = oat(pts, names, ([members[first]["values"][n] for n in names], ys[first]))
                else:
                    if len(pts) < 2:
                        raise ValueError("Too few runs with results.")
                    entry["fit"] = fit_polynomial(pts, names, kind, d["log"], d["design"].get("resolution"))
            except ValueError as err:
                entry["error"] = str(err)
            results.append(entry)
        if len(groups) > 1:  # grid convergence: deviation from the finest grid for the same constants
            finest = max(groups, key=lambda g: sum(v or 0 for v in g))
            ref = {tuple(r["values"][n] for n in names): ys.get(rid) for rid, r in groups[finest].items()}
            for gkey, members in groups.items():
                if gkey == finest:
                    continue
                devs = []
                for rid, r in members.items():
                    yr = ref.get(tuple(r["values"][n] for n in names))
                    if rid in ys and yr not in (None, 0):
                        devs.append(abs(ys[rid] - yr) / abs(yr))
                if devs:
                    grid_rows.append({"response": label, "grid": ", ".join(f"{g[12:-1]}: {int(v)}" for g, v in zip(grids, gkey)),
                                      "finest": ", ".join(f"{g[12:-1]}: {int(v)}" for g, v in zip(grids, finest)),
                                      "pairs": len(devs), "median_rel_dev": statistics.median(devs), "max_rel_dev": max(devs)})
    return {"study": d["study"], "design": d["design"], "kind": kind, "constants": names, "grids": grids,
            "log": sorted(d["log"]), "results": results, "grid": grid_rows, "runs": len(runs)}


# ------------------------------------------------------------------- output

def _g(x, digits=4):
    return "" if x is None else f"{x:.{digits}g}"


def write_csv(ev: dict, out: Path) -> list[Path]:
    out.mkdir(parents=True, exist_ok=True)
    files = []
    if ev["kind"] == "morris":
        p = out / "morris.csv"
        with p.open("w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh, delimiter=";")
            w.writerow(["response", "grid", "factor", "rank", "mu_star", "mu", "sigma", "elementary_effects"])
            for e in ev["results"]:
                for r in e.get("morris", []):
                    w.writerow([e["response"], e["grid"], r["factor"], r["rank"], _g(r["mu_star"], 6), _g(r["mu"], 6), _g(r["sigma"], 6), r["effects"]])
        files.append(p)
    else:
        p = out / "effects.csv"
        with p.open("w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh, delimiter=";")
            w.writerow(["response", "grid", "model", "runs", "r2", "r2_adjusted", "mean", "term", "kind", "rank", "coefficient", "low_to_high"])
            for e in ev["results"]:
                f = e.get("fit")
                if not f:
                    w.writerow([e["response"], e["grid"], "error: " + e.get("error", ""), e["runs"]] + [""] * 8)
                    continue
                for t in f["terms"]:
                    w.writerow([e["response"], e["grid"], f["model"], f["n"], _g(f["r2"], 4), _g(f["r2_adj"], 4), _g(f["mean"], 6),
                                t["term"], t["kind"], t["rank"], _g(t["coefficient"], 6), _g(t.get("low_to_high"), 6)])
        files.append(p)
    if ev["grid"]:
        p = out / "grid.csv"
        with p.open("w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh, delimiter=";")
            w.writerow(["response", "grid", "compared_with", "pairs", "median_relative_deviation", "max_relative_deviation"])
            for g in ev["grid"]:
                w.writerow([g["response"], g["grid"], g["finest"], g["pairs"], _g(g["median_rel_dev"], 4), _g(g["max_rel_dev"], 4)])
        files.append(p)
    return files


def _bars(items: list[tuple[str, float]], unit: str = "") -> str:
    """Horizontal bar chart (SVG) of signed values."""
    if not items:
        return ""
    w, lw, rowh = 640, 190, 22
    vmax = max(abs(v) for _, v in items) or 1
    mid = lw + (w - lw - 20) / 2
    scale = (w - lw - 30) / 2 / vmax
    h = rowh * len(items) + 10
    parts = [f'<svg viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img">',
             f'<line x1="{mid}" y1="0" x2="{mid}" y2="{h}" stroke="#999" stroke-width="1"/>']
    for i, (name, v) in enumerate(items):
        y = 5 + i * rowh
        x0, x1 = (mid, mid + v * scale) if v >= 0 else (mid + v * scale, mid)
        col = "#2f6f9f" if v >= 0 else "#c0623a"
        parts.append(f'<text x="{lw - 8}" y="{y + 14}" text-anchor="end" font-size="12">{html.escape(name)}</text>')
        parts.append(f'<rect x="{x0:.1f}" y="{y + 3}" width="{max(x1 - x0, 0.5):.1f}" height="{rowh - 8}" fill="{col}"/>')
        tx = x1 + 4 if v >= 0 else x0 - 4
        parts.append(f'<text x="{tx:.1f}" y="{y + 14}" font-size="11" text-anchor="{"start" if v >= 0 else "end"}" fill="#333">{_g(v, 3)}</text>')
    parts.append("</svg>")
    return "".join(parts)


def _scatter(rows: list[dict]) -> str:
    """Morris μ* (x) against σ (y)."""
    pts = [(r["factor"], r["mu_star"], r["sigma"] or 0) for r in rows if r["mu_star"] is not None]
    if not pts:
        return ""
    w, h, m = 520, 340, 50
    xmax = max(p[1] for p in pts) or 1
    ymax = max(p[2] for p in pts) or 1
    sx = lambda x: m + x / xmax * (w - 2 * m)
    sy = lambda y: h - m + 10 - y / ymax * (h - 2 * m)
    parts = [f'<svg viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img">',
             f'<line x1="{m}" y1="{h - m + 10}" x2="{w - m + 10}" y2="{h - m + 10}" stroke="#666"/>',
             f'<line x1="{m}" y1="{h - m + 10}" x2="{m}" y2="{m - 20}" stroke="#666"/>',
             f'<text x="{w / 2}" y="{h - 8}" text-anchor="middle" font-size="12">μ* (mean |elementary effect|)</text>',
             f'<text x="14" y="{h / 2}" font-size="12" transform="rotate(-90 14 {h / 2})" text-anchor="middle">σ</text>',
             f'<line x1="{sx(0)}" y1="{sy(0)}" x2="{sx(min(xmax, ymax))}" y2="{sy(min(xmax, ymax))}" stroke="#bbb" stroke-dasharray="4 3"/>']
    for name, x, y in pts:
        parts.append(f'<circle cx="{sx(x):.1f}" cy="{sy(y):.1f}" r="4" fill="#2f6f9f"/>')
        parts.append(f'<text x="{sx(x) + 6:.1f}" y="{sy(y) - 5:.1f}" font-size="11">{html.escape(name)}</text>')
    parts.append("</svg>")
    return "".join(parts)


def write_report(ev: dict, out: Path) -> Path:
    esc = html.escape
    blocks, options = [], []
    for idx, e in enumerate(ev["results"]):
        title = f'{e["response"]}' + (f' · grid {e["grid"]}' if e["grid"] != "–" else "")
        options.append(f'<option value="r{idx}">{esc(title)}</option>')
        body = [f'<h2>{esc(title)}</h2>', f'<p class="muted">{e["runs"]} runs with a value' + (f', {e["missing"]} without (NA)' if e["missing"] else "") + ".</p>"]
        if "error" in e:
            body.append(f'<p class="err">{esc(e["error"])}</p>')
        elif "morris" in e:
            rows = e["morris"]
            body.append(_scatter(rows))
            body.append("<p class=\"muted\">Right: strong influence. Above the dashed line (σ &gt; μ*): the effect depends strongly on the other factors or is non-linear.</p>")
            body.append("<table><tr><th>Rank</th><th>Factor</th><th>μ*</th><th>μ</th><th>σ</th><th>Effects</th></tr>" + "".join(
                f'<tr><td>{r["rank"]}</td><td>{esc(r["factor"])}</td><td>{_g(r["mu_star"])}</td><td>{_g(r["mu"])}</td><td>{_g(r["sigma"])}</td><td>{r["effects"]}</td></tr>' for r in rows) + "</table>")
        else:
            f = e["fit"]
            head = f'Model: {esc(f["model"])}'
            if f["r2"] is not None:
                head += f' · R² = {f["r2"]:.3f}' + (f' (adjusted {f["r2_adj"]:.3f})' if f["r2_adj"] is not None else "") + (" · saturated (as many terms as runs − 1)" if f["saturated"] else "")
            head += f' · mean {_g(f["mean"])}' if f["model"] != "one at a time" else f' · value with the model values {_g(f["intercept"])}'
            body.append(f"<p>{head}</p>")
            if f["model"] == "one at a time":
                body.append(_bars([(t["term"], t["low_to_high"]) for t in f["terms"]]))
                body.append("<p class=\"muted\">Bars: change of the value from the low to the high setting of each factor, all others at the model values.</p>")
                body.append("<table><tr><th>Rank</th><th>Factor</th><th>Low → high</th><th>Model → low</th><th>Model → high</th></tr>" + "".join(
                    f'<tr><td>{t["rank"]}</td><td>{esc(t["term"])}</td><td>{_g(t["low_to_high"])}</td><td>{_g(t.get("to_low"))}</td><td>{_g(t.get("to_high"))}</td></tr>' for t in f["terms"]) + "</table>")
            else:
                body.append(_bars([(t["term"], 2 * t["coefficient"] if t["kind"] == "main" else t["coefficient"]) for t in f["terms"][:20]]))
                body.append("<p class=\"muted\">Bars: main effects as change from low to high (2·b); interactions and squares as coefficient b (coded units −1 … +1).</p>")
                body.append("<table><tr><th>Rank</th><th>Term</th><th>Coefficient b</th><th>Low → high (2·b)</th></tr>" + "".join(
                    f'<tr><td>{t["rank"]}</td><td>{esc(t["term"])}</td><td>{_g(t["coefficient"])}</td><td>{_g(t.get("low_to_high"))}</td></tr>' for t in f["terms"]) + "</table>")
        blocks.append(f'<section id="r{idx}" hidden>{"".join(body)}</section>')
    grid_html = ""
    if ev["grid"]:
        grid_html = "<h2>Grid convergence</h2><p class=\"muted\">Relative deviation of each value from the finest grid, same constants.</p><table><tr><th>Response</th><th>Grid</th><th>Compared with</th><th>Pairs</th><th>Median</th><th>Max</th></tr>" + "".join(
            f'<tr><td>{esc(g["response"])}</td><td>{esc(g["grid"])}</td><td>{esc(g["finest"])}</td><td>{g["pairs"]}</td><td>{g["median_rel_dev"]:.2%}</td><td>{g["max_rel_dev"]:.2%}</td></tr>' for g in ev["grid"]) + "</table>"
    design = ", ".join(f"{k} {v}" for k, v in ev["design"].items())
    over = []
    for idx, e in enumerate(ev["results"]):
        if "fit" in e:
            f = e["fit"]
            top = ", ".join(t["term"] for t in f["terms"][:3] if t["coefficient"] != 0)
            r2 = "" if f["r2"] is None else f'{f["r2"]:.3f}'
        elif "morris" in e:
            top, r2 = ", ".join(r["factor"] for r in e["morris"][:3] if r["mu_star"]), ""
        else:
            top, r2 = esc(e.get("error", "")), ""
        over.append(f'<tr><td><a href="#" onclick="s.value=\'r{idx}\';show();return false;">{esc(e["response"])}</a></td><td>{esc(e["grid"])}</td><td>{r2}</td><td>{esc(top)}</td></tr>')
    overview = ("<details><summary>Overview of all responses</summary><table><tr><th>Response</th><th>Grid</th><th>R²</th><th>Largest effects</th></tr>"
                + "".join(over) + "</table></details>")
    page = f"""<!DOCTYPE html>
<!-- Written by aquasim_interface.evaluate (AQUASIM Tools) -->
<html lang="en"><head><meta charset="utf-8"><title>Evaluation {esc(ev["study"])}</title>
<style>body{{font:14px/1.45 system-ui,Segoe UI,sans-serif;margin:24px;color:#1f2d3d;max-width:1100px}}
table{{border-collapse:collapse;margin:8px 0 16px}}td,th{{border:1px solid #d5dbe1;padding:3px 8px;text-align:left}}th{{background:#eef1f4}}
.muted{{color:#5b6b7b}}.err{{color:#8b1d1d}}select{{font:inherit;padding:3px;max-width:100%}}</style></head><body>
<h1>Evaluation of study {esc(ev["study"])}</h1>
<p>Design: {esc(design)} · {ev["runs"]} runs with results · constants: {esc(", ".join(ev["constants"]))}{" (log scale: " + esc(", ".join(ev["log"])) + ")" if ev["log"] else ""}.</p>
<p class="muted">Constants are coded −1 (lowest value used) … +1 (highest). Simulations are deterministic, so there are no p-values; R² tells how much of the variation the model explains.</p>
{overview}
<label>Response <select id="pick">{"".join(options)}</select></label>
{"".join(blocks)}
{grid_html}
<script>
var s=document.getElementById("pick");function show(){{document.querySelectorAll("section").forEach(function(x){{x.hidden=x.id!==s.value;}});}}
s.addEventListener("change",show);show();
</script></body></html>"""
    p = out / "report.html"
    p.write_text(page, encoding="utf-8")
    return p


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="python -m aquasim_interface.evaluate", description=__doc__.split("\n\n")[0])
    ap.add_argument("result_dir", help="result folder of a study (contains results.csv)")
    ap.add_argument("--out", help="output folder (default: <result_dir>/evaluation)")
    a = ap.parse_args(argv)
    ev = evaluate(Path(a.result_dir))
    out = Path(a.out) if a.out else Path(a.result_dir) / "evaluation"
    files = write_csv(ev, out) + [write_report(ev, out)]
    errors = sum(1 for e in ev["results"] if "error" in e)
    print(f"{ev['study']}: {len(ev['results'])} responses evaluated ({ev['kind']})" + (f", {errors} not evaluable" if errors else "") + ".")
    for f in files:
        print("  ", f)
    return 0


if __name__ == "__main__":
    sys.exit(main())
