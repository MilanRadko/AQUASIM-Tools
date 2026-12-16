// AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-15T10:00:00Z | Human review: pending
// AQUASIM model viewer – user interface. All text from the model file is
// inserted with textContent, never as HTML.
(function () {
  "use strict";
  var state = { model: null, graph: null, fileName: "", selected: null, chain: true, zoom: 1, refs: [], refFilter: "all" };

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
  var SVGNS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs) {
    var e = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }
  function table(head, rows, opts) {
    opts = opts || {};
    var t = el("table", { cls: "data" + (opts.cls ? " " + opts.cls : "") });
    t.appendChild(el("thead", null, [el("tr", null, head.map(function (h) { return el("th", { text: h }); }))]));
    var tb = el("tbody");
    rows.forEach(function (r) {
      var tr = el("tr");
      r.forEach(function (c) { tr.appendChild(c instanceof Node ? el("td", null, [c]) : el("td", { text: c == null ? "" : String(c) })); });
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    return t;
  }
  function code(text) { return el("code", { text: text }); }

  // ---------------------------------------------------- shared ordering

  function info(name) { return state.desc.variables[name]; }
  function classText(name) {
    var i = info(name);
    if (!i) return "";
    var t = i.classLabel;
    if (i.roles && i.roles.inhibition.length && i.cls !== "inhibition")
      t += " (also inhibition term in " + i.roles.inhibition.join(", ") + ")";
    return t;
  }
  function sortVars(list) { return list.slice().sort(AquCore.variableOrder(state.desc)); }
  // Temperature / pH badges of a variable (empty if none).
  function tpBadges(name) {
    var i = info(name), out = el("span", { cls: "badges" });
    if (!i) return out;
    function b(cls, text, title) { out.appendChild(el("span", { cls: "badge " + cls, text: text, title: title })); }
    if (i.isTemperature) b("t strong", "T", "Temperature of the model");
    if (i.isPH) b("ph strong", "pH", "pH of the model");
    if (i.dependsOnT) b("t", "T", "Depends on the temperature (through its expression)");
    if (i.dependsOnPH) b("ph", "pH", "Depends on pH");
    if (i.usedWithT.length) b("t", "T", "Used in a temperature-dependent expression: " + i.usedWithT.join(", "));
    if (i.usedWithPH.length) b("ph", "pH", "Used in a pH-dependent expression: " + i.usedWithPH.join(", "));
    if (i.inertRelevant) b("inert", "I", "Shifts amount or location of the non-active (inert) fraction");
    return out;
  }
  // Table with a header row per category; rows: [name, cells...]
  function groupedTable(head, vars, rowFn, opts) {
    var t = el("table", { cls: "data" + (opts && opts.cls ? " " + opts.cls : "") });
    t.appendChild(el("thead", null, [el("tr", null, head.map(function (h) { return h instanceof Node ? h : el("th", { text: h }); }))]));
    var tb = el("tbody"), last = null;
    vars.forEach(function (v) {
      var i = info(v.name);
      if (i && i.categoryLabel !== last) {
        last = i.categoryLabel;
        tb.appendChild(el("tr", { cls: "cat" }, [el("td", { colspan: String(head.length), text: last })]));
      }
      var tr = el("tr");
      rowFn(v).forEach(function (c) {
        if (c instanceof HTMLTableCellElement) tr.appendChild(c);
        else tr.appendChild(c instanceof Node ? el("td", null, [c]) : el("td", { text: c == null ? "" : String(c) }));
      });
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    return t;
  }
  function temperatureBox() {
    var temps = AquCore.modelTemperature(state.model, state.desc);
    var box = el("div", { cls: "box tbox" });
    var lines = [];
    if (temps.length) temps.forEach(function (t) {
      lines.push(el("p", null, [el("span", { cls: "badge t strong", text: "T" }), el("b", { text: " Temperature: " }),
        document.createTextNode(t.name + " = " + t.value + " " + t.unit + (t.celsius != null ? " (" + t.celsius + " °C)" : "") +
          ". Used in: " + (state.desc.tDependent.join(", ") || "nothing") + ".")]));
    });
    else lines.push(el("p", null, [el("span", { cls: "badge t strong", text: "T" }), document.createTextNode(" The model has no temperature variable.")]));
    var kin = state.model.processes.filter(function (p) { return state.desc.processesT[p.name]; }).map(function (p) { return p.name; });
    lines.push(el("p", { cls: kin.length ? "" : "warn", text: kin.length ? "Process rates depending on temperature: " + kin.join(", ") + "."
      : "No process rate depends on temperature – the kinetic parameters act as entered, at any temperature." }));
    lines.push(el("p", null, [el("span", { cls: "badge ph strong", text: "pH" }),
      document.createTextNode(state.desc.phVars.length ? " pH: " + state.desc.phVars.join(", ") + "; depending on pH: " + (state.desc.phDependent.join(", ") || "nothing") + "."
        : " The model has no pH variable; no expression depends on pH.")]));
    lines.forEach(function (l) { box.appendChild(l); });
    return box;
  }

  // ------------------------------------------------------------- loading

  function loadFile(file) {
    if (/\.(csv|txt)$/i.test(file.name) && !/\.prn$/i.test(file.name)) { loadReferences(file); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var text = reader.result;
      if (/\.prn$/i.test(file.name) || /Listing of System Definition/.test(text.slice(0, 400))) {
        if (!state.model) { showError("This is an AQUASIM printout (.prn). Load the model (.aqu) first, then drop the .prn to compare."); return; }
        compareWith(text, file.name);
        showTab("listing");
        return;
      }
      try {
        openModel(text, file.name);
      } catch (err) {
        showError("Could not read " + file.name + ": " + err.message);
      }
    };
    reader.readAsText(file, "ISO-8859-1"); // AQUASIM writes Latin-1
  }

  function setModel(text) {
    state.model = AquCore.readModel(text);
    state.text = text;
    state.graph = AquCore.buildGraph(state.model);
    state.desc = AquCore.describe(state.model, state.graph);
  }
  function openModel(text, name) {
    setModel(text);
    state.fileName = name;
    state.originalText = text;
    state.history = [];
    state.selected = null;
    renderAll();
    showTab("overview");
  }

  // ------------------------------------------------------------ editing

  function currentTab() {
    var b = document.querySelector("#tabs button.active");
    return b ? b.getAttribute("data-tab") : "overview";
  }
  // Apply one edit (plain data, see AquCore.applyEdit); keeps the tab and scroll position.
  function applyOp(op) {
    var text;
    try { text = AquCore.applyEdit(state.model, op); }
    catch (err) { showError(err.message); return false; }
    state.history.push({ text: state.text, op: op, label: AquCore.describeEdit(op) });
    var tab = currentTab(), y = window.scrollY;
    setModel(text);
    $("#message").hidden = true;
    renderAll();
    showTab(tab);
    window.scrollTo(0, y);
    return true;
  }
  function undo() {
    var h = state.history.pop();
    if (!h) return;
    var tab = currentTab(), y = window.scrollY;
    setModel(h.text);
    renderAll(); showTab(tab); window.scrollTo(0, y);
  }
  function setEditMode(on) {
    state.edit = on;
    document.body.classList.toggle("editing", on);
    var tab = currentTab();
    renderAll(); showTab(on && tab === "overview" ? "parameters" : tab);
  }
  // Text that becomes an input field in edit mode.
  function editable(value, onCommit, opts) {
    opts = opts || {};
    value = value == null ? "" : String(value);
    if (!state.edit) return opts.mono ? code(value) : document.createTextNode(value);
    var span = el("span", { cls: "editable" + (opts.mono ? " mono" : "") + (value ? "" : " empty"), text: value || "·", title: "Click to edit" });
    span.addEventListener("click", function (ev) {
      ev.stopPropagation();
      var input = el("input", { type: "text", value: value, cls: "inline-edit" + (opts.mono ? " mono" : "") });
      input.style.width = Math.max(6, Math.min(70, value.length + 4)) + "ch";
      var done = false;
      function finish(save) {
        if (done) return; done = true;
        if (save && input.value !== value) { if (!onCommit(input.value.trim())) input.replaceWith(span); }
        else input.replaceWith(span);
      }
      input.addEventListener("keydown", function (e) { if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); });
      input.addEventListener("blur", function () { finish(true); });
      span.replaceWith(input);
      input.focus(); input.select();
    });
    return span;
  }
  function editFlag(on, onChange) {
    if (!state.edit) return document.createTextNode(on ? "active" : "–");
    var cb = el("input", { type: "checkbox" });
    cb.checked = !!on;
    cb.addEventListener("change", function () { onChange(cb.checked); });
    return cb;
  }
  function actionButtons(list) {
    var box = el("span", { cls: "actions" });
    list.forEach(function (a) { box.appendChild(el("button", { cls: "mini", text: a[0], title: a[1], onclick: a[2] })); });
    return box;
  }
  function renameButton(name) {
    return ["✎", "Rename " + name + " everywhere (expressions, stoichiometry, compartments, links, plots)", function () {
      var form = el("span", { cls: "inline-form" });
      var input = el("input", { type: "text", value: name });
      form.appendChild(input);
      form.appendChild(el("button", { cls: "mini", text: "OK", onclick: function () { applyOp({ op: "rename", kind: "variable", name: name, newName: input.value.trim() }); } }));
      this.parentNode.replaceWith(form);
      input.focus(); input.select();
    }];
  }
  function deleteButton(kind, name) {
    return ["🗑", "Delete " + name + " (only if nothing uses it)", function () { applyOp({ op: "delete", kind: kind, name: name }); }];
  }
  // Small form: fields = [[key, label, placeholder, width]], submit(values)
  function addForm(title, fields, submit) {
    var box = el("div", { cls: "addform" });
    box.appendChild(el("b", { text: title + ": " }));
    var inputs = {};
    fields.forEach(function (f) {
      var inp;
      if (f.options) {
        inp = el("select", { title: f.label });
        f.options.forEach(function (o) { inp.appendChild(el("option", { value: o, text: o })); });
      } else inp = el("input", { type: "text", placeholder: f.label, title: f.label });
      if (f.width) inp.style.width = f.width;
      inputs[f.key] = inp;
      box.appendChild(inp);
    });
    box.appendChild(el("button", { text: "Add", onclick: function () {
      var v = {};
      Object.keys(inputs).forEach(function (k) { v[k] = inputs[k].value.trim(); });
      submit(v);
    } }));
    return box;
  }
  function stateNames() { return byKind("state").map(function (v) { return v.name; }); }

  function loadComparisonModel(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var m = AquCore.readModel(reader.result);
        var d = AquCore.modelAsDataset(m, file.name);
        var name = "Model " + d.name, n = 2;
        while (state.refs.some(function (x) { return x.name === name; })) name = "Model " + d.name + " (" + (n++) + ")";
        state.refs.push({ name: name, entries: d.entries, file: file.name, format: "model", model: m });
        renderReferences(); showTab("references");
      } catch (err) { showError("Could not read " + file.name + ": " + err.message); }
    };
    reader.readAsText(file, "ISO-8859-1");
  }
  function structureSection(p) {
    state.refs.filter(function (d) { return d.model && d.active !== false; }).forEach(function (d) {
      var diff = AquCore.structuralDiff(state.model, d.model);
      p.appendChild(el("h3", { text: "Structure: this model vs " + d.name + " (" + diff.length + " difference" + (diff.length === 1 ? "" : "s") + ")" }));
      if (!diff.length) { p.appendChild(el("p", { cls: "ok-text", text: "Same variables, formulas, processes, stoichiometry, active lists and links." })); return; }
      p.appendChild(table(["What", "Name", "This model (" + state.fileName + ")", d.file], diff.map(function (x) {
        return [x.what, x.name, code(String(x.a)), code(String(x.b))];
      }), { cls: "small" }));
    });
  }

  function loadReferences(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var r = AquCore.readReferences(reader.result, file.name);
        r.datasets.forEach(function (d) {
          var name = d.name, n = 2;
          while (state.refs.some(function (x) { return x.name === name; })) name = d.name + " (" + (n++) + ")";
          state.refs.push({ name: name, entries: d.entries, file: file.name, format: r.format });
        });
        if (r.warnings.length) showError(r.warnings.join(" "));
        if (state.model) { renderReferences(); showTab("references"); }
        else showError("Reference values from " + file.name + " added (" + r.datasets.length + " data sets). Now load the model (.aqu).");
      } catch (err) { showError(err.message); }
    };
    reader.readAsText(file, "UTF-8"); // reference tables are read as UTF-8
  }

  function showError(msg) {
    var box = $("#message");
    box.textContent = msg;
    box.hidden = false;
  }

  // --------------------------------------------------------------- tabs

  var TABS = [["overview", "Overview"], ["graph", "Dependency graph"], ["parameters", "Parameters"],
              ["variables", "Variables"], ["processes", "Processes"], ["compartments", "Compartments & links"], ["references", "Reference values"],
              ["listing", "Listing (.prn)"], ["checks", "Checks"], ["changes", "Changes & export"]];

  function buildTabs() {
    var nav = clear($("#tabs"));
    TABS.forEach(function (t) {
      nav.appendChild(el("button", { "data-tab": t[0], text: t[1], onclick: function () { showTab(t[0]); } }));
    });
  }
  function showTab(name) {
    document.querySelectorAll("#tabs button").forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-tab") === name); });
    document.querySelectorAll(".panel").forEach(function (p) { p.hidden = p.id !== "panel-" + name; });
    if (name === "graph") applyZoom();
  }

  function renderAll() {
    $("#message").hidden = true;
    $("#start").hidden = true;
    $("#app").hidden = false;
    $("#filename").textContent = state.fileName;
    renderOverview(); renderGraph(); renderParameters(); renderVariables(); renderProcesses();
    renderCompartments(); renderReferences(); renderListing(); renderChecks(); renderChanges();
    var n = (state.history || []).length;
    $("#edit-toggle").textContent = state.edit ? "Editing – stop" : "Edit model";
    $("#edit-toggle").classList.toggle("on", !!state.edit);
    $("#edit-status").textContent = n ? n + " change" + (n > 1 ? "s" : "") + " – not saved" : "";
    var tb = document.querySelector('#tabs button[data-tab="changes"]');
    if (tb) tb.textContent = "Changes & export" + (n ? " (" + n + ")" : "");
  }

  // ------------------------------------------------------------ overview

  function byKind(kind) { return state.model.variables.filter(function (v) { return v.kind === kind; }); }

  function renderOverview() {
    var m = state.model, p = clear($("#panel-overview"));
    var checks = AquCore.checks(m, state.graph);
    p.appendChild(el("h2", { text: "Model overview" }));
    p.appendChild(el("p", { cls: "muted", text: (m.header.join(" ") || "AQUASIM") + " · file " + state.fileName }));
    var cards = el("div", { cls: "cards" });
    [["Parameters (constants)", byKind("constant").length, "parameters"],
     ["Formula variables", byKind("formula").length, "variables"],
     ["State variables", byKind("state").length, "variables"],
     ["Program variables", byKind("program").length, "variables"],
     ["Processes", m.processes.length, "processes"],
     ["Compartments", m.compartments.length, "compartments"],
     ["Links", m.links.length, "compartments"],
     ["Checks", checks.length, "checks"]].forEach(function (c) {
      cards.appendChild(el("button", { cls: "card", onclick: function () { showTab(c[2]); } },
        [el("span", { cls: "num", text: String(c[1]) }), el("span", { text: c[0] })]));
    });
    p.appendChild(cards);
    p.appendChild(temperatureBox());
    m.compartments.forEach(function (c) {
      var type = c.kind === "biofilm" ? "Biofilm reactor" : c.kind === "mixed" ? "Mixed reactor" : c.tag;
      var box = el("div", { cls: "box" });
      box.appendChild(el("h3", null, [document.createTextNode(c.name + " "), el("span", { cls: "tag", text: type })]));
      if (c.description) box.appendChild(el("p", { text: c.description }));
      box.appendChild(el("p", null, [el("b", { text: "Active variables: " }), document.createTextNode(c.variables.join(", ") || "–")]));
      box.appendChild(el("p", null, [el("b", { text: "Active processes: " }), document.createTextNode(c.processes.join(", ") || "–")]));
      if (c.kind === "biofilm") box.appendChild(el("p", { cls: "muted", text: "Grid points: " + c.gridPoints + " · film surface: " + c.surface + " · detachment velocity: " + c.detach }));
      p.appendChild(box);
    });
    m.links.forEach(function (l) {
      p.appendChild(el("div", { cls: "box" }, [el("h3", null, [document.createTextNode(l.name + " "), el("span", { cls: "tag", text: "Link" })]),
        el("p", { text: (l.comp1 || "?") + " ↔ " + (l.comp2 || "?") + (l.description ? " – " + l.description : "") })]));
    });
    p.appendChild(el("p", { cls: "muted", text: "Start with the dependency graph: click a parameter to see everything it influences, or a process to see every parameter it depends on." }));
  }

  // ------------------------------------------------------------- graph

  var COLS = ["Parameters", "Read: state & program variables", "Formula variables", "Processes", "Changed: state variables", "Compartments & links"];
  var NODE_H = 18, GAP = 4, COL_W = 170, COL_GAP = 46, TOP = 40;

  function graphNodes() {
    var m = state.model, nodes = {};
    function add(id, col, label, kind, obj) { nodes[id] = { id: id, col: col, label: label, kind: kind, obj: obj }; }
    m.variables.forEach(function (v) {
      if (v.kind === "constant") add("var:" + v.name, 0, v.name + " = " + v.value + (v.unit ? " " + v.unit : ""), "constant", v);
      else if (v.kind === "formula") add("var:" + v.name, 2, v.name, "formula", v);
      else if (v.kind === "state") { add("var:" + v.name, 1, v.name, "state", v); add("state:" + v.name, 4, v.name, "state", v); }
      else add("var:" + v.name, 1, v.name, v.kind, v);
    });
    m.processes.forEach(function (p) { add("proc:" + p.name, 3, p.name, "process", p); });
    m.compartments.forEach(function (c) { add("comp:" + c.name, 5, c.name, "compartment", c); });
    m.links.forEach(function (l) { add("link:" + l.name, 5, l.name, "link", l); });
    return nodes;
  }

  function layout(nodes, edges) {
    var cols = [[], [], [], [], [], []];
    Object.keys(nodes).forEach(function (id) { cols[nodes[id].col].push(nodes[id]); });
    cols.forEach(function (c) { c.sort(function (a, b) { return a.label.toUpperCase() < b.label.toUpperCase() ? -1 : 1; }); });
    var nb = {};
    edges.forEach(function (e) {
      if (!nodes[e.from] || !nodes[e.to]) return;
      (nb[e.from] = nb[e.from] || []).push(e.to);
      (nb[e.to] = nb[e.to] || []).push(e.from);
    });
    function place() { cols.forEach(function (c) { c.forEach(function (n, i) { n.y = TOP + i * (NODE_H + GAP); n.x = n.col * (COL_W + COL_GAP) + 10; }); }); }
    place();
    // Barycentre sweeps to reduce crossings (processes as anchor).
    for (var it = 0; it < 6; it++) {
      var order = it % 2 ? [4, 5, 2, 1, 0] : [2, 4, 1, 0, 5];
      order.forEach(function (ci) {
        cols[ci].forEach(function (n) {
          var ys = (nb[n.id] || []).filter(function (o) { return nodes[o].col !== ci; }).map(function (o) { return nodes[o].y; });
          n.bary = ys.length ? ys.reduce(function (a, b) { return a + b; }, 0) / ys.length : n.y;
        });
        cols[ci].sort(function (a, b) { return a.bary - b.bary; });
        place();
      });
    }
    var height = TOP + Math.max.apply(null, cols.map(function (c) { return c.length; })) * (NODE_H + GAP) + 20;
    return { width: 6 * COL_W + 5 * COL_GAP + 20, height: height };
  }

  function stoichSign(coef) {
    var c = String(coef || "").trim();
    return c.charAt(0) === "-" ? "neg" : "pos";
  }

  function renderGraph() {
    var p = clear($("#panel-graph"));
    var nodes = graphNodes(), edges = state.graph.edges.filter(function (e) { return nodes[e.from] && nodes[e.to]; });
    state.nodes = nodes; state.edges = edges;
    var size = layout(nodes, edges);

    var bar = el("div", { cls: "toolbar" });
    var search = el("input", { type: "search", placeholder: "Find a variable, process …", list: "node-names" });
    var dl = el("datalist", { id: "node-names" });
    Object.keys(nodes).forEach(function (id) { if (id.indexOf("state:") !== 0) dl.appendChild(el("option", { value: nodes[id].obj.name })); });
    search.addEventListener("change", function () {
      var name = search.value.trim();
      var id = ["var:", "proc:", "comp:", "link:"].map(function (pfx) { return pfx + name; }).filter(function (i) { return nodes[i]; })[0];
      if (id) { select(id); scrollToNode(id); }
    });
    var chain = el("label", null, [el("input", { type: "checkbox", checked: "checked", onchange: function (ev) { state.chain = ev.target.checked; highlight(); } }),
      document.createTextNode(" whole chain (otherwise direct neighbours only)")]);
    bar.appendChild(search); bar.appendChild(dl); bar.appendChild(chain);
    bar.appendChild(el("button", { text: "−", title: "Zoom out", onclick: function () { zoom(0.8); } }));
    bar.appendChild(el("button", { text: "+", title: "Zoom in", onclick: function () { zoom(1.25); } }));
    bar.appendChild(el("button", { text: "Clear selection", onclick: function () { select(null); } }));
    p.appendChild(bar);
    var legend = el("div", { cls: "legend" });
    [["constant", "parameter (constant)"], ["state", "state variable"], ["program", "program variable"], ["formula", "formula variable"],
     ["process", "process"], ["compartment", "compartment / link"]].forEach(function (k) {
      legend.appendChild(el("span", null, [el("i", { cls: "sw " + k[0] }), document.createTextNode(k[1])]));
    });
    legend.appendChild(el("span", null, [el("i", { cls: "sw tvar" }), document.createTextNode("temperature / pH")]));
    legend.appendChild(el("span", null, [el("i", { cls: "sw tdep" }), document.createTextNode("depends on temperature / pH")]));
    legend.appendChild(el("span", null, [el("i", { cls: "ln pos" }), document.createTextNode("produced (stoichiometry > 0)")]));
    legend.appendChild(el("span", null, [el("i", { cls: "ln neg" }), document.createTextNode("consumed (stoichiometry < 0)")]));
    p.appendChild(legend);

    var wrap = el("div", { cls: "graph-wrap" });
    var s = svg("svg", { width: size.width, height: size.height, viewBox: "0 0 " + size.width + " " + size.height, id: "graph-svg" });
    state.svgSize = size;
    COLS.forEach(function (t, i) {
      var tx = svg("text", { x: i * (COL_W + COL_GAP) + 10, y: 20, "class": "colhead" });
      tx.textContent = t; s.appendChild(tx);
    });
    var gE = svg("g", { "class": "edges" }), gN = svg("g", { "class": "nodes" });
    edges.forEach(function (e) {
      var a = nodes[e.from], b = nodes[e.to], d;
      var y1 = a.y + NODE_H / 2, y2 = b.y + NODE_H / 2;
      if (a.col < b.col) {
        var x1 = a.x + COL_W, x2 = b.x, dx = (x2 - x1) / 2;
        d = "M" + x1 + "," + y1 + " C" + (x1 + dx) + "," + y1 + " " + (x2 - dx) + "," + y2 + " " + x2 + "," + y2;
      } else { // same column: arc on the right side
        var xr = a.x + COL_W, bulge = 20 + Math.min(40, Math.abs(y2 - y1) / 6);
        d = "M" + xr + "," + y1 + " C" + (xr + bulge) + "," + y1 + " " + (xr + bulge) + "," + y2 + " " + xr + "," + y2;
      }
      var cls = "edge " + (e.role === "stoichiometry" ? stoichSign(e.coefficient) : e.role);
      var path = svg("path", { d: d, "class": cls });
      var title = svg("title");
      title.textContent = e.from.replace(/^\w+:/, "") + " → " + e.to.replace(/^\w+:/, "") + " (" + e.role +
        (e.coefficient ? ": " + e.coefficient : e.where ? ", " + e.where : "") + ")";
      path.appendChild(title);
      e.el = path;
      gE.appendChild(path);
    });
    Object.keys(nodes).forEach(function (id) {
      var n = nodes[id];
      var vi = n.obj && state.desc.variables[n.obj.name];
      var tcls = "";
      if (vi && (vi.isTemperature || vi.isPH)) tcls = " tvar";
      else if ((vi && (vi.dependsOnT || vi.dependsOnPH)) || (n.kind === "process" && (state.desc.processesT[n.obj.name] || state.desc.processesPH[n.obj.name]))) tcls = " tdep";
      var g = svg("g", { "class": "node " + n.kind + tcls, transform: "translate(" + n.x + "," + n.y + ")" });
      g.appendChild(svg("rect", { width: COL_W, height: NODE_H, rx: 4 }));
      var t = svg("text", { x: 6, y: 13 });
      t.textContent = n.label.length > 27 ? n.label.slice(0, 26) + "…" : n.label;
      g.appendChild(t);
      var title = svg("title");
      title.textContent = n.label + (n.obj.description ? "\n" + n.obj.description : "") +
        (n.obj.expression ? "\n= " + n.obj.expression : "") + (n.obj.rate ? "\nrate = " + n.obj.rate : "");
      g.appendChild(title);
      g.addEventListener("click", function (ev) { ev.stopPropagation(); select(id); });
      n.el = g;
      gN.appendChild(g);
    });
    s.appendChild(gE); s.appendChild(gN);
    s.addEventListener("click", function () { select(null); });
    wrap.appendChild(s);
    var side = el("aside", { id: "details" }, [el("p", { cls: "muted", text: "Click a node to see its details, what it depends on and what it influences." })]);
    p.appendChild(el("div", { cls: "graph-area" }, [wrap, side]));
    state.fitPending = true;
    applyZoom();
  }

  function zoom(f) { state.zoom = Math.max(0.3, Math.min(2.5, state.zoom * f)); applyZoom(); }
  function applyZoom() {
    var s = $("#graph-svg");
    if (!s) return;
    var w = $(".graph-wrap");
    if (state.fitPending && w && w.clientWidth) { // fit the width when the graph is first shown
      state.fitPending = false;
      state.zoom = Math.max(0.5, Math.min(1, (w.clientWidth - 4) / state.svgSize.width));
    }
    s.setAttribute("width", state.svgSize.width * state.zoom);
    s.setAttribute("height", state.svgSize.height * state.zoom);
  }
  function scrollToNode(id) {
    var n = state.nodes[id], w = $(".graph-wrap");
    if (n && w) w.scrollTo({ top: n.y * state.zoom - 100, left: Math.max(0, n.x * state.zoom - 200), behavior: "smooth" });
  }

  function twin(id) {
    if (id.indexOf("var:") === 0 && state.nodes["state:" + id.slice(4)]) return "state:" + id.slice(4);
    if (id.indexOf("state:") === 0) return "var:" + id.slice(6);
    return null;
  }

  function reach(start, forward, deep) {
    var seen = {}, stack = [start];
    seen[start] = true;
    while (stack.length) {
      var cur = stack.pop();
      state.edges.forEach(function (e) {
        var a = forward ? e.from : e.to, b = forward ? e.to : e.from;
        if (a === cur && !seen[b]) { seen[b] = true; if (deep) stack.push(b); }
      });
    }
    delete seen[start];
    return seen;
  }

  function select(id) {
    state.selected = id;
    highlight();
    renderDetails();
  }

  function highlight() {
    var s = $("#graph-svg");
    if (!s) return;
    var id = state.selected;
    s.classList.toggle("dim", !!id);
    if (!id) {
      Object.keys(state.nodes).forEach(function (k) { state.nodes[k].el.classList.remove("on", "sel"); });
      state.edges.forEach(function (e) { e.el.classList.remove("on"); });
      return;
    }
    var ids = [id], tw = twin(id);
    if (tw) ids.push(tw);
    var up = {}, down = {};
    ids.forEach(function (x) {
      var u = reach(x, false, state.chain), d = reach(x, true, state.chain);
      Object.keys(u).forEach(function (k) { up[k] = true; });
      Object.keys(d).forEach(function (k) { down[k] = true; });
    });
    var on = {};
    ids.forEach(function (x) { on[x] = true; });
    Object.keys(up).concat(Object.keys(down)).forEach(function (k) { on[k] = true; });
    Object.keys(state.nodes).forEach(function (k) {
      state.nodes[k].el.classList.toggle("on", !!on[k]);
      state.nodes[k].el.classList.toggle("sel", ids.indexOf(k) >= 0);
    });
    state.edges.forEach(function (e) {
      var active = (on[e.from] && on[e.to]) &&
        ((up[e.from] || ids.indexOf(e.from) >= 0) && (up[e.to] || ids.indexOf(e.to) >= 0) ||
         (down[e.to] || ids.indexOf(e.to) >= 0) && (down[e.from] || ids.indexOf(e.from) >= 0));
      e.el.classList.toggle("on", !!active);
    });
    state.up = up; state.down = down;
  }

  function nameList(ids, filterPrefix) {
    var names = Object.keys(ids).filter(function (k) { return !filterPrefix || filterPrefix.some(function (p) { return k.indexOf(p) === 0; }); })
      .map(function (k) { return k.replace(/^\w+:/, ""); });
    var uniq = {}; names.forEach(function (n) { uniq[n] = true; });
    return Object.keys(uniq).sort(function (a, b) { return a.toUpperCase() < b.toUpperCase() ? -1 : 1; });
  }

  function renderDetails() {
    var box = clear($("#details"));
    var id = state.selected;
    if (!id) { box.appendChild(el("p", { cls: "muted", text: "Click a node to see its details, what it depends on and what it influences." })); return; }
    var n = state.nodes[id], o = n.obj;
    box.appendChild(el("h3", { text: o.name }));
    box.appendChild(el("p", { cls: "tag", text: n.kind }));
    if (o.description) box.appendChild(el("p", { text: o.description }));
    var dl = el("dl");
    function row(k, v) { if (v != null && v !== "") { dl.appendChild(el("dt", { text: k })); dl.appendChild(el("dd", null, [code(String(v))])); } }
    if (n.kind === "constant") { row("Value", o.value + (o.unit ? " " + o.unit : "")); row("Range", "[" + o.min + ", " + o.max + "]"); row("Sensitivity analysis", o.sens ? "active" : "inactive"); }
    if (n.kind === "formula") { row("Expression", o.expression); row("Unit", o.unit); }
    if (n.kind === "state") { row("Unit", o.unit); }
    if (n.kind === "program") { row("Reference", o.reference); }
    if (n.kind === "process") {
      row("Rate", o.rate);
      (o.stoichiometry || []).forEach(function (s) { row("ν " + s.variable, s.coefficient); });
    }
    if (n.kind === "compartment") { row("Active variables", o.variables.join(", ")); row("Active processes", o.processes.join(", ")); }
    box.appendChild(dl);
    var up = state.up || {}, down = state.down || {};
    var params = nameList(up, ["var:"]).filter(function (nm) { var v = state.model.variables.filter(function (x) { return x.name === nm; })[0]; return v && v.kind === "constant"; });
    if (params.length) {
      box.appendChild(el("h4", { text: (state.chain ? "All parameters behind it" : "Parameters used directly") + " (" + params.length + ")" }));
      box.appendChild(table(["Parameter", "Value", "Unit"], params.map(function (nm) {
        var v = state.model.variables.filter(function (x) { return x.name === nm; })[0];
        return [v.name, v.value, v.unit];
      }), { cls: "small" }));
    }
    var dependsOn = nameList(up, ["var:", "proc:", "comp:", "state:"]).filter(function (x) { return params.indexOf(x) < 0; });
    if (dependsOn.length) box.appendChild(el("p", null, [el("b", { text: "Depends on: " }), document.createTextNode(dependsOn.join(", "))]));
    var influences = nameList(down, ["var:", "proc:", "comp:", "state:", "link:"]);
    if (influences.length) box.appendChild(el("p", null, [el("b", { text: "Influences: " }), document.createTextNode(influences.join(", "))]));
    if (!dependsOn.length && !params.length && !influences.length) box.appendChild(el("p", { cls: "muted", text: "Not connected to anything in the model." }));
  }

  // --------------------------------------------------------- parameters

  function usersOf(name) {
    var out = {};
    state.graph.edges.forEach(function (e) { if (e.from === "var:" + name) out[e.to.replace(/^\w+:/, "")] = true; });
    return Object.keys(out);
  }

  function goto(name) {
    var id = ["var:", "proc:", "comp:", "link:"].map(function (p) { return p + name; }).filter(function (i) { return state.nodes[i]; })[0];
    if (!id) return;
    showTab("graph"); select(id); scrollToNode(id);
  }
  function nameLink(name) { return el("a", { href: "#", text: name, onclick: function (ev) { ev.preventDefault(); goto(name); } }); }

  function renderParameters() {
    var p = clear($("#panel-parameters"));
    p.appendChild(el("h2", { text: "Parameters (constant variables)" }));
    p.appendChild(el("p", { cls: "muted", text: "The values stored in the model file – the defaults anyone gets who receives this model. Sorted by category (same order in Parameters, Variables, Reference values and Checks). Click a name to see it in the dependency graph." }));
    p.appendChild(temperatureBox());
    var filter = el("input", { type: "search", placeholder: "Filter by name, unit or description" });
    var onlySens = el("input", { type: "checkbox" });
    p.appendChild(el("div", { cls: "toolbar" }, [filter, el("label", null, [onlySens, document.createTextNode(" only with sensitivity analysis active")]),
      el("button", { text: "Download CSV", onclick: downloadParametersCsv })]));
    if (state.edit) p.appendChild(addForm("New constant", [
      { key: "name", label: "name", width: "10em" }, { key: "value", label: "value", width: "7em" }, { key: "unit", label: "unit", width: "8em" },
      { key: "description", label: "description", width: "22em" }, { key: "min", label: "min (0)", width: "5em" }, { key: "max", label: "max", width: "5em" }],
      function (v) { applyOp({ op: "add", kind: "constant", name: v.name, value: v.value, unit: v.unit, description: v.description, min: v.min, max: v.max }); }));
    var holder = el("div");
    p.appendChild(holder);
    function draw() {
      var q = filter.value.trim().toLowerCase();
      var vars = sortVars(byKind("constant").filter(function (v) {
        return (!q || (v.name + " " + v.unit + " " + v.description + " " + info(v.name).classLabel).toLowerCase().indexOf(q) >= 0) && (!onlySens.checked || v.sens);
      }));
      var head = ["Name", "Value", "Unit", "Class", "Group", "T / pH / I", "Description", "Range", "Sensitivity", "Used in"];
      if (state.edit) head.push("");
      clear(holder).appendChild(groupedTable(head, vars, function (v) {
        var users = usersOf(v.name), i = info(v.name);
        function set(field) { return function (val) { return applyOp({ op: "set", kind: "variable", name: v.name, field: field, value: val }); }; }
        var range = state.edit ? el("span", null, [editable(v.min, set("min")), document.createTextNode(" … "), editable(v.max, set("max"))])
                               : v.min + " … " + v.max;
        var row = [nameLink(v.name), el("td", { cls: "num" }, [editable(v.value, set("value"))]), editable(v.unit, set("unit")), classText(v.name), i.group || "–",
                tpBadges(v.name), editable(v.description, set("description")), range,
                editFlag(v.sens, function (on) { applyOp({ op: "set", kind: "variable", name: v.name, field: "sens", value: on }); }),
                users.length ? users.join(", ") : el("span", { cls: "warn", text: "not used" })];
        if (state.edit) row.push(actionButtons([renameButton(v.name), deleteButton("variable", v.name)]));
        return row;
      }));
    }
    filter.addEventListener("input", draw); onlySens.addEventListener("change", draw);
    draw();
  }

  function csvCell(s) { s = String(s == null ? "" : s); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function download(name, content, type) {
    var a = el("a", { href: URL.createObjectURL(new Blob([content], { type: type })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function baseName() { return state.fileName.replace(/\.[^.]+$/, ""); }
  function downloadParametersCsv() {
    var lines = [["category", "class", "group", "name", "value", "unit", "temperature_ph", "description", "minimum", "maximum", "sensitivity", "used_in"].join(";")];
    sortVars(byKind("constant")).forEach(function (v) {
      var i = info(v.name);
      lines.push([i.categoryLabel, i.classLabel, i.group, v.name, v.value, v.unit, tpBadges(v.name).textContent, v.description, v.min, v.max, v.sens ? "active" : "inactive", usersOf(v.name).join(", ")].map(csvCell).join(";"));
    });
    download(baseName() + "_parameters.csv", "﻿" + lines.join("\r\n") + "\r\n", "text/csv;charset=utf-8");
  }

  // ---------------------------------------------------------- variables

  function renderVariables() {
    var p = clear($("#panel-variables"));
    p.appendChild(el("h2", { text: "Variables (formula, state and program variables)" }));
    p.appendChild(el("p", { cls: "muted", text: "Same categories and order as the parameters. Constant variables are in the tab Parameters." }));
    if (state.edit) {
      p.appendChild(addForm("New formula variable", [{ key: "name", label: "name", width: "10em" }, { key: "expression", label: "expression", width: "26em" },
        { key: "unit", label: "unit", width: "8em" }, { key: "description", label: "description", width: "18em" }],
        function (v) { applyOp({ op: "add", kind: "formula", name: v.name, expression: v.expression, unit: v.unit, description: v.description }); }));
      p.appendChild(addForm("New state variable (dynamic volume state variable)", [{ key: "name", label: "name", width: "10em" },
        { key: "unit", label: "unit", width: "8em" }, { key: "description", label: "description", width: "22em" }],
        function (v) { applyOp({ op: "add", kind: "state", name: v.name, unit: v.unit, description: v.description }); }));
    }
    var vars = sortVars(state.model.variables.filter(function (v) { return v.kind !== "constant"; }));
    var vhead = ["Name", "Type", "Class", "Group", "T / pH / I", "Expression / reference", "Unit", "Description", "Used in / changed by"];
    if (state.edit) vhead.push("");
    p.appendChild(groupedTable(vhead, vars, function (v) {
      var i = info(v.name), what, use;
      function set(field) { return function (val) { return applyOp({ op: "set", kind: "variable", name: v.name, field: field, value: val }); }; }
      if (v.kind === "formula") { what = editable(v.expression, set("expression"), { mono: true }); use = usersOf(v.name).join(", ") || (state.graph.inPlots[v.name] ? "plots only" : "–"); }
      else if (v.kind === "state") {
        what = v.stateType;
        use = state.model.processes.filter(function (pr) { return (pr.stoichiometry || []).some(function (s) { return s.variable === v.name; }); }).map(function (pr) { return pr.name; }).join(", ") || "–";
      } else if (v.kind === "program") { what = v.reference; use = usersOf(v.name).join(", ") || "–"; }
      else { what = v.raw.slice(2).join(" | "); use = ""; }
      var editableKind = v.kind === "formula" || v.kind === "state";
      var row = [nameLink(v.name), v.kind, classText(v.name), i.group || "–", tpBadges(v.name), what,
        editableKind ? editable(v.unit, set("unit")) : v.unit, editableKind || v.kind === "program" ? editable(v.description, set("description")) : v.description, use];
      if (state.edit) row.push(editableKind ? actionButtons([renameButton(v.name), deleteButton("variable", v.name)]) : "");
      return row;
    }));
  }

  // ---------------------------------------------------------- processes

  function renderProcesses() {
    var p = clear($("#panel-processes")), m = state.model;
    p.appendChild(el("h2", { text: "Processes – stoichiometric matrix" }));
    p.appendChild(el("p", { cls: "muted", text: "Rows: processes; columns: state variables; cells: stoichiometric coefficients (red = consumed, green = produced); last column: rate." +
      (state.edit ? " Edit mode: click a cell to change, add or (empty) remove a coefficient." : "") }));
    if (state.edit) {
      p.appendChild(addForm("New dynamic process", [{ key: "name", label: "name", width: "12em" }, { key: "rate", label: "rate expression", width: "30em" },
        { key: "description", label: "description", width: "18em" }],
        function (v) { applyOp({ op: "add", kind: "process", name: v.name, rate: v.rate, description: v.description }); }));
    }
    var cols = [];
    m.processes.forEach(function (pr) { (pr.stoichiometry || []).forEach(function (s) { if (cols.indexOf(s.variable) < 0) cols.push(s.variable); }); });
    (state.extraCols || []).forEach(function (v) { if (cols.indexOf(v) < 0 && stateNames().indexOf(v) >= 0) cols.push(v); });
    var order = [];
    m.compartments.forEach(function (c) { c.variables.forEach(function (v) { if (cols.indexOf(v) >= 0 && order.indexOf(v) < 0) order.push(v); }); });
    cols.forEach(function (v) { if (order.indexOf(v) < 0) order.push(v); });
    if (state.edit) {
      var free = stateNames().filter(function (v) { return order.indexOf(v) < 0; });
      if (free.length) {
        var sel = el("select");
        free.forEach(function (v) { sel.appendChild(el("option", { value: v, text: v })); });
        p.appendChild(el("div", { cls: "addform" }, [el("b", { text: "Add a column for: " }), sel,
          el("button", { text: "Add column", onclick: function () { state.extraCols = (state.extraCols || []).concat([sel.value]); renderProcesses(); } })]));
      }
    }
    var t = el("table", { cls: "data matrix" });
    t.appendChild(el("thead", null, [el("tr", null, [el("th", { text: "Process" })].concat(order.map(function (v) { return el("th", { cls: "vert" }, [el("span", { text: v })]); }))
      .concat([el("th", { text: "Rate" })]).concat(state.edit ? [el("th")] : []))]));
    var tb = el("tbody");
    m.processes.forEach(function (pr) {
      var tr = el("tr");
      tr.appendChild(el("td", { title: pr.description }, [nameLink(pr.name)]));
      order.forEach(function (v) {
        var s = (pr.stoichiometry || []).filter(function (x) { return x.variable === v; })[0];
        var commit = function (val) { return applyOp({ op: "stoich", process: pr.name, variable: v, coefficient: val }); };
        if (state.edit && pr.kind === "dynamic") tr.appendChild(el("td", { cls: "coef " + (s ? stoichSign(s.coefficient) : "") }, [editable(s ? s.coefficient : "", commit, { mono: true })]));
        else tr.appendChild(s ? el("td", { cls: "coef " + stoichSign(s.coefficient), text: s.coefficient }) : el("td"));
      });
      tr.appendChild(el("td", null, [state.edit && pr.kind === "dynamic" ?
        editable(pr.rate || "", function (val) { return applyOp({ op: "set", kind: "process", name: pr.name, field: "rate", value: val }); }, { mono: true }) : code(pr.rate || "")]));
      if (state.edit) tr.appendChild(el("td", null, [actionButtons([deleteButton("process", pr.name)])]));
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    p.appendChild(el("div", { cls: "scroll-x" }, [t]));
    p.appendChild(el("h3", { text: "Descriptions" }));
    p.appendChild(table(["Process", "Description", "Active in"], m.processes.map(function (pr) {
      return [pr.name, editable(pr.description, function (val) { return applyOp({ op: "set", kind: "process", name: pr.name, field: "description", value: val }); }),
        m.compartments.filter(function (c) { return c.processes.indexOf(pr.name) >= 0; }).map(function (c) { return c.name; }).join(", ") || "–"];
    })));
  }

  // ------------------------------------------------------- compartments

  function renderCompartments() {
    var p = clear($("#panel-compartments")), m = state.model;
    p.appendChild(el("h2", { text: "Compartments" }));
    if (state.edit) {
      p.appendChild(addForm("New mixed reactor", [{ key: "name", label: "name", width: "12em" }, { key: "volume", label: "volume", width: "8em" },
        { key: "inflow", label: "inflow (0)", width: "8em" }, { key: "description", label: "description", width: "18em" }],
        function (v) { applyOp({ op: "add", kind: "mixcomp", name: v.name, volume: v.volume, inflow: v.inflow, description: v.description }); }));
      p.appendChild(addForm("New biofilm reactor (unconfined, rigid matrix, liquid pores)", [{ key: "name", label: "name", width: "12em" },
        { key: "volume", label: "bulk volume", width: "7em" }, { key: "surface", label: "film surface", width: "7em" }, { key: "gridPoints", label: "grid points (10)", width: "7em" },
        { key: "inflow", label: "inflow (0)", width: "6em" }, { key: "detach", label: "detachment velocity (0)", width: "10em" }, { key: "description", label: "description", width: "14em" }],
        function (v) { applyOp({ op: "add", kind: "filmcomp", name: v.name, volume: v.volume, surface: v.surface, gridPoints: v.gridPoints || "10", inflow: v.inflow, detach: v.detach, description: v.description }); }));
    }
    m.compartments.forEach(function (c) {
      var title = el("h3", { text: c.name + " – " + (c.kind === "biofilm" ? "Biofilm Reactor Compartment" : c.kind === "mixed" ? "Mixed Reactor Compartment" : c.tag) + " " });
      if (state.edit) title.appendChild(actionButtons([deleteButton("compartment", c.name)]));
      p.appendChild(title);
      function set(field) { return function (val) { return applyOp({ op: "set", kind: "compartment", name: c.name, field: field, value: val }); }; }
      p.appendChild(el("p", null, [editable(c.description, set("description"))]));
      if (c.kind !== "biofilm" && c.kind !== "mixed") { p.appendChild(el("pre", { text: JSON.stringify(c.raw, null, 1) })); return; }
      var settings = [["Compartment index", editable(c.index, set("index"))]];
      if (state.edit) {
        var vbox = el("div", { cls: "checklist" });
        stateNames().forEach(function (v) {
          var cb = el("input", { type: "checkbox" });
          cb.checked = c.variables.indexOf(v) >= 0;
          cb.addEventListener("change", function () {
            applyOp({ op: "active", compartment: c.name, list: "variables", name: v, on: cb.checked, particulate: /^X/.test(v) });
          });
          vbox.appendChild(el("label", null, [cb, document.createTextNode(" " + v)]));
        });
        var pbox = el("div", { cls: "checklist" });
        m.processes.forEach(function (pr) {
          var cb = el("input", { type: "checkbox" });
          cb.checked = c.processes.indexOf(pr.name) >= 0;
          cb.addEventListener("change", function () { applyOp({ op: "active", compartment: c.name, list: "processes", name: pr.name, on: cb.checked }); });
          pbox.appendChild(el("label", null, [cb, document.createTextNode(" " + pr.name)]));
        });
        settings.push(["Active variables", vbox], ["Active processes", pbox]);
      } else settings.push(["Active variables", c.variables.join(", ")], ["Active processes", c.processes.join(", ")]);
      settings.push(["Inflow", editable(c.inflow, set("inflow"), { mono: true })]);
      if (c.kind === "mixed") settings.push(["Volume", editable(c.volume, set("volume"), { mono: true })]);
      if (c.kind === "biofilm") settings = settings.concat([
        ["Reactor type", c.confined === "FALSE" ? "unconfined" : "confined (not verified)"],
        [c.confined === "FALSE" ? "Bulk volume" : "Volume (not verified)", c.confined === "FALSE" ? editable(c.volume1, set("volume1"), { mono: true }) : c.volume1],
        ["Pore volume", c.flag15 === "FALSE" ? "liquid phase only" : c.flag15 + " (not verified)"],
        ["Biofilm matrix", c.flag16 === "FALSE" ? "rigid" : c.flag16 + " (not verified)"],
        ["Detachment velocity", editable(c.detach, set("detach"), { mono: true })], ["Film surface", editable(c.surface, set("surface"), { mono: true })],
        ["Rate of epsFl", editable(c.rateEpsFl, set("rateEpsFl"), { mono: true })],
        ["Grid points", el("span", null, [editable(c.gridPoints, set("gridPoints")), document.createTextNode(c.highRes === "FALSE" ? " (low resolution)" : " (high resolution)")])]]);
      if (state.edit && c.kind === "biofilm") p.appendChild(el("p", { cls: "muted", text: "Activating a variable adds it as particulate (names starting with X) with density 1, otherwise as dissolved with resistance and diffusivity 0 – set the values below." }));
      p.appendChild(table(["Setting", "Value"], settings, { cls: "small" }));
      var zones = c.kind === "biofilm" ? [["0", "Bulk Volume"], ["1", "Biofilm Matrix"]] : [["0", "Bulk Volume"]];
      if (c.inits.length || state.edit) {
        p.appendChild(el("h4", { text: "Initial conditions" }));
        p.appendChild(table(["Variable", "Zone", "Initial condition"], c.inits.map(function (i) {
          return [i.variable, AquCore.zoneName(m, c.name, i.zone), editable(i.value, function (val) { return applyOp({ op: "init", compartment: c.name, variable: i.variable, zone: i.zone, value: val }); }, { mono: true })];
        }), { cls: "small" }));
        if (state.edit) p.appendChild(addForm("Initial condition", [{ key: "variable", label: "variable", options: ["L_f"].concat(c.variables) },
          { key: "zone", label: "zone", options: zones.map(function (z) { return z[0] + " " + z[1]; }) }, { key: "value", label: "value or expression", width: "20em" }],
          function (v) { applyOp({ op: "init", compartment: c.name, variable: v.variable, zone: v.zone.split(" ")[0], value: v.value }); }));
      }
      if (c.loadings.length || state.edit) {
        p.appendChild(el("h4", { text: "Loadings" }));
        p.appendChild(table(["Variable", "Loading"], c.loadings.map(function (l) {
          return [l.variable, editable(l.value, function (val) { return applyOp({ op: "loading", compartment: c.name, variable: l.variable, value: val }); }, { mono: true })];
        }), { cls: "small" }));
        if (state.edit) p.appendChild(addForm("Loading", [{ key: "variable", label: "variable", options: c.variables }, { key: "value", label: "loading expression", width: "24em" }],
          function (v) { applyOp({ op: "loading", compartment: c.name, variable: v.variable, value: v.value }); }));
      }
      if (c.kind === "biofilm") {
        function prop(table, x, field) {
          return editable(x[field], function (val) { return applyOp({ op: "filmprop", compartment: c.name, table: table, variable: x.variable, field: field, value: val }); }, { mono: true });
        }
        p.appendChild(el("h4", { text: "Particulate variables" }));
        p.appendChild(table(["Variable", "Density", "Surf. att.", "Surf. det.", "Vol. att.", "Vol. det.", "Layer resist.", "Pore diff.", "Matrix diff."],
          c.particulate.map(function (x) {
            return [x.variable].concat(["density", "surfAtt", "surfDet", "volAtt", "volDet", "layerResist", "poreDiff", "matrixDiff"].map(function (f) { return prop("particulate", x, f); }));
          }), { cls: "small" }));
        p.appendChild(el("h4", { text: "Dissolved variables" }));
        p.appendChild(table(["Variable", "Layer resistance", "Pore diffusivity"], c.dissolved.map(function (x) {
          return [x.variable, prop("dissolved", x, "layerResist"), prop("dissolved", x, "poreDiff")];
        }), { cls: "small" }));
      }
    });
    if (m.links.length || state.edit) {
      p.appendChild(el("h2", { text: "Links" }));
      if (state.edit && m.compartments.length) {
        var compOpts = [];
        m.compartments.forEach(function (c) {
          compOpts.push(c.name + " / 0 Bulk Volume");
          if (c.kind === "biofilm") compOpts.push(c.name + " / 1 Biofilm Base");
        });
        p.appendChild(addForm("New diffusive link", [{ key: "name", label: "name", width: "10em" }, { key: "from", label: "from", options: compOpts },
          { key: "to", label: "to", options: compOpts }, { key: "description", label: "description", width: "16em" }],
          function (v) {
            var a = v.from.split(" / "), b = v.to.split(" / ");
            applyOp({ op: "add", kind: "difflink", name: v.name, comp1: a[0], conn1: a[1].split(" ")[0], comp2: b[0], conn2: b[1].split(" ")[0], description: v.description });
          }));
      }
      m.links.forEach(function (l) {
        var title = el("h3", { text: l.name + (l.kind === "diffusive" ? " – Diffusive Link " : " – " + l.tag + " ") });
        if (state.edit) title.appendChild(actionButtons([deleteButton("link", l.name)]));
        p.appendChild(title);
        if (l.description) p.appendChild(el("p", { text: l.description }));
        if (l.kind !== "diffusive") { p.appendChild(el("pre", { text: JSON.stringify(l.raw, null, 1) })); return; }
        p.appendChild(table(["From", "To"], [[l.comp1 + " (" + AquCore.zoneName(m, l.comp1, l.conn1, "link") + ")", l.comp2 + " (" + AquCore.zoneName(m, l.comp2, l.conn2, "link") + ")"]], { cls: "small" }));
        p.appendChild(table(["Variable", "Exchange coefficient", "Conversion factor"], l.exchange.map(function (x) {
          return [x.variable,
            editable(x.coefficient, function (val) { return applyOp({ op: "exchange", link: l.name, variable: x.variable, coefficient: val, conversion: x.conversion }); }, { mono: true }),
            editable(x.conversion, function (val) { return applyOp({ op: "exchange", link: l.name, variable: x.variable, coefficient: x.coefficient, conversion: val }); }, { mono: true })];
        }), { cls: "small" }));
        if (state.edit) p.appendChild(addForm("Exchange", [{ key: "variable", label: "variable", options: stateNames() }, { key: "coefficient", label: "exchange coefficient", width: "14em" },
          { key: "conversion", label: "conversion factor (1)", width: "10em" }],
          function (v) { applyOp({ op: "exchange", link: l.name, variable: v.variable, coefficient: v.coefficient, conversion: v.conversion || "1" }); }));
      });
    }
    // calculations
    p.appendChild(el("h2", { text: "Calculations" }));
    if (state.edit) p.appendChild(addForm("New calculation", [{ key: "name", label: "name", width: "10em" }, { key: "number", label: "calc. number (0)", width: "8em" },
      { key: "initialTime", label: "initial time (0)", width: "8em" }, { key: "stepSize", label: "step size", width: "6em" }, { key: "steps", label: "number of steps", width: "8em" },
      { key: "description", label: "description", width: "14em" }],
      function (v) { applyOp({ op: "add", kind: "calc", name: v.name, number: v.number || "0", initialTime: v.initialTime || "0", stepSize: v.stepSize, steps: v.steps, description: v.description }); }));
    p.appendChild(table(["Name", "Description", "Calc. number", "Initial time", "Steps (size × number)", "Simulation", "Sensitivity", ""], m.calculations.map(function (c) {
      function set(field) { return function (val) { return applyOp({ op: "set", kind: "calc", name: c.name, field: field, value: val }); }; }
      var stepsText = c.steps.map(function (st) { return st.size + "×" + st.number; }).join("; ");
      return [c.name, editable(c.description, set("description")), editable(c.number, set("number")), editable(c.initialTime, set("initialTime")),
        editable(stepsText, function (val) {
          var steps = val.split(";").map(function (x) { return x.split(/[×x*]/).map(function (y) { return y.trim(); }); });
          return applyOp({ op: "steps", calc: c.name, steps: steps });
        }, { mono: true }),
        editFlag(c.simActive === "TRUE", function (on) { applyOp({ op: "set", kind: "calc", name: c.name, field: "simActive", value: on }); }),
        editFlag(c.sensActive === "TRUE", function (on) { applyOp({ op: "set", kind: "calc", name: c.name, field: "sensActive", value: on }); }),
        state.edit ? actionButtons([deleteButton("calc", c.name)]) : ""];
    }), { cls: "small" }));
  }

  // --------------------------------------------------------------- changes

  function latin1Bytes(text) {
    var bytes = new Uint8Array(text.length), bad = [];
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c > 255) { bad.push(text[i]); c = 63; }
      bytes[i] = c;
    }
    return { bytes: bytes, bad: bad };
  }
  function changeLog() {
    var lines = ["Changes made with the AQUASIM model viewer (tools/model_viewer.html)",
      "Source file: " + state.fileName, "Date: " + new Date().toISOString().slice(0, 19).replace("T", " "), ""];
    state.history.forEach(function (h, i) { lines.push((i + 1) + ". " + h.label); });
    lines.push("", "To verify: load the exported file in AQUASIM, print it to a .prn file and drop that file on the viewer (tab Listing) – it must be identical.");
    return lines.join("\r\n") + "\r\n";
  }
  function renderChanges() {
    var p = clear($("#panel-changes"));
    if (!state.model) return;
    p.appendChild(el("h2", { text: "Changes and export" }));
    if (!state.edit) p.appendChild(el("p", null, [document.createTextNode("Switch on "), el("button", { text: "Edit model", onclick: function () { setEditMode(true); } }),
      document.createTextNode(" to change values, formulas, processes, compartments, links and calculations directly in the tables.")]));
    var h = state.history || [];
    p.appendChild(el("h3", { text: "Changes (" + h.length + ")" }));
    if (h.length) {
      var ol = el("ol");
      h.forEach(function (x) { ol.appendChild(el("li", { text: x.label })); });
      p.appendChild(ol);
      p.appendChild(el("div", { cls: "toolbar" }, [el("button", { text: "Undo last change", onclick: undo }),
        el("button", { text: "Download change log", onclick: function () { download(baseName() + "_changes.txt", changeLog(), "text/plain;charset=utf-8"); } })]));
    } else p.appendChild(el("p", { cls: "muted", text: "No changes yet." }));
    var v = AquCore.validate(state.model);
    p.appendChild(el("h3", { text: "Check before export" }));
    if (!v.errors.length && !v.warnings.length) p.appendChild(el("p", { cls: "ok-text", text: "No problems found." }));
    if (v.errors.length) p.appendChild(table(["Error (blocks the export)"], v.errors.map(function (e) { return [e]; }), { cls: "small errors" }));
    if (v.warnings.length) p.appendChild(table(["Warning"], v.warnings.map(function (e) { return [e]; }), { cls: "small" }));
    var nameIn = el("input", { type: "text", value: baseName().replace(/_edited$/, "") + "_edited.aqu" });
    nameIn.style.width = "26em";
    var btn = el("button", { cls: "primary", text: "Export .aqu", onclick: function () {
      var check = AquCore.validate(state.model);
      if (check.errors.length) { showError("Export blocked: " + check.errors.length + " error(s) – see Changes & export."); return; }
      var enc = latin1Bytes(state.text);
      if (enc.bad.length) { showError("These characters cannot be stored in an AQUASIM file (Latin-1): " + enc.bad.join(" ")); return; }
      download(nameIn.value || "model_edited.aqu", enc.bytes, "application/octet-stream");
    } });
    if (v.errors.length) btn.disabled = true;
    p.appendChild(el("div", { cls: "toolbar" }, [document.createTextNode("File name "), nameIn, btn]));
    p.appendChild(el("div", { cls: "box" }, [
      el("p", null, [el("b", { text: "Verify every exported file in AQUASIM: " }), document.createTextNode("open it, print it (File › Print to file, .prn) and drop the .prn on this page. The Listing tab compares it line by line with the model you edited – it must be identical. Only then is it certain that AQUASIM reads the model as you built it.")]),
      el("p", { cls: "muted", text: "Objects are written in the layouts verified against AQUASIM printouts (constants, formula and dynamic volume state variables, dynamic processes, mixed reactors, unconfined biofilm reactors with rigid matrix, diffusive links, calculations). A new model starts from the empty system of AQUASIM 2.1g." })]));
  }

  // ---------------------------------------------------- reference values

  var REL_TEXT = { equal: "same value", differs: "different value", unit: "different unit", text: "not a number", none: "not in data set" };

  // Built-in data sets: <script id="ref-builtin"> (tools/update_viewer_references.py).
  function readBuiltin() {
    var node = document.getElementById("ref-builtin"), data;
    try { data = JSON.parse(node ? node.textContent : "{}"); } catch (e) { data = {}; }
    var sets = {}, order = [];
    var cols = data.columns || [];
    (data.rows || []).forEach(function (r) {
      var o = {}; cols.forEach(function (c, k) { o[c] = r[k]; });
      if (!sets[o.dataset]) { sets[o.dataset] = {}; order.push(o.dataset); }
      if (!sets[o.dataset][o.parameter]) sets[o.dataset][o.parameter] = { value: o.value, unit: o.unit, source: o.source, locator: o.locator,
        status: o.status, temperature: o.temperature_C, symbol: o.symbol_in_source, note: o.note };
    });
    var fileOf = {};
    (data.sources || []).forEach(function (src) { src.datasets.forEach(function (d) { fileOf[d] = src; }); });
    state.builtinInfo = data;
    state.builtin = order.map(function (n) {
      var src = fileOf[n] || {};
      return { name: n, entries: sets[n], file: src.file || "", commit: src.commit || "", builtin: true, active: true };
    });
  }
  function activeRefs() { return (state.builtin || []).filter(function (d) { return d.active; }).concat(state.refs); }

  function modelCelsius() {
    var t = AquCore.modelTemperature(state.model, state.desc).filter(function (x) { return x.celsius != null; })[0];
    return t ? t.celsius : null;
  }

  function refCell(c, modelUnit, dataset, paramName) {
    if (c.relation === "none") return el("td", { cls: "ref none" });
    var e = c.entry;
    var txt = e.value + (e.unit && (c.relation === "unit" || !modelUnit) ? " " + e.unit : "");
    var td = el("td", { cls: "ref " + c.relation + (c.numericEqual ? " numeq" : "") }, [document.createTextNode(txt)]);
    if (c.relation === "differs" && c.ratio != null && isFinite(c.ratio)) td.appendChild(el("span", { cls: "ratio", text: " ×" + (1 / c.ratio).toPrecision(2) }));
    if (c.relation === "unit" && c.numericEqual) td.appendChild(el("span", { cls: "ratio", text: " (same number)" }));
    var st = String(e.status || "").toLowerCase();
    if (st && !/^approved|^geprueft|^final/.test(st)) td.appendChild(el("sup", { cls: "unchecked", text: "†" }));
    var tc = Number(String(e.temperature || "").replace(",", "."));
    var mc = modelCelsius();
    if (e.temperature !== "" && isFinite(tc)) {
      var off = mc != null && Math.abs(tc - mc) > 0.5;
      td.appendChild(el("span", { cls: "badge t" + (off ? " strong" : ""), text: tc + " °C",
        title: "Reference temperature " + tc + " °C" + (mc != null ? (off ? "; the model runs at " + mc + " °C without temperature correction of this value" : "; same as the model") : "") }));
    }
    var pi = paramName && info(paramName);
    if (pi && (pi.cls === "decay" || pi.cls === "fraction")) {
      var mb = state.desc.decayBasis.basis, rb = String(e.basis || "").toUpperCase();
      var same = rb && rb === mb;
      td.classList.add(same ? "basis-ok" : "nc");
      td.appendChild(el("span", { cls: "badge basis" + (same ? "" : " strong"), text: rb || "basis ?",
        title: same ? "Process basis " + rb + " – same as the model" :
          (rb ? "Process basis " + rb + ", model " + mb : "Process basis not given in the data set (model: " + mb + ")") +
          " – not directly comparable: decay rates on death–regeneration (DR) and endogenous-respiration (ER) basis differ by definition" }));
    }
    var theta = AquCore.referenceTheta(dataset, e);
    if (theta) td.appendChild(el("span", { cls: "badge t", text: "θ " + theta, title: "Arrhenius coefficient in this data set" }));
    td.title = [REL_TEXT[c.relation] + (c.numericEqual ? " (same number)" : ""), e.unit ? "unit: " + e.unit : "",
      e.temperature ? "temperature: " + e.temperature + " °C" : "", theta ? "theta: " + theta : "", e.symbol ? "symbol in source: " + e.symbol : "",
      e.source ? "source: " + e.source : "", e.locator ? "location: " + e.locator : "", e.status ? "status in source table: " + e.status : "",
      e.note ? "note: " + e.note : ""].filter(Boolean).join("\n");
    return td;
  }

  function renderReferences() {
    renderReferenceTables();
    structureSection($("#panel-references"));
  }
  function renderReferenceTables() {
    var p = clear($("#panel-references"));
    if (!state.builtin) readBuiltin();
    var refs = activeRefs();
    p.appendChild(el("h2", { text: "Parameters compared with reference values" }));
    p.appendChild(el("p", { cls: "muted", text: "Reference data sets built into this page (published values, see below) and any CSV files you add. Hover over a value for source, location, unit, temperature and status. † = not approved in the source – check before use." }));
    p.appendChild(temperatureBox());

    // built-in data sets
    var bi = state.builtinInfo || {};
    if ((state.builtin || []).length) {
      p.appendChild(el("h3", { text: "Built-in data sets" }));
      p.appendChild(el("p", { cls: "muted", text: "Taken from " + (bi.repository || "the built-in data") + (bi.generated ? " on " + bi.generated : "") +
        ". Published values only, each checked against the publication; source, table and page in the tooltip." }));
      p.appendChild(table(["Show", "Data set", "Values", "File", "Commit"], state.builtin.map(function (d) {
        var cb = el("input", { type: "checkbox" });
        cb.checked = d.active;
        cb.addEventListener("change", function () { d.active = cb.checked; renderReferences(); });
        return [cb, d.name, Object.keys(d.entries).length, d.file, d.commit];
      }), { cls: "small" }));
    }
    var input = el("input", { type: "file", accept: ".csv,.txt", multiple: "multiple" });
    input.addEventListener("change", function () { Array.prototype.forEach.call(input.files, loadReferences); input.value = ""; });
    var minput = el("input", { type: "file", accept: ".aqu" });
    minput.addEventListener("change", function () { Array.prototype.forEach.call(minput.files, loadComparisonModel); minput.value = ""; });
    p.appendChild(el("div", { cls: "toolbar" }, [el("label", { cls: "filebtn" }, [document.createTextNode("Add reference CSV … "), input]),
      el("label", { cls: "filebtn" }, [document.createTextNode("Add model (.aqu) for comparison … "), minput]),
      el("span", { cls: "muted", text: "CSV layouts: see docs/model_viewer.md. A comparison model contributes its constants and compartment settings as a data set; its structure is compared below." })]));
    if (!refs.length) { p.appendChild(el("p", { text: "No data set selected." })); return; }

    var cmp = AquCore.compareReferences(state.model, refs);
    p.appendChild(el("h3", { text: "Summary" }));
    p.appendChild(table(["Data set", "Values", "Compared with model", "Same", "Different", "Different unit", "Names not in model", ""],
      cmp.summary.map(function (s, k) {
        var d = refs[k];
        return [s.dataset + (d.builtin ? "" : " (added)"), s.entries, s.matched, s.equal, s.differs, s.unit,
          s.notInModel.length ? el("details", null, [el("summary", { text: s.notInModel.length + " names" }), el("span", { cls: "small-text", text: s.notInModel.join(", ") })]) : "–",
          d.builtin ? "" : el("button", { text: "Remove", onclick: function () { state.refs.splice(state.refs.indexOf(d), 1); renderReferences(); } })];
      }), { cls: "small" }));
    var sel = el("select");
    [["all", "all parameters"], ["matched", "only parameters with reference values"], ["differs", "only where a reference differs"], ["unmatched", "only parameters without any reference value"]]
      .forEach(function (o) { var opt = el("option", { value: o[0], text: o[1] }); if (o[0] === state.refFilter) opt.selected = true; sel.appendChild(opt); });
    sel.addEventListener("change", function () { state.refFilter = sel.value; renderReferences(); });
    p.appendChild(el("div", { cls: "toolbar" }, [document.createTextNode("Show "), sel,
      el("button", { text: "Download comparison (CSV)", onclick: function () { downloadComparison(cmp, refs); } })]));
    var legend = el("div", { cls: "legend" });
    [["equal", "same value as in the model"], ["differs", "different value (×factor = reference / model)"], ["unit", "different unit – not compared"], ["text", "not a number"]].forEach(function (k) {
      legend.appendChild(el("span", null, [el("i", { cls: "sw ref " + k[0] }), document.createTextNode(k[1])]));
    });
    legend.appendChild(el("span", null, [el("span", { cls: "badge t strong", text: "20 °C" }), document.createTextNode(" reference temperature differs from the model")]));
    legend.appendChild(el("span", null, [el("span", { cls: "badge t", text: "θ" }), document.createTextNode(" Arrhenius coefficient")]));
    legend.appendChild(el("span", null, [el("span", { cls: "badge basis strong", text: "basis ?" }), document.createTextNode(" decay/fraction: process basis (DR/ER) missing or different – not directly comparable; model: " + state.desc.decayBasis.basis)]));
    legend.appendChild(el("span", null, [el("span", { cls: "badge inert", text: "I" }), document.createTextNode(" relevant for the inert fraction")]));
    legend.appendChild(el("span", { text: "† not approved in the source" }));
    p.appendChild(legend);

    function keep(r) {
      var any = r.cells.some(function (c) { return c.relation !== "none"; });
      if (state.refFilter === "matched") return any;
      if (state.refFilter === "unmatched") return !any;
      if (state.refFilter === "differs") return r.cells.some(function (c) { return c.relation === "differs" || c.relation === "unit"; });
      return true;
    }
    var head = ["Parameter", "Model", "Unit", "T / pH / I"].concat(refs.map(function (d) { return d.name; })).concat(["Same value in"]);
    var byName = {};
    cmp.parameters.forEach(function (r) { byName[r.name] = r; });
    var vars = sortVars(byKind("constant")).filter(function (v) { return keep(byName[v.name]); });
    p.appendChild(el("h3", { text: "Parameters (constant variables)" }));
    p.appendChild(el("div", { cls: "scroll-x" }, [groupedTable(head, vars, function (v) {
      var r = byName[v.name];
      return [nameLink(v.name), el("td", { cls: "num", text: r.value }), r.unit, tpBadges(v.name)]
        .concat(r.cells.map(function (c, k) { return refCell(c, r.unit, refs[k], v.name); }))
        .concat([r.equalIn.join(", ") || "–"]);
    }, { cls: "refs" })]));
    var settings = cmp.settings.filter(keep);
    if (settings.length) {
      p.appendChild(el("h3", { text: "Compartment settings" }));
      var st = table(["Setting", "Compartment", "Model"].concat(refs.map(function (d) { return d.name; })).concat(["Same value in"]), [], { cls: "refs" });
      p.appendChild(el("div", { cls: "scroll-x" }, [st]));
      var tb = st.querySelector("tbody");
      settings.forEach(function (r) {
        var tr = el("tr");
        tr.appendChild(el("td", { text: r.label, title: r.name }));
        tr.appendChild(el("td", { text: r.compartment }));
        tr.appendChild(el("td", null, [document.createTextNode(r.value + (r.unit ? " " + r.unit : "")), r.via ? el("span", { cls: "muted", text: " (" + r.via + ")" }) : null]));
        r.cells.forEach(function (c, k) { tr.appendChild(refCell(c, r.unit, refs[k])); });
        tr.appendChild(el("td", { text: r.equalIn.join(", ") || "–" }));
        tb.appendChild(tr);
      });
    }
    p.appendChild(el("p", { cls: "muted", text: "Values are compared as numbers and never converted; units are compared by their parts. A same value does not mean the same origin, and a different temperature or basis can make equal numbers mean different things." }));
  }

  function downloadComparison(cmp, refs) {
    var head = ["category", "class", "parameter", "compartment", "model_value", "model_unit", "temperature_ph"];
    refs.forEach(function (d) { head.push(d.name + "_value", d.name + "_unit", d.name + "_relation", d.name + "_temperature_C", d.name + "_source", d.name + "_locator", d.name + "_status"); });
    head.push("same_value_in");
    var lines = [head.map(csvCell).join(";")];
    var byName = {};
    cmp.parameters.forEach(function (r) { byName[r.name] = r; });
    var rows = sortVars(byKind("constant")).map(function (v) { return byName[v.name]; }).concat(cmp.settings);
    rows.forEach(function (r) {
      var i = info(r.name);
      var row = [i ? i.categoryLabel : "Compartment settings", i ? i.classLabel : r.label, r.name, r.compartment || "", r.value, r.unit, i ? tpBadges(r.name).textContent : ""];
      r.cells.forEach(function (c) {
        var e = c.entry || {};
        row.push(e.value || "", e.unit || "", c.relation, e.temperature || "", e.source || "", e.locator || "", e.status || "");
      });
      row.push(r.equalIn.join(", "));
      lines.push(row.map(csvCell).join(";"));
    });
    download(baseName() + "_reference_comparison.csv", "﻿" + lines.join("\r\n") + "\r\n", "text/csv;charset=utf-8");
  }

  // ------------------------------------------------------------- listing

  function renderListing() {
    var p = clear($("#panel-listing"));
    state.listing = AquCore.listing(state.model, "(generated by the model viewer)");
    p.appendChild(el("h2", { text: "Listing in the layout of AQUASIM's printout (.prn)" }));
    p.appendChild(el("p", { cls: "muted", text: "Generated from the model file. Drop the printout AQUASIM made of the same model (File › Print to file, .prn) on this page to compare line by line. Parts marked [not verified] have not yet been compared with a printout." }));
    var input = el("input", { type: "file", accept: ".prn,.txt" });
    input.addEventListener("change", function () { if (input.files[0]) loadFile(input.files[0]); });
    p.appendChild(el("div", { cls: "toolbar" }, [
      el("button", { text: "Download listing", onclick: function () { download(baseName() + "_listing.txt", state.listing.replace(/\n/g, "\r\n") + "\r\n", "text/plain;charset=iso-8859-1"); } }),
      el("label", { cls: "filebtn" }, [document.createTextNode("Compare with a .prn … "), input])]));
    p.appendChild(el("div", { id: "compare-result" }));
    p.appendChild(el("pre", { cls: "listing", text: state.listing }));
  }

  function compareWith(text, name) {
    var r = AquCore.compareListing(state.listing, text);
    var box = clear($("#compare-result"));
    box.className = r.equal ? "ok" : "bad";
    box.appendChild(el("p", null, [el("b", { text: r.equal ? "Identical: " : "Differences: " }),
      document.createTextNode(r.equal ? "the generated listing matches " + name + " line by line (" + r.linesAquasim + " lines; the date line is ignored)."
        : r.diffs.length + " of " + Math.max(r.linesViewer, r.linesAquasim) + " lines differ from " + name + ".")]));
    if (!r.equal) {
      box.appendChild(table(["Line", "Viewer", "AQUASIM printout"], r.diffs.slice(0, 200).map(function (d) {
        return [d.line, code(d.viewer == null ? "(missing)" : d.viewer), code(d.aquasim == null ? "(missing)" : d.aquasim)];
      }), { cls: "small" }));
      if (r.diffs.length > 200) box.appendChild(el("p", { cls: "muted", text: "First 200 differences shown." }));
    }
  }

  // --------------------------------------------------------------- checks

  function renderChecks() {
    var p = clear($("#panel-checks"));
    var list = AquCore.checks(state.model, state.graph);
    p.appendChild(el("h2", { text: "Checks" }));
    p.appendChild(el("p", { cls: "muted", text: "Hints for reviewing the model structure, sorted like the parameters and variables. They say nothing about whether the model or its values are right." }));
    var byVar = list.filter(function (c) { return c.subject && info(c.subject); });
    var rest = list.filter(function (c) { return !(c.subject && info(c.subject)); });
    var order = AquCore.variableOrder(state.desc);
    byVar.sort(function (a, b) { return order(a.subject, b.subject); });
    var t = groupedTable(["Kind", "Variable", "Finding"], byVar.map(function (c) { return { name: c.subject, check: c }; }), function (r) {
      return [el("span", { cls: "lvl " + r.check.level, text: r.check.level }), nameLink(r.name), r.check.text];
    });
    p.appendChild(t);
    if (rest.length) {
      p.appendChild(el("h3", { text: "Processes, expressions and file" }));
      p.appendChild(table(["Kind", "Finding"], rest.map(function (c) { return [el("span", { cls: "lvl " + c.level, text: c.level }), c.text]; })));
    }
  }

  // ----------------------------------------------------------------- init

  function init() {
    buildTabs();
    readBuiltin();
    $("#edit-toggle").addEventListener("click", function () { if (state.model) setEditMode(!state.edit); });
    $("#new-model").addEventListener("click", function () {
      if (state.history && state.history.length && !window.confirm("Discard the " + state.history.length + " unsaved change(s)?")) return;
      openModel(AquCore.blankText(), "new_model.aqu");
      setEditMode(true);
      showTab("parameters");
    });
    var input = $("#file-input");
    input.addEventListener("change", function () { if (input.files[0]) loadFile(input.files[0]); });
    var open2 = $("#file-input-2");
    open2.addEventListener("change", function () { if (open2.files[0]) loadFile(open2.files[0]); });
    ["dragenter", "dragover"].forEach(function (ev) {
      document.addEventListener(ev, function (e) { e.preventDefault(); document.body.classList.add("dragging"); });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      document.addEventListener(ev, function (e) { e.preventDefault(); if (ev === "drop" || !e.relatedTarget) document.body.classList.remove("dragging"); });
    });
    document.addEventListener("drop", function (e) {
      var files = (e.dataTransfer && e.dataTransfer.files) || [];
      Array.prototype.forEach.call(files, function (f) { loadFile(f); });
    });
  }
  document.addEventListener("DOMContentLoaded", init);
})();
