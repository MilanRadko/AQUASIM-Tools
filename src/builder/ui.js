// AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-16T12:00:00Z | Human review: pending
// AQUASIM study builder – user interface. Text from the model file is inserted
// with textContent, never as HTML.
(function () {
  "use strict";
  var C = AquCore, S = StudyCore, D = Designs;
  var STORE = "aquasim-study-builder-v1";
  var state = { model: null, desc: null, fileName: "", factors: {}, outputs: [], profiles: [], profile: null, endTimeText: "",
                design: { type: "full", p: 0, runs: "", seed: "1", trajectories: "10" } };

  function $(sel) { return document.querySelector(sel); }
  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "cls") e.className = attrs[k];
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  // Paths copied with Explorer's "Copy as path" come in quotes; they are removed.
  // Windows paths cannot contain double quotes, so every " is removed; single quotes only at the ends.
  function cleanPath(s) {
    return String(s || "").replace(/"/g, "").trim().replace(/^'+|'+$/g, "").trim();
  }
  function showError(msg) { var m = $("#message"); m.textContent = msg; m.hidden = !msg; }

  // ------------------------------------------------------------ settings memory
  function load() { try { return JSON.parse(localStorage.getItem(STORE) || "{}"); } catch (e) { return {}; } }
  function save(patch) {
    var s = load(); Object.keys(patch).forEach(function (k) { s[k] = patch[k]; });
    try { localStorage.setItem(STORE, JSON.stringify(s)); } catch (e) { /* storage unavailable: settings not kept */ }
  }

  // ------------------------------------------------------------------ model
  function openModel(text, name) {
    var m = C.readModel(text);
    state.model = m; state.fileName = name;
    state.desc = C.describe(m, C.buildGraph(m));
    state.factors = {}; state.outputs = []; state.endTimeText = "";
    var film = m.compartments.filter(function (c) { return c.kind === "biofilm"; })[0];
    var calc = activeCalc();
    if (film && calc) state.outputs.push(defaultOutput(film, calc));
    var s = load();
    $("#f-name").value = name.replace(/\.aqu$/i, "").replace(/[^A-Za-z0-9_\-]/g, "_") + "_study";
    if (!$("#f-model").value || $("#f-model").dataset.file !== name) {
      $("#f-model").value = s.modelDir ? S.joinWin(cleanPath(s.modelDir), name) : "";
      $("#f-model").dataset.file = name;
    }
    $("#start").hidden = true; $("#app").hidden = false;
    $("#filename").textContent = name;
    renderAll();
  }
  function activeCalc() {
    var cs = state.model.calculations.filter(function (c) { return c.simActive === "TRUE"; });
    return cs[0] || state.model.calculations[0] || null;
  }
  function timeSpan() {
    return activeCalcs().reduce(function (s, c) { return s + endTime(c) - Number(c.initialTime); }, 0);
  }
  function modelEnd(c) {
    return Number(c.initialTime) + c.steps.reduce(function (t, st) { return t + Number(st.size) * Number(st.number); }, 0);
  }
  function activeCalcs() { return state.model.calculations.filter(function (c) { return c.simActive === "TRUE"; }); }
  // End time set in the study (section 2), or null; {error} if not usable.
  function studyEnd() {
    var t = String(state.endTimeText || "").trim();
    if (!t) return null;
    var r = S.values({ mode: "list", text: t });
    var act = activeCalcs();
    if (r.error || r.values.length !== 1) return { error: "End time: one number with a decimal point." };
    if (act.length !== 1) return { error: "End time: the model needs exactly one active calculation (found " + act.length + ")." };
    if (!(r.values[0] > Number(act[0].initialTime))) return { error: "End time must be after the initial time " + act[0].initialTime + "." };
    return { value: r.values[0], calc: act[0] };
  }
  function endTime(c) {
    var e = studyEnd();
    return e && !e.error && e.calc === c ? e.value : modelEnd(c);
  }
  function defaultOutput(comp, calc) {
    var states = comp.variables.slice(0, 4);
    return { variables: states, calculation: Number(calc.number), compartment: comp.name, zone: comp.kind === "biofilm" ? 1 : 0,
             timesText: String(endTime(calc)), timesAuto: true, positionsText: comp.kind === "biofilm" ? "0 0.25 0.5 0.75 1" : "0", coordinateMode: "r" };
  }

  // ---------------------------------------------------------------- render
  function renderAll() { renderModel(); renderFactors(); renderOutputs(); renderRun(); renderGenerate(); }

  function renderModel() {
    var p = clear($("#sec-model")), m = state.model;
    p.appendChild(el("h2", { text: "1  Model" }));
    var films = m.compartments.filter(function (c) { return c.kind === "biofilm"; });
    var calcs = m.calculations.map(function (c) {
      return c.name + " (no. " + c.number + ", " + (c.simActive === "TRUE" ? "active" : "inactive") + ", t = " + c.initialTime + " … " + endTime(c) + ")";
    });
    p.appendChild(el("p", null, [
      el("b", { text: state.fileName }), " – " + m.variables.filter(function (v) { return v.kind === "constant"; }).length + " constants, " +
      m.variables.filter(function (v) { return v.kind === "state"; }).length + " state variables, " + m.processes.length + " processes, " +
      m.compartments.length + " compartments" + (films.length ? " (biofilm: " + films.map(function (c) { return c.name + ", " + c.gridPoints + " grid points"; }).join("; ") + ")" : "") + "."]));
    p.appendChild(el("p", { cls: "muted", text: "Calculations: " + (calcs.join("; ") || "none – define one in the model") +
      ". The study runs the active calculations of the model; their end time and output steps stay as in the model." }));
  }

  function factorRow(key, kind, name, label, unit, current, range, integer) {
    var f = state.factors[key];
    var tr = el("tr", { cls: f ? "on" : "" });
    var cb = el("input", { type: "checkbox" }); cb.checked = !!f;
    cb.addEventListener("change", function () {
      if (cb.checked) {
        var base = Number(current), lo = range ? Math.max(range[0], base / 2) : base, hi = range ? Math.min(range[1], base * 2) : base;
        state.factors[key] = { kind: kind, name: name, spec: { mode: "list", text: String(current) }, integer: integer, range: range, base: base,
                               dspec: { low: String(Number(lo.toPrecision(6))), high: String(Number(hi.toPrecision(6))), log: false } };
      }
      else delete state.factors[key];
      renderFactors(); renderRun(); renderGenerate();
    });
    tr.appendChild(el("td", null, [cb]));
    tr.appendChild(el("td", null, [el("code", { text: label })]));
    tr.appendChild(el("td", { text: String(current) }));
    tr.appendChild(el("td", { text: unit || "" }));
    tr.appendChild(el("td", { cls: "muted", text: range ? range[0] + " … " + range[1] : "≥ " + S.MIN_GRID + " (5 volumes)" }));
    var cell = el("td");
    if (f) cell.appendChild(state.design.type !== "full" && f.kind === "constant" ? rangeEditor(f) : valueEditor(f));
    tr.appendChild(cell);
    return tr;
  }

  function valueEditor(f) {
    var box = el("div", { cls: "valued" });
    var mode = el("select");
    [["list", "values"], ["step", "start, step, number"], ["log", "logarithmic: from, to, number"]].forEach(function (o) {
      var opt = el("option", { value: o[0], text: o[1] }); if (f.spec.mode === o[0]) opt.selected = true; mode.appendChild(opt);
    });
    mode.addEventListener("change", function () {
      var cur = f.spec; f.spec = { mode: mode.value };
      if (mode.value === "list") f.spec.text = cur.text || "";
      renderFactors(); renderRun(); renderGenerate();
    });
    box.appendChild(mode);
    function inp(key, ph, w) {
      var i = el("input", { type: "text", placeholder: ph, value: f.spec[key] != null ? f.spec[key] : "" });
      i.style.width = w;
      i.addEventListener("input", function () { f.spec[key] = i.value; update(); });
      box.appendChild(i);
    }
    if (f.spec.mode === "list") inp("text", f.integer ? "e.g. 10 20 50 100" : "e.g. 0.1 0.2 0.4", "16em");
    else if (f.spec.mode === "step") { inp("start", "start", "6em"); inp("step", "step", "6em"); inp("count", "number", "5em"); }
    else { inp("from", "from", "6em"); inp("to", "to", "6em"); inp("count", "number", "5em"); }
    var out = el("span", { cls: "vals" });
    box.appendChild(out);
    function update() {
      var spec = {}; Object.keys(f.spec).forEach(function (k) { spec[k] = f.spec[k]; });
      if (f.range) { spec.min = f.range[0]; spec.max = f.range[1]; }
      var r = S.values(spec, f.integer);
      f.values = r.values; f.error = r.error;
      out.className = "vals" + (r.error ? " err" : "");
      out.textContent = r.error ? r.error : "→ " + r.values.join(", ") + " (" + r.values.length + ")";
      renderDesignInfo(); renderRun(); renderGenerate();
    }
    update();
    return box;
  }

  // Low / high (and log scale) of a constant for reduced designs.
  function rangeEditor(f) {
    var box = el("div", { cls: "valued" });
    function inp(key, ph) {
      var i = el("input", { type: "text", placeholder: ph, value: f.dspec[key] }); i.style.width = "7em";
      i.addEventListener("input", function () { f.dspec[key] = i.value; check(); });
      box.appendChild(el("label", null, [ph + " ", i]));
    }
    inp("low", "low"); inp("high", "high");
    var lg = el("input", { type: "checkbox" }); lg.checked = !!f.dspec.log;
    lg.addEventListener("change", function () { f.dspec.log = lg.checked; check(); });
    box.appendChild(el("label", { title: "Spread the values evenly on a logarithmic scale (rates, half-saturation constants)" }, [lg, " log"]));
    var msg = el("span", { cls: "vals" }); box.appendChild(msg);
    function check() {
      f.derror = rangeError(f);
      msg.className = "vals" + (f.derror ? " err" : "");
      msg.textContent = f.derror || "";
      renderDesignInfo(); renderRun(); renderGenerate();
    }
    f.derror = rangeError(f); msg.className = "vals" + (f.derror ? " err" : ""); msg.textContent = f.derror || "";
    return box;
  }
  function rangeError(f) {
    var lo = S.values({ mode: "list", text: f.dspec.low }), hi = S.values({ mode: "list", text: f.dspec.high });
    if (lo.error || lo.values.length !== 1 || hi.error || hi.values.length !== 1) return "low and high: one number each";
    var a = lo.values[0], b = hi.values[0];
    if (!(a < b)) return "low must be below high";
    if (f.range && (a < f.range[0] || b > f.range[1])) return "outside the range " + f.range[0] + " … " + f.range[1] + " set in the model";
    if (f.dspec.log && a <= 0) return "log scale needs low > 0";
    return null;
  }
  // The design: constant columns from the chosen design, crossed with every combination of grid points.
  function designResult() {
    var fs = factorsList(), consts = fs.filter(function (f) { return f.kind === "constant"; }), grids = fs.filter(function (f) { return f.kind === "grid_points"; });
    var ds = state.design;
    if (ds.type === "full") return null;
    var errs = consts.filter(function (f) { return rangeError(f); }).map(function (f) { return f.name + ": " + rangeError(f); });
    grids.forEach(function (f) { if (f.error || !(f.values || []).length) errs.push("Grid points " + f.name + ": " + (f.error || "no values")); });
    if (!consts.length) errs.push("Tick at least one constant for this design.");
    if (errs.length) return { error: errs.join(" · ") };
    var spec = { type: ds.type, p: Number(ds.p) || 0, seed: Number(ds.seed) || 1,
                 runs: Number(ds.runs) || 10 * consts.length, trajectories: Number(ds.trajectories) || 10, levels: 4 };
    var d;
    try {
      d = D.make(spec, consts.map(function (f) {
        return { low: Number(f.dspec.low), high: Number(f.dspec.high), log: !!f.dspec.log, base: f.base };
      }));
    } catch (e) { return { error: e.message }; }
    var gridRows = S.runs(grids.map(function (f) { return { values: f.values }; }));
    var rows = [], meta = [];
    gridRows.forEach(function (g) {
      d.values.forEach(function (v, i) {
        rows.push(g.concat(v));
        var m = {}, src = d.meta[i] || {};
        if (src.trajectory != null) { m.trajectory = src.trajectory; m.step = src.step; m.changed = src.factorIndex != null ? consts[src.factorIndex].name : ""; }
        if (spec.type === "oat") { m.changed = src.factorIndex != null ? consts[src.factorIndex].name : "(model values)"; m.level = src.level == null ? "model" : src.level < 0 ? "low" : "high"; }
        meta.push(m);
      });
    });
    var label = D.TYPES.filter(function (t) { return t.id === spec.type; })[0].label.split(" (")[0];
    var info = { type: spec.type };
    if (spec.type === "fractional") { info.fraction = "2^(" + consts.length + "-" + spec.p + ")"; info.resolution = d.info.resolution === Infinity ? "full" : d.info.resolution; if (d.info.generators.length) info.generators = d.info.generators.join(", "); }
    if (spec.type === "lhs") { info.points = d.info.runs; info.seed = spec.seed; }
    if (spec.type === "morris") { info.trajectories = spec.trajectories; info.levels = 4; info.seed = spec.seed; }
    if (spec.type === "pb") info.runs_in_design = d.info.runs;
    var scales = consts.map(function (f) { return f.name + (f.dspec.log ? " log" : " linear") + " " + f.dspec.low + "…" + f.dspec.high; });
    info.ranges = scales.join("; ");
    return { rows: rows, meta: meta, design: d, label: label, info: info, consts: consts, grids: grids, gridCombos: gridRows.length };
  }

  function renderDesignInfo() {
    var box = $("#design-info");
    if (!box) return;
    clear(box);
    var r = designResult();
    if (!r) { box.appendChild(el("p", { cls: "muted", text: "Every combination of the values is simulated." })); return; }
    if (r.error) { box.appendChild(el("p", { cls: "err", text: r.error })); return; }
    var d = r.design, ds = state.design, k = r.consts.length;
    var full2 = Math.pow(2, k), full3 = Math.pow(3, k);
    var txt = d.values.length + " design points" + (r.gridCombos > 1 ? " × " + r.gridCombos + " grid settings" : "") + " = " + r.rows.length + " runs" +
      "  (for comparison, all combinations of " + k + " factors: 2 levels " + full2 + ", 3 levels " + full3 + ").";
    box.appendChild(el("p", null, [el("b", { text: txt })]));
    var notes = {
      oat: "Each factor is set to low and high once, all others stay at the model value. Shows local effects only; no interactions.",
      fractional: d.info.generators && d.info.generators.length ? "Generators: " + d.info.generators.join(", ") + ". " + D.resolutionText(d.info.resolution) + "." : D.resolutionText(Infinity) + ".",
      pb: "Plackett–Burman with " + d.info.runs + " runs" + (d.info.unused ? " (" + d.info.unused + " columns unused)" : "") + ": main effects only; they are aliased with two-factor interactions – use it to find the important factors, then study those in more detail.",
      bbd: "Three levels (low, centre, high) without the corners of the cube; fits a quadratic model with interactions. One centre run (simulations are deterministic, repeats would give the same result).",
      ccd: "Factorial points" + (d.info.resolution !== Infinity ? " (fraction, resolution " + d.info.resolution + ")" : "") + ", " + d.info.axial + " axial points on the faces and one centre run; fits a quadratic model.",
      lhs: "Each factor's range is cut into " + d.info.runs + " equal intervals (on the log scale for log factors) and each interval is used once; of 200 random arrangements the one with the largest smallest distance between points is kept (seed " + d.info.seed + "). Rule of thumb: about 10 runs per factor.",
      morris: d.info.trajectories + " trajectories of " + (k + 1) + " runs on 4 levels; each step changes one factor by 2/3 of its range. The elementary effects give the mean influence (μ*) and its variation (σ, non-linearity or interaction) of each factor. Typical: 10–20 trajectories."
    };
    box.appendChild(el("p", { cls: "muted", text: notes[ds.type] }));
    var keys = r.grids.map(function (f) { return "grid " + f.name; }).concat(r.consts.map(function (f) { return f.name; }));
    var extra = Object.keys(r.meta[0] || {});
    var t = el("table", { cls: "data small" });
    t.appendChild(el("thead", null, [el("tr", null, ["run"].concat(keys).concat(extra).map(function (h) { return el("th", { text: h }); }))]));
    var tb = el("tbody");
    r.rows.slice(0, 40).forEach(function (row, i) {
      tb.appendChild(el("tr", null, [el("td", { text: String(i + 1) })].concat(row.map(function (v) { return el("td", { cls: "num", text: String(v) }); }))
        .concat(extra.map(function (e) { return el("td", { text: String(r.meta[i][e]) }); }))));
    });
    t.appendChild(tb);
    box.appendChild(el("div", { cls: "scroll-x" }, [t]));
    if (r.rows.length > 40) box.appendChild(el("p", { cls: "muted", text: "… first 40 of " + r.rows.length + " runs shown." }));
    box.appendChild(el("button", { text: "Download design (CSV)", onclick: function () {
      var lines = [["run"].concat(keys).concat(extra).join(";")].concat(r.rows.map(function (row, i) {
        return [i + 1].concat(row).concat(extra.map(function (e) { return r.meta[i][e]; })).join(";");
      }));
      download("design.csv", lines.join("\r\n") + "\r\n", "text/csv");
    } }));
  }

  function designControls(p) {
    var ds = state.design;
    p.appendChild(el("h3", { text: "Design of the study" }));
    var sel = el("select");
    D.TYPES.forEach(function (t) { var o = el("option", { value: t.id, text: t.label }); if (t.id === ds.type) o.selected = true; sel.appendChild(o); });
    sel.addEventListener("change", function () { ds.type = sel.value; ds.p = 0; renderFactors(); renderRun(); renderGenerate(); });
    var row = el("div", { cls: "valued" }, [sel]);
    var k = factorsList().filter(function (f) { return f.kind === "constant"; }).length;
    function num(key, label, ph) {
      var i = el("input", { type: "text", value: ds[key], placeholder: ph }); i.style.width = "6em";
      i.addEventListener("input", function () { ds[key] = i.value; renderDesignInfo(); renderRun(); renderGenerate(); });
      row.appendChild(el("label", null, [label + " ", i]));
    }
    if (ds.type === "fractional") {
      var fs = el("select");
      if (k >= 2) D.fractionOptions(k).forEach(function (o) {
        var op = el("option", { value: o.p, text: o.p ? "2^(" + k + "-" + o.p + "): " + o.runs + " runs, resolution " + ["", "I", "II", "III", "IV", "V", "VI", "VII"][o.resolution] : "2^" + k + ": " + o.runs + " runs (full)" });
        if (o.p === Number(ds.p)) op.selected = true; fs.appendChild(op);
      });
      fs.addEventListener("change", function () { ds.p = Number(fs.value); renderDesignInfo(); renderRun(); renderGenerate(); });
      row.appendChild(el("label", null, ["Fraction ", fs]));
    }
    if (ds.type === "lhs") { num("runs", "Runs", String(10 * Math.max(1, k))); num("seed", "Seed", "1"); }
    if (ds.type === "morris") { num("trajectories", "Trajectories", "10"); num("seed", "Seed", "1"); }
    p.appendChild(row);
    if (ds.type !== "full") p.appendChild(el("p", { cls: "muted", text: "For this design each ticked constant gets a low and a high value (tick log for rates and half-saturation constants spanning orders of magnitude). Grid points are not part of the design: every design point is run with each grid setting – keep one grid setting that is fine enough." }));
    p.appendChild(el("div", { id: "design-info" }));
  }

  function renderFactors() {
    var p = clear($("#sec-factors")), m = state.model;
    p.appendChild(el("h2", { text: "2  What to vary" }));
    p.appendChild(el("p", { cls: "muted", text: "Choose the design, then tick the constants and grid points to vary. Values must lie inside the range set for the constant in the model." }));
    designControls(p);
    var act = activeCalcs();
    p.appendChild(el("h3", { text: "Simulated time" }));
    var et = el("input", { type: "text", value: state.endTimeText, placeholder: act.length === 1 ? String(modelEnd(act[0])) : "" });
    et.style.width = "9em";
    var etMsg = el("span", { cls: "vals" });
    function etUpdate() {
      var e = studyEnd();
      etMsg.className = "vals" + (e && e.error ? " err" : "");
      etMsg.textContent = !e ? "as in the model (" + (act.length === 1 ? act[0].initialTime + " … " + modelEnd(act[0]) : act.length + " active calculations") + ")"
        : e.error ? e.error : "→ calculation " + e.calc.name + " runs from " + e.calc.initialTime + " to " + e.value + " for every run (output steps of " + e.calc.steps[e.calc.steps.length - 1].size + " continued); the model file is not changed";
    }
    et.addEventListener("input", function () {
      state.endTimeText = et.value; etUpdate();
      // Output blocks whose time was not edited follow the end time (default: values at the end).
      var changed = false;
      state.outputs.forEach(function (o) {
        var c = state.model.calculations.filter(function (x) { return Number(x.number) === o.calculation; })[0];
        if (o.timesAuto && c) { o.timesText = String(endTime(c)); changed = true; }
      });
      if (changed) renderOutputs(); else renderOutputsHints();
      renderRun(); renderGenerate();
    });
    p.appendChild(el("div", { cls: "valued" }, [el("label", null, ["End time of the simulation ", et]), etMsg]));
    etUpdate();
    var films = m.compartments.filter(function (c) { return c.kind === "biofilm"; });
    if (films.length) {
      p.appendChild(el("h3", { text: "Grid points (discretisation)" }));
      var tg = el("table", { cls: "data small" });
      tg.appendChild(el("thead", null, [el("tr", null, ["", "Biofilm compartment", "In model", "", "Allowed", "Values"].map(function (h) { return el("th", { text: h }); }))]));
      var bg = el("tbody");
      films.forEach(function (c) { bg.appendChild(factorRow("grid:" + c.name, "grid_points", c.name, c.name, "", c.gridPoints, null, true)); });
      tg.appendChild(bg); p.appendChild(tg);
      p.appendChild(el("p", { cls: "muted", text: "Tip: check the grid first (e.g. 10, 20, 50, 100 grid points, other values fixed) and vary model parameters on a grid that is fine enough." }));
    }
    p.appendChild(el("h3", { text: "Constants" }));
    var filter = el("input", { type: "search", placeholder: "Filter by name or description …", value: state.filter || "" });
    p.appendChild(el("div", { cls: "toolbar" }, [filter, el("span", { cls: "muted", text: "sorted by category as in the model viewer" })]));
    var holder = el("div"); p.appendChild(holder);
    function draw() {
      state.filter = filter.value;
      var q = filter.value.trim().toLowerCase();
      var vars = m.variables.filter(function (v) { return v.kind === "constant"; });
      var order = C.variableOrder ? C.variableOrder(state.desc) : null;
      if (order) vars.sort(order);
      var t = el("table", { cls: "data" });
      t.appendChild(el("thead", null, [el("tr", null, ["", "Constant", "In model", "Unit", "Range in model", state.design.type === "full" ? "Values" : "Low / high"].map(function (h) { return el("th", { text: h }); }))]));
      var tb = el("tbody"), lastCat = null;
      vars.forEach(function (v) {
        var key = "const:" + v.name;
        if (q && v.name.toLowerCase().indexOf(q) < 0 && (v.description || "").toLowerCase().indexOf(q) < 0 && !state.factors[key]) return;
        var info = state.desc.variables[v.name] || {};
        if (info.categoryLabel && info.categoryLabel !== lastCat) {
          lastCat = info.categoryLabel;
          tb.appendChild(el("tr", { cls: "group" }, [el("td", { colspan: "6", text: lastCat })]));
        }
        var row = factorRow(key, "constant", v.name, v.name, v.unit, v.value, [Number(v.min), Number(v.max)], false);
        row.children[1].appendChild(el("div", { cls: "muted small", text: v.description || "" }));
        tb.appendChild(row);
      });
      t.appendChild(tb);
      clear(holder).appendChild(t);
    }
    filter.addEventListener("input", draw);
    draw();
    renderDesignInfo();
  }

  function renderOutputs() {
    var p = clear($("#sec-outputs")), m = state.model;
    p.appendChild(el("h2", { text: "3  What to record" }));
    p.appendChild(el("p", { cls: "muted", text: "Each block writes the chosen variables at the given times and positions (AQUASIM .def file). In a biofilm compartment, zone 1 is the biofilm matrix and positions are relative (0 = substratum, 1 = biofilm surface) or absolute (m); zone 0 is the bulk volume (position 0)." }));
    state.outputs.forEach(function (o, idx) { p.appendChild(outputBlock(o, idx)); });
    p.appendChild(el("div", { cls: "toolbar" }, [el("button", { text: "+ Add output block", onclick: function () {
      var c = m.compartments[0], calc = activeCalc();
      if (!c || !calc) { showError("The model needs a compartment and a calculation."); return; }
      state.outputs.push(defaultOutput(c, calc)); renderOutputs(); renderGenerate();
    } })]));
  }

  function outputBlock(o, idx) {
    var m = state.model, box = el("div", { cls: "box" });
    var comp = m.compartments.filter(function (c) { return c.name === o.compartment; })[0] || m.compartments[0];
    var head = el("div", { cls: "toolbar" });
    var csel = el("select");
    m.compartments.forEach(function (c) { var op = el("option", { value: c.name, text: c.name }); if (c.name === o.compartment) op.selected = true; csel.appendChild(op); });
    csel.addEventListener("change", function () { o.compartment = csel.value; var c2 = m.compartments.filter(function (c) { return c.name === csel.value; })[0]; o.zone = c2.kind === "biofilm" ? 1 : 0; o.variables = o.variables.filter(function (v) { return c2.variables.indexOf(v) >= 0; }); renderOutputs(); renderGenerate(); });
    var zsel = el("select");
    var zones = comp.kind === "biofilm" ? [[1, "1 biofilm matrix"], [0, "0 bulk volume"]] : [[0, "0 bulk volume"]];
    zones.forEach(function (z) { var op = el("option", { value: z[0], text: z[1] }); if (z[0] === o.zone) op.selected = true; zsel.appendChild(op); });
    zsel.addEventListener("change", function () { o.zone = Number(zsel.value); renderGenerate(); });
    var calsel = el("select");
    m.calculations.forEach(function (c) { var op = el("option", { value: c.number, text: c.name + " (" + c.number + ")" }); if (Number(c.number) === o.calculation) op.selected = true; calsel.appendChild(op); });
    calsel.addEventListener("change", function () { o.calculation = Number(calsel.value); renderGenerate(); });
    head.appendChild(el("b", { text: "Block " + (idx + 1) }));
    head.appendChild(el("label", null, ["Compartment ", csel])); head.appendChild(el("label", null, ["Zone ", zsel]));
    head.appendChild(el("label", null, ["Calculation ", calsel]));
    head.appendChild(el("button", { cls: "mini", text: "Remove", onclick: function () { state.outputs.splice(idx, 1); renderOutputs(); renderGenerate(); } }));
    box.appendChild(head);
    var vbox = el("div", { cls: "checklist" });
    var names = comp.variables.slice();
    m.variables.filter(function (v) { return v.kind === "formula" || v.kind === "program"; }).forEach(function (v) { if (names.indexOf(v.name) < 0) names.push(v.name); });
    names.forEach(function (n) {
      var cb = el("input", { type: "checkbox" }); cb.checked = o.variables.indexOf(n) >= 0;
      cb.addEventListener("change", function () {
        if (cb.checked) o.variables.push(n); else o.variables = o.variables.filter(function (x) { return x !== n; });
        renderGenerate();
      });
      vbox.appendChild(el("label", null, [cb, " " + n]));
    });
    box.appendChild(el("div", { cls: "muted small", text: "Variables (state variables of the compartment, then formula and program variables):" }));
    box.appendChild(vbox);
    var row = el("div", { cls: "toolbar" });
    function field(label, key, w) {
      var i = el("input", { type: "text", value: o[key] }); i.style.width = w;
      i.addEventListener("input", function () { o[key] = i.value; if (key === "timesText") o.timesAuto = false; renderGenerate(); });
      row.appendChild(el("label", null, [label + " ", i]));
    }
    var cc = m.calculations.filter(function (c) { return Number(c.number) === o.calculation; })[0];
    field("Times", "timesText", "16em");
    row.lastChild.insertBefore(el("span", { cls: "trange", "data-calc": String(o.calculation), text: cc ? "(" + cc.initialTime + " … " + endTime(cc) + ") " : "" }), row.lastChild.lastChild);
    field("Positions", "positionsText", "14em");
    var msel = el("select");
    [["r", "relative"], ["a", "absolute (m)"]].forEach(function (x) { var op = el("option", { value: x[0], text: x[1] }); if (o.coordinateMode === x[0]) op.selected = true; msel.appendChild(op); });
    msel.addEventListener("change", function () { o.coordinateMode = msel.value; renderGenerate(); });
    row.appendChild(el("label", null, ["Positions are ", msel]));
    box.appendChild(row);
    var n = o.variables.length * listOf(o.timesText).length * listOf(o.positionsText).length;
    box.appendChild(el("div", { cls: "muted small", text: n + " values per run." }));
    return box;
  }
  function renderOutputsHints() {
    Array.prototype.forEach.call(document.querySelectorAll("#sec-outputs .trange"), function (s) {
      var c = state.model.calculations.filter(function (x) { return String(x.number) === s.getAttribute("data-calc"); })[0];
      if (c) s.textContent = "(" + c.initialTime + " … " + endTime(c) + ") ";
    });
  }
  function listOf(text) {
    var r = S.values({ mode: "list", text: text }, false);
    return r.error ? [] : r.values;
  }

  // ------------------------------------------------------------- run settings
  function recommendedJobs() { var n = navigator.hardwareConcurrency || 2; return Math.max(1, n - 1); }

  function factorsList() {
    return Object.keys(state.factors).map(function (k) { return state.factors[k]; })
      .sort(function (a, b) { return (a.kind === "grid_points" ? 0 : 1) - (b.kind === "grid_points" ? 0 : 1) || (a.name < b.name ? -1 : 1); });
  }

  function renderRun() {
    var p = clear($("#sec-run"));
    if (!state.model) return;
    p.appendChild(el("h2", { text: "4  Number of runs and run time" }));
    var fs = factorsList(), dr = designResult();
    if (dr && dr.error) { p.appendChild(el("p", { cls: "err", text: "Design not complete: " + dr.error })); return; }
    var n = dr ? dr.rows.length : S.runCount(fs.map(function (f) { return { values: f.values || [] }; }));
    var jobs = Math.max(1, Number($("#f-jobs").value) || 1);
    var film = state.model.compartments.filter(function (c) { return c.kind === "biofilm"; })[0];
    var efs = dr ? dr.grids.concat(dr.consts) : fs;
    var est = S.estimate(efs.map(function (f) { return { kind: f.kind, values: f.values || [] }; }), state.profile, timeSpan(), film ? Number(film.gridPoints) : 0, jobs, dr ? dr.rows : null);
    var line = el("p", { cls: "big" }, [el("b", { text: n + " run" + (n === 1 ? "" : "s") }),
      " = " + (dr ? dr.label + (dr.gridCombos > 1 ? " × " + dr.gridCombos + " grid settings" : "") :
      fs.length ? fs.map(function (f) { return (f.values || []).length + " × " + (f.kind === "grid_points" ? "grid points " : "") + f.name; }).join(" · ") : "the model as it is")]);
    p.appendChild(line);
    if (est) {
      p.appendChild(el("p", null, [el("b", { text: "Estimated duration: about " + S.duration(est.wall) }),
        " with " + est.jobs + " parallel run" + (est.jobs > 1 ? "s" : "") + " (sum of all runs " + S.duration(est.total) + "; longest run " + S.duration(Math.max.apply(null, est.perRun)) + "). Profile: " + state.profile.label + "."]));
      p.appendChild(el("p", { cls: "muted small", text: "Profile: " + (state.profile.model || "") + (state.profile.computer ? "; measured on " + state.profile.computer : "") +
        (state.profile.parallel ? ", " + state.profile.parallel + " runs in parallel" : "") + (state.profile.range && state.profile.range.length ? "; measured for " + state.profile.range.join(", ") + " grid points" : "") +
        ". Your computer and model can be much faster or slower; a finished study writes run_times.json with your own times." }));
      var gmax = Math.max.apply(null, fs.filter(function (f) { return f.kind === "grid_points"; }).map(function (f) { return Math.max.apply(null, f.values || [0]); }).concat([0]));
      if (state.profile.range && state.profile.range.length && gmax > Math.max.apply(null, state.profile.range))
        p.appendChild(el("p", { cls: "hint", text: "More grid points (" + gmax + ") than measured (up to " + Math.max.apply(null, state.profile.range) + "): the estimate is extrapolated and less reliable." }));
    } else {
      p.appendChild(el("p", { cls: "muted", text: "No run-time estimate yet: load run times below – benchmark.json (python -m aquasim_interface.benchmark) or run_times.json, which every finished study writes into its result folder." }));
    }
    p.appendChild(el("p", { cls: "hint", text: "Many runs with a fine discretisation (many grid points) can take very long – hours to days. The estimate scales measured run times by the number of grid points and the simulated time span; it ignores differences between parameter values (stiff cases are slower)." }));
    var prof = el("div", { cls: "toolbar" });
    var input = el("input", { type: "file", accept: ".json" });
    input.addEventListener("change", function () { if (input.files[0]) loadBenchmark(input.files[0]); input.value = ""; });
    prof.appendChild(el("label", { cls: "filebtn", title: "benchmark.json from python -m aquasim_interface.benchmark, or run_times.json from the result folder of a finished study" }, ["Load run times (.json) … ", input]));
    if (state.profiles.length) {
      var sel = el("select");
      state.profiles.forEach(function (pr, i) { var op = el("option", { value: i, text: pr.label + " (" + pr.model + ")" }); if (pr === state.profile) op.selected = true; sel.appendChild(op); });
      sel.addEventListener("change", function () { state.profile = state.profiles[Number(sel.value)]; save({ profile: state.profile, profiles: state.profiles.filter(function (p) { return !p.builtin; }) }); renderRun(); });
      prof.appendChild(el("label", null, ["Profile closest to this model: ", sel]));
    }
    p.appendChild(prof);
  }

  function loadBenchmark(file) {
    var r = new FileReader();
    r.onload = function () {
      try {
        var data = JSON.parse(r.result);
        var profs = (data.profiles || []).filter(function (x) { return x.a > 0; }).map(function (x) {
          return { label: x.label, model: x.model, a: x.a, b: x.b || 0, computer: data.processor || data.platform || "" };
        });
        if (!profs.length) throw new Error("this is not a run-time file. Load benchmark.json (python -m aquasim_interface.benchmark) or run_times.json from the result folder of a finished study.");
        var keep = state.profiles.filter(function (p) { return !profs.some(function (q) { return q.label === p.label; }); });
        profs.forEach(function (p) { p.range = (JSON.parse(r.result).profiles.filter(function (x) { return x.label === p.label; })[0].measurements || []).map(function (m) { return m.grid_points; }).filter(Boolean); });
        state.profiles = keep.concat(profs); state.profile = profs[profs.length - 1];
        save({ profile: state.profile, profiles: state.profiles.filter(function (p) { return !p.builtin; }) });
        showError(""); renderRun();
      } catch (e) { showError("Could not read " + file.name + ": " + e.message); }
    };
    r.readAsText(file);
  }

  // ---------------------------------------------------------------- generate
  function studyObject() {
    var errs = [], fs = factorsList(), dr = designResult();
    if (dr && dr.error) errs.push("Design: " + dr.error);
    if (dr && !dr.error) fs = dr.grids.concat(dr.consts);
    else if (!dr) fs.forEach(function (f) { if (f.error || !(f.values || []).length) errs.push((f.kind === "grid_points" ? "Grid points " : "") + f.name + ": " + (f.error || "no values")); });
    var outs = state.outputs.map(function (o, i) {
      var times = listOf(o.timesText), pos = listOf(o.positionsText);
      if (!o.variables.length) errs.push("Output block " + (i + 1) + ": no variables chosen.");
      if (!times.length) errs.push("Output block " + (i + 1) + ": times not readable.");
      var calc = state.model.calculations.filter(function (c) { return Number(c.number) === o.calculation; })[0];
      if (calc) {
        var t0 = Number(calc.initialTime), t1 = endTime(calc);
        var out = times.filter(function (t) { return t < t0 || t > t1 + 1e-9; });
        if (out.length) errs.push("Output block " + (i + 1) + ": times " + out.join(", ") + " lie outside calculation " + calc.name + " (" + t0 + " … " + t1 + "); AQUASIM would write NA.");
      }
      if (!pos.length) errs.push("Output block " + (i + 1) + ": positions not readable.");
      return { variables: o.variables, calculation: o.calculation, compartment: o.compartment, zone: o.zone, times: times, positions: pos, coordinateMode: o.coordinateMode };
    });
    if (!outs.length) errs.push("Add at least one output block (section 3).");
    var se = studyEnd();
    if (se && se.error) errs.push(se.error);
    var v = function (id) { return cleanPath($(id).value); };
    var need = [["#f-name", "study name"], ["#f-model", "path of the model file"], ["#f-aquasim", "AQUASIM program"], ["#f-interface", "folder of AQUASIM Tools"],
                ["#f-scripts", "folder for the script"], ["#f-results", "folder for the results"]];
    need.forEach(function (x) { if (!v(x[0])) errs.push("Fill in: " + x[1] + "."); });
    if (v("#f-name") && !/^[A-Za-z0-9_\-]+$/.test(v("#f-name"))) errs.push("Study name: letters, digits, _ and - only.");
    return {
      errors: errs,
      study: { name: v("#f-name"), model: v("#f-model"), aquasim: v("#f-aquasim"), interfaceDir: v("#f-interface"),
        python: v("#f-python") || "python", scriptDir: v("#f-scripts"),
        resultDir: S.joinWin(v("#f-results") || "", v("#f-name") || "study"),
        jobs: Math.max(1, Number($("#f-jobs").value) || 1),
        endTime: se && !se.error ? se.value : null, modelEndTime: se && !se.error ? modelEnd(se.calc) : null,
        factors: fs.map(function (f) { return { kind: f.kind, name: f.name, values: f.values || [] }; }),
        design: dr && !dr.error ? { label: dr.label, info: dr.info, rows: dr.rows, meta: dr.meta } : null,
        outputs: outs, created: new Date().toISOString().slice(0, 10) }
    };
  }

  function renderGenerate() {
    var p = clear($("#sec-generate"));
    if (!state.model) return;
    p.appendChild(el("h2", { text: "6  Script and command" }));
    var r = studyObject();
    if (r.errors.length) {
      var ul = el("ul", { cls: "errs" });
      r.errors.forEach(function (e) { ul.appendChild(el("li", { text: e })); });
      p.appendChild(ul);
      return;
    }
    var st = r.study, files;
    try { files = { toml: S.toml(st), py: S.script(st), ps: S.powershell(st) }; }
    catch (e) { p.appendChild(el("p", { cls: "err", text: e.message })); return; }
    p.appendChild(el("p", null, ["Save both files into ", el("code", { text: st.scriptDir }), " (the script reads the study file next to it), then run the command in PowerShell."]));
    function block(title, name, text, type) {
      var pre = el("pre", { text: text });
      p.appendChild(el("div", { cls: "toolbar" }, [el("b", { text: title }),
        name ? el("button", { text: "Download " + name, onclick: function () { download(name, text, type); } }) : null,
        el("button", { text: "Copy", onclick: function () { copy(text); } })]));
      p.appendChild(pre);
    }
    block("Study file", st.name + ".toml", files.toml, "text/plain");
    block("Python script", st.name + ".py", files.py, "text/x-python");
    block("PowerShell command", null, files.ps, "");
    block("Evaluation after the study (PowerShell)", null, S.evaluateCommand(st), "");
    p.appendChild(el("p", { cls: "muted", text: "The evaluation writes effects.csv (or morris.csv), grid.csv and report.html into the subfolder evaluation of the result folder." }));
    p.appendChild(el("p", { cls: "muted", text: "Results: " + S.joinWin(st.resultDir, "results.csv") + " (one row per run and output value) and one folder per run with model, log and AQUASIM files. Check what would run without starting AQUASIM: replace the script call by  & '" + st.python + "' -m aquasim_interface.study list '" + S.joinWin(st.scriptDir, st.name + ".toml") + "'  (run in the AQUASIM Tools folder)." }));
  }

  function download(name, text, type) {
    var a = el("a", { href: URL.createObjectURL(new Blob([text], { type: type + ";charset=utf-8" })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function copy(text) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).catch(function () { showError("Copy not allowed here – select the text and copy it by hand."); });
  }

  // ------------------------------------------------------------------- init
  function readFile(file) {
    var r = new FileReader();
    r.onload = function () { try { showError(""); openModel(r.result, file.name); } catch (e) { showError("Could not read " + file.name + ": " + e.message); } };
    r.readAsText(file, "ISO-8859-1");
  }

  function init() {
    var s = load();
    var fields = { "#f-aquasim": "aquasim", "#f-interface": "interfaceDir", "#f-python": "python", "#f-scripts": "scriptDir", "#f-results": "resultDir" };
    Object.keys(fields).forEach(function (id) {
      var inp = $(id);
      if (s[fields[id]]) inp.value = cleanPath(s[fields[id]]);
      inp.addEventListener("input", function () { var o = {}; o[fields[id]] = cleanPath(inp.value); save(o); renderGenerate(); });
    });
    $("#f-model").addEventListener("input", function () {
      var v = cleanPath($("#f-model").value), i = Math.max(v.lastIndexOf("\\"), v.lastIndexOf("/"));
      if (i > 0) save({ modelDir: v.slice(0, i) });
      renderGenerate();
    });
    $("#f-name").addEventListener("input", renderGenerate);
    var rec = recommendedJobs();
    $("#f-jobs").value = s.jobs || rec;
    $("#jobs-hint").textContent = "This computer reports " + (navigator.hardwareConcurrency || "?") + " logical processors. Recommended: " + rec +
      " (number of logical processors minus one, so one stays free for other work). Each AQUASIM run uses one processor; with many grid points memory can become the limit first.";
    $("#f-jobs").addEventListener("input", function () { save({ jobs: Number($("#f-jobs").value) || rec }); renderRun(); renderGenerate(); });
    var builtin = [];
    try { builtin = JSON.parse(document.getElementById("profiles-builtin").textContent); } catch (e) { builtin = []; }
    var own = (s.profiles || []).filter(function (p) { return !p.builtin; });
    state.profiles = builtin.concat(own);
    state.profile = (s.profile && state.profiles.filter(function (p) { return p.label === s.profile.label; })[0]) || own[own.length - 1] || builtin[0] || null;
    ["#file-input", "#file-input-2"].forEach(function (id) {
      var inp = $(id); inp.addEventListener("change", function () { if (inp.files[0]) readFile(inp.files[0]); inp.value = ""; });
    });
    document.addEventListener("dragover", function (e) { e.preventDefault(); document.body.classList.add("dragging"); });
    document.addEventListener("dragleave", function (e) { if (!e.relatedTarget) document.body.classList.remove("dragging"); });
    document.addEventListener("drop", function (e) {
      e.preventDefault(); document.body.classList.remove("dragging");
      var f = e.dataTransfer.files[0]; if (f) readFile(f);
    });
  }
  window.AquStudyBuilder = { openModel: openModel, state: state };
  init();
})();
