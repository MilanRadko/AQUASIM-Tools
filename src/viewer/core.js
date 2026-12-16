// AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-15T10:00:00Z | Human review: pending
// AQUASIM model viewer – core (no DOM): read .aqu, build the dependency graph,
// write a listing in the layout of AQUASIM's "Print" (.prn), compare with a .prn.
var AquCore = (function () {
  "use strict";

  // ------------------------------------------------------------------ parsing

  function splitHeader(text) {
    var start = text.indexOf("{AQUASYS}");
    if (start < 0) throw new Error("Not an AQUASIM system file (no {AQUASYS} found).");
    var rawHeader = text.slice(0, start);
    var header = rawHeader.replace(/\r/g, "");
    var body = text.slice(start).replace(/[\r\n]/g, "");
    var eol = /\r\n/.test(text) ? "\r\n" : "\n";
    var lines = header.split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
    return { header: lines, body: body, rawHeader: rawHeader, eol: eol };
  }

  // A group is "{...}". Its content is either plain text (a leaf, returned as
  // string) or a sequence of groups (returned as array). "{}" is the empty string.
  function parseGroups(body) {
    var pos = 0;
    function group() {
      if (body[pos] !== "{") throw new Error("Expected '{' at position " + pos);
      pos++;
      if (body[pos] === "{") {
        var items = [];
        while (body[pos] === "{") items.push(group());
        if (body[pos] !== "}") throw new Error("Expected '}' at position " + pos);
        pos++;
        return items;
      }
      var end = body.indexOf("}", pos);
      var open = body.indexOf("{", pos);
      if (end < 0) throw new Error("Unbalanced braces.");
      if (open >= 0 && open < end) throw new Error("Mixed text and groups at position " + pos);
      var text = body.slice(pos, end);
      pos = end + 1;
      return text;
    }
    var out = [];
    while (pos < body.length && body[pos] === "{") out.push(group());
    return out;
  }

  function list(node) { return Array.isArray(node) ? node : (node === "" ? [] : [node]); }

  // [TAG, content, TAG, content, ...] -> [{tag, content}]
  function tagged(node) {
    var items = list(node), out = [];
    for (var i = 0; i + 1 < items.length; i += 2) out.push({ tag: items[i], content: items[i + 1] });
    return out;
  }

  function pairs(node, size) {
    var items = list(node), out = [];
    for (var i = 0; i + size <= items.length; i += size) out.push(items.slice(i, i + size));
    return out;
  }

  var PROGVAR_REF = {
    EPSL: "Water Fraction", LF: "Biofilm Thickness", T: "Time",
    UF: "Growth Velocity of Biofilm", Z: "Space Coordinate Z", ZONE: "Zone Index"
  };
  var STATE_TYPE = { VOL: "Dyn. Volume State Var." };

  function readVariable(tag, f, warn) {
    var v = { tag: tag, name: f[1], description: f[2] || "", unit: f[3] || "", raw: f };
    if (tag === "CONSTVAR") {
      v.kind = "constant";
      v.value = f[4]; v.stdev = f[5]; v.min = f[6]; v.max = f[7];
      v.sens = f[8] === "TRUE"; v.fit = f[9] === "TRUE";
    } else if (tag === "FORMVAR") {
      v.kind = "formula"; v.expression = f[4];
    } else if (tag === "PROGVAR") {
      v.kind = "program"; v.reference = f[4];
      if (!PROGVAR_REF[f[4]]) warn("Program variable " + f[1] + ": reference code " + f[4] + " not verified.");
    } else if (tag === "STATEVAR") {
      v.kind = "state"; v.stateType = f[4]; v.relAcc = f[5]; v.absAcc = f[6];
      if (!STATE_TYPE[f[4]]) warn("State variable " + f[1] + ": type " + f[4] + " not verified.");
    } else {
      v.kind = "other";
      warn("Variable " + f[1] + ": type " + tag + " is not interpreted by this viewer (shown raw).");
    }
    return v;
  }

  function readProcess(tag, f, warn) {
    var p = { tag: tag, name: f[1], description: f[2] || "", raw: f };
    if (tag === "DYNPROC") {
      p.kind = "dynamic"; p.rate = f[3];
      p.stoichiometry = pairs(f[4], 2).map(function (x) { return { variable: x[0], coefficient: x[1] }; });
    } else {
      p.kind = "other";
      warn("Process " + f[1] + ": type " + tag + " is not interpreted by this viewer (shown raw).");
    }
    return p;
  }

  function readInits(node) {
    return pairs(node, 3).map(function (x) { return { zone: x[0], variable: x[1], value: x[2] }; });
  }
  function readLoadings(node) {
    return pairs(node, 2).map(function (x) { return { variable: x[0], value: x[1] }; });
  }

  function readCompartment(tag, f, warn) {
    var c = { tag: tag, name: f[1], description: f[2] || "", index: f[3], raw: f,
              variables: list(f[4]), processes: list(f[5]) };
    if (tag === "FILMCOMP") {
      c.kind = "biofilm";
      c.flag6 = f[6]; c.inflow = f[7];
      c.loadings = readLoadings(f[8]);
      c.inits = readInits(f[9]);
      c.particulate = pairs(f[10], 9).map(function (x) {
        return { variable: x[0], density: x[1], surfAtt: x[2], surfDet: x[3], volAtt: x[4],
                 volDet: x[5], layerResist: x[6], poreDiff: x[7], matrixDiff: x[8] };
      });
      c.dissolved = pairs(f[11], 3).map(function (x) {
        return { variable: x[0], layerResist: x[1], poreDiff: x[2] };
      });
      c.confined = f[12]; c.volume1 = f[13]; c.volume2 = f[14];
      c.flag15 = f[15]; c.flag16 = f[16]; c.flag17 = f[17];
      c.detach = f[18]; c.surface = f[19]; c.rateEpsFl = f[20];
      c.gridPoints = f[21]; c.highRes = f[22];
      c.accuracies = f.slice(23, 31);
      if (f.length !== 31) warn("Compartment " + c.name + ": " + f.length + " fields, layout verified for 31.");
      if (c.confined !== "FALSE") warn("Compartment " + c.name + ": confined reactor – listing labels for this case are not verified.");
      if (c.flag15 !== "FALSE" || c.flag16 !== "FALSE")
        warn("Compartment " + c.name + ": pore volume / matrix settings differ from the verified case.");
    } else if (tag === "MIXCOMP") {
      c.kind = "mixed";
      c.flag6 = f[6]; c.inflow = f[7];
      c.loadings = readLoadings(f[8]);
      c.inits = readInits(f[9]);
      c.flag10 = f[10]; c.volume = f[11]; c.field12 = f[12];
      c.accuracies = f.slice(13, 17);
      if (f.length !== 17) warn("Compartment " + c.name + ": " + f.length + " fields, layout verified for 17.");
    } else {
      c.kind = "other";
      warn("Compartment " + f[1] + ": type " + tag + " is not interpreted by this viewer (shown raw).");
    }
    return c;
  }

  function readLink(tag, f, warn) {
    var l = { tag: tag, name: f[1], description: f[2] || "", index: f[3], raw: f };
    if (tag === "DIFFLINK") {
      l.kind = "diffusive";
      l.comp1 = f[4]; l.conn1 = f[5]; l.comp2 = f[6]; l.conn2 = f[7];
      l.exchange = pairs(f[8], 3).map(function (x) {
        return { variable: x[0], coefficient: x[1], conversion: x[2] };
      });
    } else {
      l.kind = "other";
      warn("Link " + f[1] + ": type " + tag + " is not interpreted by this viewer (shown raw).");
    }
    return l;
  }

  function readCalc(f, warn) {
    var c = { name: f[1], description: f[2] || "", number: f[3], initialTime: f[4],
              steady: f[5], steps: pairs(f[6], 2).map(function (x) { return { size: x[0], number: x[1] }; }),
              simActive: f[7], sensActive: f[8], raw: f };
    if (c.steady !== "FALSE") warn("Calculation " + c.name + ": initial state setting not verified.");
    return c;
  }

  function readPlot(f, warn) {
    var p = { name: f[1], description: f[2] || "", title: f[3] || "", xLabel: f[4] || "",
              yLabel: f[5] || "", abscissa: f[6], raw: f };
    var curves = list(f[f.length - 1]);
    p.curves = pairs(curves, 17).map(function (x) {
      return { variable: x[0], calc: x[1], compartment: x[2], zone: x[3], at: x[4],
               relSpace: x[5] === "TRUE", type: x[6], legend: x[8] };
    });
    if (curves.length % 17) warn("Plot " + p.name + ": curve fields not a multiple of 17.");
    return p;
  }

  function readModel(text) {
    var parts = splitHeader(text);
    var top = parseGroups(parts.body);
    if (top[0] !== "AQUASYS") throw new Error("Unexpected start of file.");
    var warnings = [];
    function warn(msg) { warnings.push(msg); }
    var model = { header: parts.header, rawHeader: parts.rawHeader, eol: parts.eol, tree: top, variables: [], processes: [], compartments: [],
                  links: [], calculations: [], plots: [], options: null, numpar: null,
                  fits: [], unknownSections: [], warnings: warnings };
    tagged(top[1]).forEach(function (sec) {
      var items = tagged(sec.content);
      switch (sec.tag) {
        case "OPTIONS": model.options = list(sec.content); break;
        case "VARSYS": items.forEach(function (it) { model.variables.push(readVariable(it.tag, list(it.content), warn)); }); break;
        case "PROCSYS": items.forEach(function (it) { model.processes.push(readProcess(it.tag, list(it.content), warn)); }); break;
        case "COMPSYS": items.forEach(function (it) { model.compartments.push(readCompartment(it.tag, list(it.content), warn)); }); break;
        case "LINKSYS": items.forEach(function (it) { model.links.push(readLink(it.tag, list(it.content), warn)); }); break;
        case "CALCSYS": items.forEach(function (it) { model.calculations.push(readCalc(list(it.content), warn)); }); break;
        case "FITSYS": model.fits = items; if (items.length) warn("Parameter estimation definitions are not shown by this viewer."); break;
        case "NUMPAR": model.numpar = list(sec.content); break;
        case "PLOTSYS": items.forEach(function (it) { if (it.tag === "PLOT") model.plots.push(readPlot(list(it.content), warn)); }); break;
        case "STATESYS": model.hasStates = list(sec.content).length > 0; break;
        default: model.unknownSections.push(sec.tag); warn("Section " + sec.tag + " is not interpreted by this viewer.");
      }
    });
    return model;
  }

  // ------------------------------------------------------------ expressions

  var KEYWORDS = ["if", "then", "else", "endif", "and", "or", "not", "exp", "log", "ln", "log10",
                  "sqrt", "sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh",
                  "min", "max", "abs", "sign", "floor", "ceil", "round", "pi"];

  // Identifiers of an expression (numbers like 1e-006 are skipped).
  function identifiers(expr) {
    var out = [], s = String(expr || ""), re = /(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)/g, m;
    while ((m = re.exec(s))) if (m[2]) out.push(m[2]);
    return out;
  }

  // ------------------------------------------------------------------ graph

  // Nodes: id "var:x", "proc:x", "comp:x", "link:x". Edges carry a role.
  function buildGraph(model) {
    var vars = {};
    model.variables.forEach(function (v) { vars[v.name] = v; });
    var edges = [], unknown = {}, kw = {};
    KEYWORDS.forEach(function (k) { kw[k] = true; });
    function refs(expr, target, role, where) {
      identifiers(expr).forEach(function (id) {
        if (vars[id]) edges.push({ from: "var:" + id, to: target, role: role, where: where });
        else if (!kw[id.toLowerCase()]) (unknown[id] = unknown[id] || []).push(target + " (" + where + ")");
      });
    }
    model.variables.forEach(function (v) {
      if (v.kind === "formula") refs(v.expression, "var:" + v.name, "formula", "expression");
    });
    model.processes.forEach(function (p) {
      var id = "proc:" + p.name;
      if (p.kind !== "dynamic") return;
      refs(p.rate, id, "rate", "rate");
      p.stoichiometry.forEach(function (s) {
        refs(s.coefficient, id, "stoich-param", "coefficient of " + s.variable);
        edges.push({ from: id, to: "state:" + s.variable, role: "stoichiometry", coefficient: s.coefficient });
      });
    });
    model.compartments.forEach(function (c) {
      var id = "comp:" + c.name;
      c.processes.forEach(function (p) { edges.push({ from: "proc:" + p, to: id, role: "active-process" }); });
      c.variables.forEach(function (v) {
        if (vars[v] && vars[v].kind === "state") edges.push({ from: "state:" + v, to: id, role: "active-variable" });
        else edges.push({ from: "var:" + v, to: id, role: "active-variable" });
      });
      if (c.kind === "biofilm" || c.kind === "mixed") {
        refs(c.inflow, id, "compartment", "inflow");
        c.loadings.forEach(function (l) { refs(l.value, id, "compartment", "loading " + l.variable); });
        c.inits.forEach(function (l) { refs(l.value, id, "compartment", "initial condition " + l.variable); });
      }
      if (c.kind === "biofilm") {
        c.particulate.forEach(function (p) {
          ["density", "surfAtt", "surfDet", "volAtt", "volDet", "layerResist", "poreDiff", "matrixDiff"].forEach(function (k) {
            refs(p[k], id, "compartment", k + " " + p.variable);
          });
        });
        c.dissolved.forEach(function (d) {
          refs(d.layerResist, id, "compartment", "layer resistance " + d.variable);
          refs(d.poreDiff, id, "compartment", "pore diffusivity " + d.variable);
        });
        ["volume1", "volume2", "detach", "surface", "rateEpsFl"].forEach(function (k) { refs(c[k], id, "compartment", k); });
      }
      if (c.kind === "mixed") refs(c.volume, id, "compartment", "volume");
    });
    model.links.forEach(function (l) {
      var id = "link:" + l.name;
      if (l.kind !== "diffusive") return;
      edges.push({ from: "comp:" + l.comp1, to: id, role: "link" });
      edges.push({ from: "comp:" + l.comp2, to: id, role: "link" });
      l.exchange.forEach(function (e) {
        refs(e.coefficient, id, "link", "exchange coefficient " + e.variable);
        refs(e.conversion, id, "link", "conversion factor " + e.variable);
      });
    });
    // De-duplicate edges with the same from/to/role.
    var seen = {}, unique = [];
    edges.forEach(function (e) {
      var k = e.from + ">" + e.to + ">" + e.role + ">" + (e.coefficient || "");
      if (!seen[k]) { seen[k] = true; unique.push(e); }
    });
    // Usage of each variable (for "unused" checks).
    var used = {};
    unique.forEach(function (e) {
      var name = e.from.replace(/^(var|state):/, "");
      if (e.from.indexOf("var:") === 0 || e.from.indexOf("state:") === 0) used[name] = true;
      if (e.to.indexOf("state:") === 0) used[e.to.slice(6)] = true;
    });
    var inPlots = {};
    model.plots.forEach(function (p) { p.curves.forEach(function (c) { inPlots[c.variable] = (inPlots[c.variable] || 0) + 1; }); });
    return { edges: unique, unknownIdentifiers: unknown, used: used, inPlots: inPlots };
  }

  // Checks that help reviewing a model (no judgement on the science).
  // Each check names its subject so that lists can be sorted like the variables.
  function checks(model, graph) {
    var out = [];
    var activeProc = {}, activeVar = {};
    model.compartments.forEach(function (c) {
      c.processes.forEach(function (p) { activeProc[p] = true; });
      c.variables.forEach(function (v) { activeVar[v] = true; });
    });
    model.variables.forEach(function (v) {
      if (v.kind === "constant" && !graph.used[v.name])
        out.push({ level: "info", subject: v.name, text: "Constant " + v.name + " = " + v.value + " is not used in any expression." });
      if (v.kind === "formula" && !graph.used[v.name])
        out.push({ level: "info", subject: v.name, text: "Formula variable " + v.name + " is not used in the model" +
          (graph.inPlots[v.name] ? " (shown in plots only)." : " and not in any plot.") });
      if (v.kind === "state" && !activeVar[v.name])
        out.push({ level: "warning", subject: v.name, text: "State variable " + v.name + " is not active in any compartment." });
    });
    var desc = describe(model, graph);
    var temps = modelTemperature(model, desc);
    temps.forEach(function (t) {
      var kinetic = model.processes.filter(function (p) { return desc.processesT[p.name]; }).map(function (p) { return p.name; });
      out.push({ level: kinetic.length ? "info" : "warning", subject: t.name, topic: "temperature",
        text: "Temperature " + t.name + " = " + t.value + " " + t.unit + (t.celsius != null ? " (" + t.celsius + " °C)" : "") +
          ". Used in: " + (desc.tDependent.join(", ") || "nothing") + ". " +
          (kinetic.length ? "Process rates depending on temperature: " + kinetic.join(", ") + "."
            : "No process rate depends on temperature: kinetic parameters act as entered, whatever the temperature.") });
    });
    if (!temps.length && !desc.temperatureVars.length)
      out.push({ level: "info", subject: "", topic: "temperature", text: "The model has no temperature variable." });
    if (desc.phVars.length) {
      out.push({ level: "info", subject: desc.phVars[0], topic: "ph",
        text: "pH variable(s): " + desc.phVars.join(", ") + ". Depending on pH: " + (desc.phDependent.join(", ") || "nothing") + "." });
    } else out.push({ level: "info", subject: "", topic: "ph", text: "The model has no pH variable; no expression depends on pH." });
    model.processes.forEach(function (p) {
      if (!activeProc[p.name]) out.push({ level: "warning", subject: "proc:" + p.name, text: "Process " + p.name + " is not active in any compartment." });
    });
    Object.keys(graph.unknownIdentifiers).forEach(function (id) {
      out.push({ level: "warning", subject: "", text: "Identifier " + id + " is not a variable of the model: " + graph.unknownIdentifiers[id].join("; ") });
    });
    model.warnings.forEach(function (w) { out.push({ level: "viewer", subject: "", text: w }); });
    return out;
  }

  // ---------------------------------------------------------------- listing

  var WIDTH = 72, VALUE_COL = 37, STARS = Array(73).join("*"), DASHES = Array(73).join("-");

  function sp(n) { return Array(n + 1).join(" "); }

  function chunks(text, size) {
    var out = [];
    for (var i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
    return out;
  }

  function Entry(name) {
    this.lines = [];
    this.name = name;
    this.pending = true;
  }
  Entry.prototype.start = function (prefix) {
    // The first field of an entry carries the name in the first 15 columns.
    if (!this.pending) return prefix;
    this.pending = false;
    var head = this.name + ":";
    if (head.length <= 15) return head + sp(15 - head.length) + prefix.slice(15);
    this.lines.push(head);
    return prefix;
  };
  Entry.prototype.field = function (indent, label, value) {
    var prefix = this.start(sp(indent) + label);
    value = value == null ? "" : String(value);
    if (value === "") { this.lines.push(prefix); return this; }
    var parts = chunks(value, WIDTH - VALUE_COL);
    if (prefix.length <= VALUE_COL) this.lines.push(prefix + sp(VALUE_COL - prefix.length) + parts.shift());
    else this.lines.push(prefix);
    var self = this;
    parts.forEach(function (p) { self.lines.push(sp(VALUE_COL) + p); });
    return this;
  };
  Entry.prototype.values = function (indent, label, values) {
    var self = this;
    values.forEach(function (v, i) { self.field(indent, i === 0 ? label : "", v); });
    return this;
  };
  Entry.prototype.wrap = function (indent, text, cont) {
    var line = sp(indent) + text;
    if (line.length <= WIDTH) { this.lines.push(line); return this; }
    this.lines.push(line.slice(0, WIDTH));
    var self = this;
    chunks(line.slice(WIDTH), WIDTH - cont).forEach(function (p) { self.lines.push(sp(cont) + p); });
    return this;
  };

  function zoneName(model, compName, zone, context) {
    var c = model.compartments.filter(function (x) { return x.name === compName; })[0];
    if (zone === "0") return "Bulk Volume";
    // Zone 1 of a biofilm reactor: "Biofilm Matrix" for initial conditions and plots,
    // "Biofilm Base" as connection point of a link (AQUASIM printout, checked 2026-12-15).
    if (zone === "1" && c && c.kind === "biofilm") return context === "link" ? "Biofilm Base" : "Biofilm Matrix";
    return "Zone " + zone;
  }

  function onOff(flag) { return flag === "TRUE" ? "active" : "inactive"; }

  function upperKey(a, b) {
    var x = a.name.toUpperCase(), y = b.name.toUpperCase();
    return x < y ? -1 : x > y ? 1 : 0;
  }
  function stableSort(arr, cmp) {
    return arr.map(function (v, i) { return [v, i]; })
      .sort(function (a, b) { return cmp(a[0], b[0]) || a[1] - b[1]; })
      .map(function (p) { return p[0]; });
  }

  function variableEntry(v) {
    var e = new Entry(v.name);
    e.field(15, "Description:", v.description);
    if (v.kind === "constant") {
      e.field(15, "Type:", "Constant Variable").field(15, "Unit:", v.unit).field(15, "Value:", v.value)
        .field(15, "Standard Deviation:", v.stdev).field(15, "Minimum:", v.min).field(15, "Maximum:", v.max)
        .field(15, "Sensitivity Analysis:", onOff(v.sens ? "TRUE" : "FALSE"))
        .field(15, "Parameter Estimation:", onOff(v.fit ? "TRUE" : "FALSE"));
    } else if (v.kind === "formula") {
      e.field(15, "Type:", "Formula Variable").field(15, "Unit:", v.unit).field(15, "Expression:", v.expression);
    } else if (v.kind === "program") {
      e.field(15, "Type:", "Program Variable").field(15, "Unit:", v.unit)
        .field(15, "Reference to:", PROGVAR_REF[v.reference] || ("[" + v.reference + "]"));
    } else if (v.kind === "state") {
      e.field(15, "Type:", STATE_TYPE[v.stateType] || ("[" + v.stateType + "]")).field(15, "Unit:", v.unit)
        .field(15, "Relative Accuracy:", v.relAcc).field(15, "Absolute Accuracy:", v.absAcc);
    } else {
      e.field(15, "Type:", "[" + v.tag + " – not interpreted]").field(15, "Raw fields:", v.raw.slice(2).join(" | "));
    }
    return e.lines;
  }

  function processEntry(p) {
    var e = new Entry(p.name);
    e.field(15, "Description:", p.description);
    if (p.kind === "dynamic") {
      e.field(15, "Type:", "Dynamic Process").field(15, "Rate:", p.rate).field(15, "Stoichiometry:", "");
      e.wrap(17, "Variable : Stoichiometric Coefficient", 19);
      p.stoichiometry.forEach(function (s) { e.wrap(17, s.variable + " : " + s.coefficient, 19); });
    } else {
      e.field(15, "Type:", "[" + p.tag + " – not interpreted]").field(15, "Raw fields:", JSON.stringify(p.raw.slice(2)));
    }
    return e.lines;
  }

  function compartmentEntry(model, c) {
    var e = new Entry(c.name);
    e.field(15, "Description:", c.description);
    if (c.kind !== "biofilm" && c.kind !== "mixed") {
      e.field(15, "Type:", "[" + c.tag + " – not interpreted]").field(15, "Raw fields:", JSON.stringify(c.raw.slice(2)));
      return e.lines;
    }
    e.field(15, "Type:", c.kind === "biofilm" ? "Biofilm Reactor Compartment" : "Mixed Reactor Compartment")
      .field(15, "Compartment Index:", c.index)
      .field(15, "Active Variables:", c.variables.join(", "))
      .field(15, "Active Processes:", c.processes.join(", "))
      .field(15, "Initial Conditions:", "");
    if (c.inits.length) {
      e.wrap(17, "Variable(Zone) : Initial Condition", 19);
      c.inits.forEach(function (i) { e.wrap(17, i.variable + "(" + zoneName(model, c.name, i.zone) + ") : " + i.value, 19); });
    }
    e.field(15, "Inflow:", c.inflow).field(15, "Loadings:", "");
    if (c.loadings.length) {
      e.wrap(17, "Variable : Loading", 19);
      c.loadings.forEach(function (l) { e.wrap(17, l.variable + " : " + l.value, 19); });
    }
    if (c.kind === "mixed") {
      e.field(15, "Volume:", c.volume).field(15, "Accuracies:", "");
      ["Rel. Acc. Q:", "Abs. Acc. Q:", "Rel. Acc. V:", "Abs. Acc. V:"].forEach(function (lab, i) {
        e.field(17, lab, c.accuracies[i]);
      });
      return e.lines;
    }
    e.field(15, "Particulate Variables:", "");
    c.particulate.forEach(function (p) {
      e.wrap(17, p.variable + ":", 19);
      e.field(19, "Density:", p.density).field(19, "Surf. Att. Coeff.:", p.surfAtt)
        .field(19, "Surf. Det. Coeff.:", p.surfDet).field(19, "Vol. Att. Coeff.:", p.volAtt)
        .field(19, "Vol. Det. Coeff.:", p.volDet).field(19, "Layer Resist.:", p.layerResist)
        .field(19, "Pore Diffusivity:", p.poreDiff).field(19, "Matrix Diffusivity:", p.matrixDiff);
    });
    e.field(15, "Dissolved Variables:", "");
    c.dissolved.forEach(function (d) {
      e.wrap(17, d.variable + ":", 19);
      e.field(19, "Layer Resist.:", d.layerResist).field(19, "Pore Diffusivity:", d.poreDiff);
    });
    var unconfined = c.confined === "FALSE";
    e.field(15, "Reactor Type:", unconfined ? "unconfined" : "confined [label not verified]")
      .field(15, unconfined ? "Bulk Volume:" : "Reactor Volume [not verified]:", c.volume1);
    if (!unconfined) e.field(15, "Volume field 2 [not verified]:", c.volume2);
    e.field(15, "Pore Volume:", c.flag15 === "FALSE" ? "liquid phase only" : "[" + c.flag15 + " – not verified]")
      .field(15, "Biofilm Matrix:", c.flag16 === "FALSE" ? "rigid" : "[" + c.flag16 + " – not verified]")
      .field(15, "Detach. Velocity:", c.detach).field(15, "Film Surface:", c.surface)
      .field(15, "Rate of epsFl:", c.rateEpsFl)
      .field(15, "Num. of Grid Pts:", c.gridPoints + (c.highRes === "FALSE" ? " (low resolution)" : " (high resolution)"))
      .field(15, "Accuracies:", "");
    ["Rel. Acc. Q:", "Abs. Acc. Q:", "Rel. Acc. V:", "Abs. Acc. V:", "Rel. Acc. Z:", "Abs. Acc. Z:",
     "Rel. Acc. EPS:", "Abs. Acc. EPS:"].forEach(function (lab, i) { e.field(17, lab, c.accuracies[i]); });
    return e.lines;
  }

  function linkEntry(model, l) {
    var e = new Entry(l.name);
    e.field(15, "Description:", l.description);
    if (l.kind !== "diffusive") {
      e.field(15, "Type:", "[" + l.tag + " – not interpreted]").field(15, "Raw fields:", JSON.stringify(l.raw.slice(2)));
      return e.lines;
    }
    e.field(15, "Type:", "Diffusive Link").field(15, "Link Index:", l.index)
      .field(15, "Compartment 1:", l.comp1).field(15, "Connection 1:", zoneName(model, l.comp1, l.conn1, "link"))
      .field(15, "Compartment 2:", l.comp2).field(15, "Connection 2:", zoneName(model, l.comp2, l.conn2, "link"))
      .field(15, "Exchange Coefficients:", "");
    e.wrap(17, "Variable : Exch. Coeff., Conv. Fact. 1", 19);
    l.exchange.forEach(function (x) { e.wrap(17, x.variable + " : " + x.coefficient + ", " + x.conversion, 19); });
    return e.lines;
  }

  function calcEntry(c) {
    var e = new Entry(c.name);
    e.field(15, "Description:", c.description).field(15, "Calculation Number:", c.number)
      .field(15, "Initial Time:", c.initialTime)
      .field(15, "Initial State:", c.steady === "FALSE" ? "given, made consistent" : "[" + c.steady + " – not verified]");
    c.steps.forEach(function (s) { e.field(15, "Step Size:", s.size).field(15, "Num. Steps:", s.number); });
    var status = [];
    status.push(c.simActive === "TRUE" ? "active for simulation" : "inactive for simulation [not verified]");
    status.push(c.sensActive === "TRUE" ? "active for sensitivity analysis" : "inactive for sensitivity analysis [not verified]");
    e.values(15, "Status:", status);
    return e.lines;
  }

  function plotEntry(model, p) {
    var e = new Entry(p.name);
    e.field(15, "Description:", p.description)
      .field(15, "Abscissa:", p.abscissa === "TIME" ? "Time" : p.abscissa === "SPACE" ? "Space" : "[" + p.abscissa + "]")
      .field(15, "Title:", p.title).field(15, "Abscissa Label:", p.xLabel).field(15, "Ordinate Label:", p.yLabel)
      .field(15, "Curves:", "");
    e.wrap(17, "Type : Variable [CalcNum,Comp.,Zone,Time/Space]", 19);
    p.curves.forEach(function (c) {
      var type = c.type === "VAL" ? "Value" : "[" + c.type + "]";
      var s = type + " : " + c.variable + " [" + c.calc + "," + c.compartment + "," +
        zoneName(model, c.compartment, c.zone) + "," + c.at;
      if (c.relSpace) { e.wrap(17, s + ",", 19); e.lines.push(sp(17) + "rel.space]"); }
      else e.wrap(17, s + "]", 19);
    });
    return e.lines;
  }

  function numparLines(model) {
    var n = model.numpar || [], o = model.options || [];
    var col = 25, val = 50;
    function row(first, label, value) {
      var head = (first || "") + sp(col - (first || "").length) + label;
      return head + sp(Math.max(1, val - head.length)) + value;
    }
    var fit = { SECANT: "secant", SIMPLEX: "simplex" }[o[1]] || "[" + o[1] + "]";
    return [
      row("Numerical Parameters:", "Maximum Int. Step Size:", n[1]),
      row("", "Maximum Integrat. Order:", n[5]),
      row("", "Number of Codiagonals:", n[2]),
      row("", "Maximum Number of Steps:", n[6]),
      DASHES,
      row("", "Fit Method:", fit),
      row("", "Max. Number of Iterat.:", o[2])
    ];
  }

  function section(title, entries) {
    var lines = [STARS, title, STARS];
    entries.forEach(function (en, i) {
      if (i) lines.push(DASHES);
      lines.push.apply(lines, en);
    });
    lines.push(STARS);
    return lines;
  }

  // Listing in the layout of AQUASIM 2.1g "Print" (.prn). Verified line by line
  // against one printout (see tests); parts marked "[not verified]" are guesses.
  function listing(model, dateText) {
    var version = (model.header[0] || "AQUASIM") + " " + (model.header[1] || "");
    var out = [STARS, "", version.trim() + " - Listing of System Definition", "", STARS, "",
               "Date and time of listing:  " + (dateText || "(generated by the model viewer)"),
               "", "", "", "", ""];
    var blocks = [];
    var vars = stableSort(model.variables.slice(), upperKey);
    if (vars.length) blocks.push(section("Variables", vars.map(variableEntry)));
    if (model.processes.length) blocks.push(section("Processes", model.processes.map(processEntry)));
    if (model.compartments.length) blocks.push(section("Compartments", model.compartments.map(function (c) { return compartmentEntry(model, c); })));
    if (model.links.length) blocks.push(section("Links", model.links.map(function (l) { return linkEntry(model, l); })));
    if (model.calculations.length) blocks.push(section("Definitions of Calculations", model.calculations.map(calcEntry)));
    if (model.plots.length) blocks.push(section("Plot Definitions", model.plots.map(function (p) { return plotEntry(model, p); })));
    blocks.push(section("Calculation Parameters", [numparLines(model)]));
    blocks.forEach(function (b, i) {
      out.push.apply(out, b);
      out.push("", "", "", "", "");
    });
    out.splice(out.length - 2, 2); // the printout ends with three empty lines
    return out.join("\n");
  }

  // Compare a generated listing with an AQUASIM printout; the date line is ignored.
  function compareListing(generated, printout) {
    function norm(t) {
      return t.replace(/\r/g, "").split("\n").map(function (l) {
        return /^Date and time of listing:/.test(l) ? "Date and time of listing:" : l;
      });
    }
    var a = norm(generated), b = norm(printout);
    while (a.length && a[a.length - 1] === "") a.pop();
    while (b.length && b[b.length - 1] === "") b.pop();
    var diffs = [];
    for (var i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] !== b[i]) diffs.push({ line: i + 1, viewer: a[i], aquasim: b[i] });
    }
    return { equal: diffs.length === 0, linesViewer: a.length, linesAquasim: b.length, diffs: diffs };
  }


  // ------------------------------------------------------- reference values

  // Minimal CSV reader: quotes, ";" or "," as separator (from the header), BOM.
  function parseCsv(text) {
    text = String(text).replace(/^﻿/, "");
    var first = text.split(/\r?\n/, 1)[0];
    var sep = (first.split(";").length >= first.split(",").length) ? ";" : ",";
    var rows = [], row = [], cell = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); cell = "";
        if (row.length > 1 || row[0] !== "") rows.push(row);
        row = [];
      } else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    var head = (rows.shift() || []).map(function (h) { return h.trim(); });
    return { header: head, rows: rows.map(function (r) {
      var o = {}; head.forEach(function (h, k) { o[h] = (r[k] || "").trim(); }); return o; }) };
  }

  function entry(o) {
    return { value: o.value || "", unit: o.unit || "", source: o.source || "", locator: o.locator || "",
             status: o.status || "", temperature: o.temperature || "", symbol: o.symbol || "", note: o.note || "",
             basis: o.basis || "" };
  }

  // Reads a file with reference values. Three layouts are recognised:
  //  long:  dataset;parameter;value;unit;source;locator;status;temperature_C;symbol_in_source;note
  //  set:   parameter-set tables (model_id;...;symbol_std;...;value;unit;...)
  //  wide:  one row per parameter, one "<dataset>_wert" column per dataset (origin tables)
  // "parameter" is the name in the AQUASIM model, or "@key" for a compartment setting.
  function readReferences(text, fileName) {
    var csv = parseCsv(text), h = csv.header, sets = {}, order = [], warnings = [];
    function put(ds, param, e) {
      if (!param || e.value === "") return;
      if (!sets[ds]) { sets[ds] = {}; order.push(ds); }
      if (sets[ds][param]) warnings.push(fileName + ": " + ds + " has " + param + " more than once; first value kept.");
      else sets[ds][param] = e;
    }
    var has = function (c) { return h.indexOf(c) >= 0; };
    var format;
    if (has("dataset") && has("parameter") && has("value")) {
      format = "long";
      csv.rows.forEach(function (r) {
        put(r.dataset, r.parameter, entry({ value: r.value, unit: r.unit, source: r.source, locator: r.locator,
          status: r.status, temperature: r.temperature_C, symbol: r.symbol_in_source, note: r.note, basis: r.process_basis }));
      });
    } else if (has("model_id") && has("value") && (has("symbol_std") || has("symbol_model"))) {
      format = "set";
      csv.rows.forEach(function (r) {
        var name = r.symbol_std || r.symbol_model;
        put(r.model_id, name, entry({ value: r.value, unit: r.unit, source: r.source, locator: r.locator,
          status: r.check_status, temperature: r.temperature_C, symbol: r.symbol_model, note: r.remark, basis: r.process_basis }));
      });
    } else if (has("parameter") && h.some(function (c) { return /^.+_wert$/.test(c); })) {
      format = "wide";
      var names = h.filter(function (c) { return /^.+_wert$/.test(c); }).map(function (c) { return c.slice(0, -5); });
      csv.rows.forEach(function (r) {
        names.forEach(function (n) {
          put(n, r.parameter, entry({ value: r[n + "_wert"], unit: r[n + "_einheit"] || "", symbol: r[n + "_symbol"] || "",
            source: n, locator: r[n + "_fundstelle"] || (r[n + "_zeile"] ? "line " + r[n + "_zeile"] : ""),
            status: r.check_status || r.pruefung_ken || "", note: r.note || r.anmerkung || "" }));
        });
      });
    } else {
      throw new Error(fileName + ": columns not recognised. Expected dataset;parameter;value;unit;… (see docs/model_viewer.md).");
    }
    return { file: fileName, format: format, warnings: warnings,
             datasets: order.map(function (n) { return { name: n, entries: sets[n] }; }) };
  }

  function toNumber(v) {
    var s = String(v == null ? "" : v).trim();
    if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/.test(s)) return null;
    return Number(s.replace(",", "."));
  }
  // Units are compared as products of factors, without conversion of values.
  // "mg/L", "g/m3" and "g m-3" are the same; "gCOD(B) gN(S)-1" and "g COD/g N"
  // are the same (bracketed qualifiers are dropped); "g COD" and "g O2" differ.
  // Only units whose scale factor is exactly 1 count as equal.
  var UNIT_BASE = { g: ["g", 1], mg: ["g", 1e-3], ug: ["g", 1e-6], kg: ["g", 1e3],
    m: ["m", 1], cm: ["m", 1e-2], mm: ["m", 1e-3], um: ["m", 1e-6],
    l: ["m", 0.1, 3], ml: ["m", 0.01, 3],
    d: ["d", 1], h: ["d", 1 / 24], min: ["d", 1 / 1440], s: ["d", 1 / 86400],
    mol: ["mol", 1], mmol: ["mol", 1e-3], k: ["K", 1], j: ["J", 1], pa: ["Pa", 1] };
  var DIMENSIONLESS = /^(-|–|unitless|dimensionless|none|1|%)?$/i;
  function parseUnit(u) {
    var text = String(u || "").trim();
    if (DIMENSIONLESS.test(text)) return { dims: {}, scale: text === "%" ? 0.01 : 1 };
    text = text.replace(/µ/g, "u").replace(/\([^()]*\)/g, "")         // drop qualifiers like (B), (S)
      .replace(/([A-Za-z])-(?=[A-Za-z])/g, "$1 ")                         // g-COD -> g COD
      .replace(/[·*.]/g, " ").replace(/\^/g, "")
      .replace(/\b(kg|mg|ug|g|mmol|mol)\s+(?=[A-Z])/g, "$1");               // "g COD-1" -> "gCOD-1"
    var parts = text.split("/"), dims = {}, scale = 1;
    if (parts.length > 2) return null;
    function addBase(word, exp) {
      var base = UNIT_BASE[word.toLowerCase()];
      if (!base) return false;
      var per = base[2] || 1;
      dims[base[0]] = (dims[base[0]] || 0) + exp * per;
      scale *= Math.pow(base[1], exp * per);
      return true;
    }
    function addDim(name, exp) { var k = "#" + name.toUpperCase(); dims[k] = (dims[k] || 0) + exp; return true; }
    function addTok(tok, sign) {
      if (!tok || tok === "1") return true;
      // unit with exponent (m-3, d-1, m2), or prefixed substance (gCOD, mgN-1, gO2)
      var m = tok.match(/^([A-Za-z]+)(-?\d+)?$/);
      if (m && UNIT_BASE[m[1].toLowerCase()]) return addBase(m[1], (m[2] ? Number(m[2]) : 1) * sign);
      var pm = tok.match(/^(kg|mg|ug|g|mmol|mol)([A-Z][A-Za-z]*\d*?)(-\d+)?$/);
      if (pm) { var e = (pm[3] ? Number(pm[3]) : 1) * sign; return addBase(pm[1], e) && addDim(pm[2], e); }
      var sm = tok.match(/^([A-Za-z][A-Za-z0-9]*?)(-\d+)?$/);
      if (sm) return addDim(sm[1], (sm[2] ? Number(sm[2]) : 1) * sign); // substance such as COD, N, O2, NH4
      return false;
    }
    for (var k = 0; k < parts.length; k++) {
      var toks = parts[k].trim().split(/\s+/);
      for (var t = 0; t < toks.length; t++) if (!addTok(toks[t], k === 0 ? 1 : -1)) return null;
    }
    Object.keys(dims).forEach(function (d) { if (dims[d] === 0) delete dims[d]; });
    // a substance only next to a mass/amount cancels with itself, e.g. gCOD gCOD-1
    return { dims: dims, scale: scale };
  }
  function sameUnit(a, b) {
    var x = parseUnit(a), y = parseUnit(b);
    if (!x || !y) return unitKey(a) === unitKey(b);
    var keys = Object.keys(x.dims).concat(Object.keys(y.dims));
    if (keys.some(function (k) { return (x.dims[k] || 0) !== (y.dims[k] || 0); })) return false;
    return Math.abs(x.scale / y.scale - 1) < 1e-12;
  }
  function unitKey(u) {
    return String(u || "").toLowerCase().replace(/µ/g, "u").replace(/[\s.\-·*^()]/g, "").replace(/^(unitless|dimensionless|none)$/, "");
  }

  // Compartment settings that can be compared with reference values ("@key").
  function settings(model) {
    var consts = {};
    model.variables.forEach(function (v) { if (v.kind === "constant") consts[v.name] = v; });
    function resolve(expr) {
      var e = String(expr == null ? "" : expr).trim();
      if (consts[e]) return { value: consts[e].value, unit: consts[e].unit, via: e };
      return { value: e, unit: "", via: "" };
    }
    var out = [];
    function add(key, label, comp, expr, plainUnit, variable) {
      var r = resolve(expr);
      out.push({ key: key, label: label, compartment: comp, variable: variable || "", value: r.value, unit: r.unit || plainUnit || "", via: r.via });
    }
    model.compartments.forEach(function (c) {
      if (c.kind !== "biofilm") return;
      add("@grid_points", "Number of grid points", c.name, c.gridPoints, "-");
      add(c.confined === "FALSE" ? "@bulk_volume" : "@reactor_volume", c.confined === "FALSE" ? "Bulk volume" : "Volume (not verified)", c.name, c.volume1);
      add("@film_surface", "Film surface", c.name, c.surface);
      add("@detachment_velocity", "Detachment velocity", c.name, c.detach);
      add("@rate_epsfl", "Rate of epsFl", c.name, c.rateEpsFl);
      c.inits.forEach(function (i) { if (i.variable === "L_f" && i.zone === "1") add("@initial_film_thickness", "Initial biofilm thickness", c.name, i.value); });
      c.particulate.forEach(function (p) {
        add("@density", "Density of " + p.variable, c.name, p.density, "", p.variable);
        add("@surf_att", "Surf. attachment coeff. of " + p.variable, c.name, p.surfAtt, "", p.variable);
        add("@surf_det", "Surf. detachment coeff. of " + p.variable, c.name, p.surfDet, "", p.variable);
        add("@vol_att", "Vol. attachment coeff. of " + p.variable, c.name, p.volAtt, "", p.variable);
        add("@vol_det", "Vol. detachment coeff. of " + p.variable, c.name, p.volDet, "", p.variable);
      });
    });
    return out;
  }

  // relation: equal | differs | unit (units differ) | text (not numeric) | none (not in dataset)
  function relate(modelValue, modelUnit, e) {
    if (!e) return { relation: "none" };
    var a = toNumber(modelValue), b = toNumber(e.value);
    var unitDiff = e.unit !== "" && modelUnit !== "" && !sameUnit(e.unit, modelUnit);
    if (a === null || b === null) return { relation: String(modelValue).trim() === String(e.value).trim() && !unitDiff ? "equal" : "text" };
    var same = Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b));
    var ratio = b !== 0 ? a / b : null;
    if (unitDiff) return { relation: "unit", ratio: ratio, numericEqual: same };
    return { relation: same ? "equal" : "differs", ratio: ratio };
  }

  function compareReferences(model, datasets) {
    var params = model.variables.filter(function (v) { return v.kind === "constant"; })
      .slice().sort(function (a, b) { var x = a.name.toUpperCase(), y = b.name.toUpperCase(); return x < y ? -1 : x > y ? 1 : 0; });
    function cells(name, value, unit, variable) {
      return datasets.map(function (d) {
        var e = (variable && d.entries[name + "|" + variable]) || d.entries[name];
        var r = relate(value, unit, e);
        r.dataset = d.name; r.entry = e || null;
        return r;
      });
    }
    var rows = params.map(function (v) {
      var c = cells(v.name, v.value, v.unit);
      return { name: v.name, description: v.description, value: v.value, unit: v.unit, cells: c,
               equalIn: c.filter(function (x) { return x.relation === "equal"; }).map(function (x) { return x.dataset; }) };
    });
    var settingRows = settings(model).map(function (s) {
      var c = cells(s.key, s.value, s.unit, s.variable);
      return { name: s.key, label: s.label, compartment: s.compartment, variable: s.variable, via: s.via, value: s.value, unit: s.unit, cells: c,
               equalIn: c.filter(function (x) { return x.relation === "equal"; }).map(function (x) { return x.dataset; }) };
    });
    var known = {};
    params.forEach(function (v) { known[v.name] = true; });
    settingRows.forEach(function (s) { known[s.name] = true; if (s.variable) known[s.name + "|" + s.variable] = true; });
    var summary = datasets.map(function (d, k) {
      var all = rows.concat(settingRows).map(function (r) { return r.cells[k]; });
      var count = function (rel) { return all.filter(function (x) { return x.relation === rel; }).length; };
      return { dataset: d.name, entries: Object.keys(d.entries).length,
               matched: all.filter(function (x) { return x.relation !== "none"; }).length,
               equal: count("equal"), differs: count("differs"), unit: count("unit"), text: count("text"),
               notInModel: Object.keys(d.entries).filter(function (p) { return !known[p]; }) };
    });
    return { parameters: rows, settings: settingRows, summary: summary };
  }

  // ------------------------------------------------------------- categories

  // Category vocabulary: the param_class values of the parameter-set tables in
  // a controlled vocabulary of parameter classes (max_growth, decay, …), grouped into main categories.
  var CATEGORIES = [
    { key: "kinetics", label: "Kinetics", classes: ["max_growth", "decay", "hydrolysis", "half_saturation", "inhibition", "correction"] },
    { key: "stoichiometry", label: "Stoichiometry and composition", classes: ["yield", "fraction", "stoichiometry"] },
    { key: "biofilm", label: "Biofilm", classes: ["density", "thickness", "initial_fraction", "detachment", "volume_fraction", "biofilm"] },
    { key: "transport", label: "Transport", classes: ["diffusivity", "boundary_layer", "mass_transfer", "transport"] },
    { key: "operation", label: "Operation and boundary conditions", classes: ["influent", "flow", "geometry", "operation"] },
    { key: "temperature", label: "Temperature, pH and physical constants", classes: ["temperature", "ph", "physical"] },
    { key: "diagnostic", label: "Diagnostic and output variables", classes: ["rate", "output"] },
    { key: "structure", label: "Model structure (switches)", classes: ["structure"] },
    { key: "state", label: "State variables", classes: ["dissolved", "particulate", "state"] },
    { key: "program", label: "Program variables", classes: ["program"] },
    { key: "other", label: "Other", classes: ["other"] }
  ];
  var CLASS_TO_CAT = {};
  CATEGORIES.forEach(function (c, i) { c.order = i; c.classes.forEach(function (k) { CLASS_TO_CAT[k] = c; }); });
  var GROUP_ORDER = ["H", "AOB", "NOB", "AnAOB", "all", ""];
  var CLASS_LABEL = { max_growth: "maximum growth rate", decay: "decay rate", hydrolysis: "hydrolysis",
    half_saturation: "half-saturation constant", inhibition: "inhibition constant", correction: "correction factor",
    yield: "yield", fraction: "fraction", stoichiometry: "stoichiometric content", density: "density",
    thickness: "thickness", initial_fraction: "initial volume fraction", detachment: "detachment",
    volume_fraction: "volume fraction", biofilm: "biofilm", diffusivity: "diffusivity", boundary_layer: "boundary layer",
    mass_transfer: "mass transfer", transport: "transport", influent: "influent", flow: "flow", geometry: "geometry",
    operation: "operation", temperature: "temperature", ph: "pH", physical: "physical constant", rate: "rate (diagnostic)",
    output: "output", structure: "switch / model form", dissolved: "dissolved", particulate: "particulate", state: "state", program: "program", other: "other" };

  // Variables that shift amount and location of the non-active fraction
  // (feature across categories).
  var INERT_RELEVANT = [/^f_i$/, /^f_I$/, /^f_E$/, /^b_/, /^k_H$/, /^K_X$/, /^eta_Hyd$/, /^rho_X_I$/, /^rho_X_S$/,
    /^L_f_max$/, /^detach$/, /^n_det$/, /^X_I$/, /^X_S$/, /^eps_X_I(_in|_ini)?$/, /^eps_X_S(_in|_ini)?$/];
  function inertRelevant(name) { return INERT_RELEVANT.some(function (re) { return re.test(name); }); }

  // Roles of a constant in expressions: K/(K+S) = inhibition, S/(K+S) = saturation.
  function roles(model, name) {
    var inh = [], sat = [];
    var esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    var reInh = new RegExp("\\b" + esc + "\\s*/\\s*\\(\\s*" + esc + "\\s*\\+");
    var reSat = new RegExp("/\\s*\\(\\s*" + esc + "\\s*\\+|/\\s*\\([^()]*\\+\\s*" + esc + "\\s*\\)");
    function look(where, expr) {
      if (!expr) return;
      if (reInh.test(expr)) inh.push(where);
      else if (reSat.test(expr)) sat.push(where);
    }
    model.processes.forEach(function (p) { look(p.name, p.rate); });
    model.variables.forEach(function (v) { if (v.kind === "formula") look(v.name, v.expression); });
    return { inhibition: inh, saturation: sat };
  }

  // Process basis of the decay in the model, from the stoichiometry of the
  // processes whose rate uses a decay constant b_*: X_S produced -> DR
  // (death-regeneration); electron acceptor consumed -> ER (endogenous respiration).
  function decayBasis(model) {
    var out = [];
    model.processes.forEach(function (p) {
      if (p.kind !== "dynamic" || !/\bb_\w+/.test(p.rate || "")) return;
      var st = {};
      p.stoichiometry.forEach(function (s) { st[s.variable] = s.coefficient; });
      var producesXS = Object.keys(st).some(function (v) { return /^X_S$/.test(v) && !/^\s*-/.test(st[v]); });
      var usesAcceptor = Object.keys(st).some(function (v) { return /^S_(O2|O|NO2|NO3|NOx)$/.test(v) && /^\s*-/.test(st[v]); });
      out.push({ process: p.name, basis: producesXS ? "DR" : usesAcceptor ? "ER" : "unknown" });
    });
    var kinds = {};
    out.forEach(function (o) { kinds[o.basis] = true; });
    var k = Object.keys(kinds);
    return { processes: out, basis: k.length === 1 ? k[0] : k.length ? "mixed" : "none" };
  }

  function organismGroup(name, desc) {
    if (!/_/.test(name)) return "";
    var m = String(name).match(/(?:^|_)(AnAOB|AMX|AOB|NOB|H|OHO|AN)(?:_|$|in$)/);
    if (!m) m = String(name).match(/_(AnAOB|AOB|NOB|H)(?:_\w+)?$/);
    var g = m ? m[1] : "";
    if (g === "AMX" || g === "AN") g = "AnAOB";
    if (g === "OHO") g = "H";
    if (!g && /\bheterotroph/i.test(desc || "")) g = "H";
    return g;
  }

  // Rules by name, unit and description. Returns a param_class value.
  function classify(v, ctx) {
    var n = v.name, d = (v.description || "").toLowerCase(), u = (v.unit || "").trim();
    if (v.kind === "program") return "program";
    if (v.kind === "state") return ctx.particulate[n] ? "particulate" : "dissolved";
    if (ctx.temperature[n]) return "temperature";
    if (ctx.ph[n]) return "ph";
    if (v.kind === "formula") {
      if (/^eps_/.test(n)) return "volume_fraction";
      if (/^(gr|r|rate)_/i.test(n) || /growth rate|rate of/.test(d)) return ctx.usedInModel[n] ? "other" : "rate";
      if (/detach/i.test(n) || /detach/.test(d)) return "detachment";
      if (/henry/.test(d)) return "physical";
      if (/_in(_[a-z])?$/.test(n) || /influent|inflow/.test(d)) return "influent";
      if (/^L_?f$/i.test(n) || /thickness/.test(d)) return "thickness";
      return ctx.usedInModel[n] ? "other" : "output";
    }
    // constants
    if (/^n_det$|detachment exponent/i.test(n + " " + d)) return "detachment";
    if (/_form$|_switch$|^sw_|switch/i.test(n + " " + d)) return "structure";
    if (/^(mue?|mu_max|mumax)_/i.test(n) || /max(imum)?\.? specific growth/.test(d)) return "max_growth";
    if (/^b_/.test(n) || /\bdecay\b/.test(d)) return "decay";
    if (/^k_?h$|^k_hyd|^K_X$/i.test(n) || /hydroly/.test(d)) return "hydrolysis";
    if (/^K_/.test(n) && /inhibit/.test(d)) return "inhibition";
    if (/^K_?i/i.test(n) && /inhibit/.test(d)) return "inhibition";
    if (/^K_/.test(n) && /saturation|affinity/.test(d)) return "half_saturation";
    if (/^eta_/.test(n) || /correction|reduction factor/.test(d)) return "correction";
    if (/^Y_/.test(n) || /\byield\b/.test(d)) return "yield";
    if (/^i_/.test(n) || /content in|content of/.test(d)) return "stoichiometry";
    if (/^f_/.test(n) && /fraction/.test(d)) return "fraction";
    if (/^rho_/.test(n) || /densit/.test(d)) return "density";
    if (/^eps_.*_in/.test(n) || /init?ial fraction/.test(d)) return "initial_fraction";
    if (/^L_?f/i.test(n) || /biofilm thickness/.test(d)) return "thickness";
    if (/^D_/.test(n) || /diffusivit/.test(d)) return "diffusivity";
    if (/^L_L$/.test(n) || /boundary layer/.test(d)) return "boundary_layer";
    if (/^k_?(tot|L|La)$/i.test(n) || /mass transfer/.test(d)) return "mass_transfer";
    if (/^P_|pressure/.test(n + " " + d)) return "physical";
    if (/gas constant|gaskonstante|henry/.test(d)) return "physical";
    if (/^(Q|G)_in$|^Q_/.test(n) || /flow( |$)|inflow rate/.test(d)) return "flow";
    if (/^bulk_|set ?point/i.test(n + " " + d)) return "operation";
    if (/_in$/.test(n) || /influent|concentration in the inflow/.test(d)) return "influent";
    if (/^A_|^V_/.test(n) || /surface area|volume/.test(d)) return "geometry";
    if (/^P_|pressure/.test(n + " " + d)) return "physical";
    if (/gas constant|henry/.test(d)) return "physical";
    if (/^f$/.test(n) && /diffusivit/.test(d)) return "diffusivity";
    return "other";
  }

  // Temperature and pH: which variables are temperature or pH, and what depends on them.
  function findTemperature(model) {
    var t = {}, ph = {};
    model.variables.forEach(function (v) {
      var n = v.name, d = (v.description || "").toLowerCase(), u = (v.unit || "").trim();
      if (v.kind === "program") return;
      if (/^(T|Temp|temp|T_\w*|theta\w*)$/.test(n) && (/^(K|°C|degC|C)$/.test(u) || /temperat/.test(d) || /^theta/.test(n)) ||
          /\btemperature\b/.test(d) && v.kind !== "state") t[n] = true;
      if (/^pH(_\w*)?$/i.test(n) || /\bph\b/.test(d)) ph[n] = true;
    });
    return { temperature: t, ph: ph };
  }

  function downstream(graph, starts) {
    var seen = {}, stack = starts.slice();
    starts.forEach(function (s) { seen[s] = true; });
    while (stack.length) {
      var cur = stack.pop();
      graph.edges.forEach(function (e) { if (e.from === cur && !seen[e.to]) { seen[e.to] = true; stack.push(e.to); } });
    }
    starts.forEach(function (s) { delete seen[s]; });
    return seen;
  }

  // Full description of each variable: category, class, organism group,
  // temperature / pH dependence. One sort order for all tabs.
  function describe(model, graph) {
    var tp = findTemperature(model);
    var particulate = {};
    model.compartments.forEach(function (c) { (c.particulate || []).forEach(function (p) { particulate[p.variable] = true; }); });
    var usedInModel = {};
    graph.edges.forEach(function (e) {
      if (e.from.indexOf("var:") === 0 && e.role !== "active-variable") usedInModel[e.from.slice(4)] = true;
    });
    var tDown = downstream(graph, Object.keys(tp.temperature).map(function (n) { return "var:" + n; }));
    var pDown = downstream(graph, Object.keys(tp.ph).map(function (n) { return "var:" + n; }));
    // a parameter is "used with T" if it feeds a node that depends on T
    var feeds = {};
    graph.edges.forEach(function (e) { if (e.from.indexOf("var:") === 0) (feeds[e.from.slice(4)] = feeds[e.from.slice(4)] || []).push(e.to); });
    var ctx = { temperature: tp.temperature, ph: tp.ph, particulate: particulate, usedInModel: usedInModel };
    var info = {};
    model.variables.forEach(function (v) {
      var cls = classify(v, ctx), cat = CLASS_TO_CAT[cls] || CLASS_TO_CAT.other;
      var targets = feeds[v.name] || [];
      info[v.name] = {
        name: v.name, kind: v.kind, cls: cls, classLabel: CLASS_LABEL[cls] || cls,
        category: cat.key, categoryLabel: cat.label, categoryOrder: cat.order,
        group: organismGroup(v.name, v.description),
        isTemperature: !!tp.temperature[v.name], isPH: !!tp.ph[v.name],
        dependsOnT: !!tDown["var:" + v.name], dependsOnPH: !!pDown["var:" + v.name],
        usedWithT: targets.filter(function (t) { return /^(var|proc):/.test(t) && tDown[t]; })
          .map(function (t) { return t.replace(/^\w+:/, ""); }),
        inertRelevant: inertRelevant(v.name),
        roles: v.kind === "constant" && /^K_|^K[A-Z]/.test(v.name) ? roles(model, v.name) : null,
        usedWithPH: targets.filter(function (t) { return /^(var|proc):/.test(t) && pDown[t]; }).map(function (t) { return t.replace(/^\w+:/, ""); })
      };
    });
    var procT = {}, procPH = {};
    model.processes.forEach(function (p) { procT[p.name] = !!tDown["proc:" + p.name]; procPH[p.name] = !!pDown["proc:" + p.name]; });
    return { variables: info, processesT: procT, processesPH: procPH, decayBasis: decayBasis(model),
             temperatureVars: Object.keys(tp.temperature), phVars: Object.keys(tp.ph),
             tDependent: Object.keys(tDown).map(function (k) { return k.replace(/^\w+:/, ""); }),
             phDependent: Object.keys(pDown).map(function (k) { return k.replace(/^\w+:/, ""); }) };
  }

  // One comparator for every list of variables: category, class, organism group, name.
  function variableOrder(desc) {
    return function (a, b) {
      var x = desc.variables[a.name || a], y = desc.variables[b.name || b];
      if (!x || !y) return 0;
      var ca = CATEGORIES[x.categoryOrder].classes, cb = CATEGORIES[y.categoryOrder].classes;
      return (x.categoryOrder - y.categoryOrder) ||
        (ca.indexOf(x.cls) - cb.indexOf(y.cls)) ||
        (GROUP_ORDER.indexOf(x.group) - GROUP_ORDER.indexOf(y.group)) ||
        (x.name.toUpperCase() < y.name.toUpperCase() ? -1 : x.name.toUpperCase() > y.name.toUpperCase() ? 1 : 0);
    };
  }

  // Temperature (in °C) of the model, if a temperature constant exists.
  function modelTemperature(model, desc) {
    var out = [];
    desc.temperatureVars.forEach(function (n) {
      var v = model.variables.filter(function (x) { return x.name === n; })[0];
      if (!v || v.kind !== "constant") return;
      var val = Number(v.value), u = (v.unit || "").trim();
      var c = /^K$/.test(u) ? val - 273.15 : /°C|degC|^C$/.test(u) ? val : (val > 200 ? val - 273.15 : null);
      out.push({ name: n, value: v.value, unit: u, celsius: c == null ? null : Math.round(c * 100) / 100 });
    });
    return out;
  }

  // Arrhenius coefficient of a reference value: a theta entry of the same data set
  // (Sumo: symbol θµ,OHO for µOHO) or "theta 1.072" in the note (BioWin).
  function referenceTheta(dataset, entry) {
    if (!entry) return null;
    var m = String(entry.note || "").match(/(?:Arrhenius )?theta\s*(?:=\s*)?([0-9.]+)/i);
    if (m) return m[1];
    var sym = String(entry.symbol || "");
    var sm = sym.match(/^(µ|mu|b|q|k)([A-Z].*)$/i);
    if (!sm) return null;
    var want = ("θ" + sm[1] + "," + sm[2]).toLowerCase().replace(/,(as|sidestream)$/, "");
    var hit = null;
    Object.keys(dataset.entries).some(function (k) {
      var e = dataset.entries[k];
      if (String(e.symbol || "").toLowerCase() === want) { hit = e.value; return true; }
      return false;
    });
    return hit;
  }

  // ================================================================ writing

  // Serialise the brace tree again: one leaf = "{text}", one list = "{...}",
  // body wrapped into lines of 62 characters as AQUASIM writes it.
  var LINE = 62;
  function groupText(node) {
    return Array.isArray(node) ? "{" + node.map(groupText).join("") + "}" : "{" + node + "}";
  }
  function serialize(model) {
    var body = model.tree.map(groupText).join("");
    var eol = model.eol || "\r\n", lines = [];
    for (var i = 0; i < body.length; i += LINE) lines.push(body.slice(i, i + LINE));
    var head = model.rawHeader != null ? model.rawHeader : eol + "AQUASIM" + eol + "Version 2.1g (win/mfc)" + eol + eol;
    return head + lines.join(eol) + eol;
  }

  // An empty system of AQUASIM 2.1g (sections and options as in examples/models/decay_0D.aqu).
  var BLANK_BODY = "{AQUASYS}{{OPTIONS}{{3}{SECANT}{100}{FALSE}}{VARSYS}{}{PROCSYS}{}{COMPSYS}{}{LINKSYS}{}" +
    "{CALCSYS}{}{FITSYS}{}{NUMPAR}{{2}{1}{1000}{0}{TRUE}{5}{1000}{0.005}}{PLOTSYS}{{PLOTLISOPT}{{1}{4}{TAB}}" +
    "{PLOTFILOPT}{{2}{A4}{TRUE}{1}{1}{1}{1}{2.5}{2}{4}{10}{8}{8}{8}{TRUE}{TRUE}{FALSE}}{PLOTSCROPT}" +
    "{{1}{600}{400}{25}{25}{25}{25}{50}{20}{14}{10}{12}}}{STATESYS}{}}";
  function blankText() {
    var eol = "\r\n", lines = [];
    for (var i = 0; i < BLANK_BODY.length; i += LINE) lines.push(BLANK_BODY.slice(i, i + LINE));
    return eol + "AQUASIM" + eol + "Version 2.1g (win/mfc)" + eol + eol + lines.join(eol) + eol;
  }

  // ================================================================ editing

  var SECTION = { variable: "VARSYS", process: "PROCSYS", compartment: "COMPSYS", link: "LINKSYS", calc: "CALCSYS", plot: "PLOTSYS" };
  var RESERVED = KEYWORDS.concat(["TRUE", "FALSE", "VOL", "VAL", "SOL", "TIME", "SPACE"]);
  var NAME_RE = /^[A-Za-z][A-Za-z0-9_]*$/;

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function sectionList(tree, tag, create) {
    var sys = tree[1];
    for (var i = 0; i + 1 < sys.length; i += 2) {
      if (sys[i] === tag) {
        if (!Array.isArray(sys[i + 1])) { if (!create) return []; sys[i + 1] = []; }
        return sys[i + 1];
      }
    }
    throw new Error("Section " + tag + " not found in the file.");
  }
  function findObject(tree, kind, name) {
    var list = sectionList(tree, SECTION[kind], false);
    for (var i = 0; i + 1 < list.length; i += 2) {
      if (Array.isArray(list[i + 1]) && list[i + 1][1] === name) return { list: list, index: i, tag: list[i], fields: list[i + 1] };
    }
    return null;
  }
  function need(tree, kind, name) {
    var o = findObject(tree, kind, name);
    if (!o) throw new Error("No " + kind + " named " + name + ".");
    return o;
  }
  function asList(fields, i) { if (!Array.isArray(fields[i])) fields[i] = []; return fields[i]; }
  function flag(v) { return v === true || v === "TRUE" || v === "true" || v === 1 ? "TRUE" : "FALSE"; }
  function text(v, what) {
    var s = String(v == null ? "" : v);
    if (/[{}]/.test(s)) throw new Error((what || "Text") + " must not contain { or }.");
    if (/[\r\n]/.test(s)) throw new Error((what || "Text") + " must be one line.");
    return s;
  }
  function number(v, what) {
    var s = text(v, what).trim();
    if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) throw new Error((what || "Value") + " must be a number (decimal point): " + s);
    return aquNumber(s);
  }
  // Numbers as AQUASIM 2.1g writes and prints them (C %g style, Windows three-digit exponent):
  // 3.0 -> 3, 0.00002 -> 2e-005, 1000000 -> 1000000. Checked against printouts (checked 2026-12-15:
  // "3.0" entered, AQUASIM printed "3"); the number of significant digits beyond 6 is not verified.
  function aquNumber(s) {
    var x = Number(s);
    if (!isFinite(x)) throw new Error("Not a finite number: " + s);
    if (x === 0) return "0";
    var e = Number(x.toExponential().split("e")[1]);
    function trim(m) { return m.indexOf(".") >= 0 ? m.replace(/0+$/, "").replace(/\.$/, "") : m; }
    if (e < -4 || e >= 15) {
      var parts = x.toExponential(14).split("e");
      var ex = Number(parts[1]);
      return trim(parts[0]) + "e" + (ex < 0 ? "-" : "+") + ("00" + Math.abs(ex)).slice(-3);
    }
    return trim(x.toPrecision(15));
  }
  function checkName(tree, kind, name) {
    if (!NAME_RE.test(name)) throw new Error("Invalid name '" + name + "': letters, digits and _ only, starting with a letter.");
    if (RESERVED.some(function (r) { return r.toLowerCase() === name.toLowerCase(); })) throw new Error("'" + name + "' is a reserved word.");
    if (findObject(tree, kind, name)) throw new Error("A " + kind + " named " + name + " exists already.");
  }

  // Field positions of the verified object layouts (see listing above).
  var FIELDS = {
    CONSTVAR: { description: 2, unit: 3, value: [4, "number"], stdev: [5, "number"], min: [6, "number"], max: [7, "number"], sens: [8, "flag"], fit: [9, "flag"] },
    FORMVAR: { description: 2, unit: 3, expression: [4, "expr"] },
    STATEVAR: { description: 2, unit: 3, relAcc: [5, "number"], absAcc: [6, "number"] },
    PROGVAR: { description: 2, unit: 3 },
    DYNPROC: { description: 2, rate: [3, "expr"] },
    MIXCOMP: { description: 2, index: [3, "number"], inflow: [7, "expr"], volume: [11, "expr"] },
    FILMCOMP: { description: 2, index: [3, "number"], inflow: [7, "expr"], volume1: [13, "expr"], detach: [18, "expr"],
                surface: [19, "expr"], rateEpsFl: [20, "expr"], gridPoints: [21, "int"], highRes: [22, "flag"] },
    DIFFLINK: { description: 2, index: [3, "number"] },
    CALC: { description: 2, number: [3, "number"], initialTime: [4, "number"], simActive: [7, "flag"], sensActive: [8, "flag"] }
  };

  function setField(tree, op) {
    var o = need(tree, op.kind, op.name);
    var spec = (FIELDS[o.tag] || {})[op.field];
    if (spec == null) throw new Error("Field " + op.field + " of " + o.tag + " cannot be edited here.");
    var pos = Array.isArray(spec) ? spec[0] : spec, type = Array.isArray(spec) ? spec[1] : "text";
    var v = op.value;
    if (type === "number") v = number(v, op.field);
    else if (type === "int") { v = number(v, op.field); if (!/^\d+$/.test(v)) throw new Error(op.field + " must be a whole number."); }
    else if (type === "flag") v = flag(v);
    else if (type === "expr") { v = text(v, op.field).trim(); if (!v) throw new Error(op.field + " must not be empty."); }
    else v = text(v, op.field);
    o.fields[pos] = v;
    if (o.tag === "FILMCOMP" && op.field === "volume1") o.fields[14] = v; // both volume fields as in the verified file
  }

  // Expression and name fields of the verified layouts, for renaming a variable.
  function renameVariable(tree, oldName, newName) {
    checkName(tree, "variable", newName);
    var re = new RegExp("(^|[^A-Za-z0-9_.])" + oldName + "(?![A-Za-z0-9_])", "g");
    function sub(sv) { return typeof sv === "string" ? sv.replace(re, function (m, p) { return p + newName; }) : sv; }
    function exact(sv) { return sv === oldName ? newName : sv; }
    var known = { CONSTVAR: 1, FORMVAR: 1, STATEVAR: 1, PROGVAR: 1, DYNPROC: 1, MIXCOMP: 1, FILMCOMP: 1, DIFFLINK: 1, CALC: 1, PLOT: 1 };
    // refuse if the name occurs in objects whose layout is not known
    ["VARSYS", "PROCSYS", "COMPSYS", "LINKSYS", "CALCSYS", "PLOTSYS"].forEach(function (sec) {
      var list = sectionList(tree, sec, false);
      for (var i = 0; i + 1 < list.length; i += 2) {
        if (!known[list[i]] && !/OPT$/.test(list[i]) && new RegExp("[{\\[,\"]" + oldName + "[\"\\],}]").test(JSON.stringify(list[i + 1])))
          throw new Error("The name occurs in an object of type " + list[i] + " that the viewer cannot edit; rename in AQUASIM.");
      }
    });
    var v = need(tree, "variable", oldName);
    v.fields[1] = newName;
    eachObject(tree, function (tag, f) {
      if (tag === "FORMVAR") f[4] = sub(f[4]);
      if (tag === "DYNPROC") {
        f[3] = sub(f[3]);
        var st = asList(f, 4);
        for (var i = 0; i + 1 < st.length; i += 2) { st[i] = exact(st[i]); st[i + 1] = sub(st[i + 1]); }
      }
      if (tag === "MIXCOMP" || tag === "FILMCOMP") {
        var vars = asList(f, 4); for (var a = 0; a < vars.length; a++) vars[a] = exact(vars[a]);
        f[7] = sub(f[7]);
        var lo = asList(f, 8); for (var b = 0; b + 1 < lo.length; b += 2) { lo[b] = exact(lo[b]); lo[b + 1] = sub(lo[b + 1]); }
        var ini = asList(f, 9);
        for (var c2 = 0; c2 + 2 < ini.length; c2 += 3) { ini[c2 + 1] = exact(ini[c2 + 1]); ini[c2 + 2] = sub(ini[c2 + 2]); }
        if (tag === "MIXCOMP") f[11] = sub(f[11]);
        if (tag === "FILMCOMP") {
          var pa = asList(f, 10); for (var d = 0; d + 8 < pa.length; d += 9) { pa[d] = exact(pa[d]); for (var k = 1; k < 9; k++) pa[d + k] = sub(pa[d + k]); }
          var di = asList(f, 11); for (var e = 0; e + 2 < di.length; e += 3) { di[e] = exact(di[e]); di[e + 1] = sub(di[e + 1]); di[e + 2] = sub(di[e + 2]); }
          [13, 14, 18, 19, 20].forEach(function (k) { f[k] = sub(f[k]); });
        }
      }
      if (tag === "DIFFLINK") {
        var ex = asList(f, 8); for (var g = 0; g + 2 < ex.length; g += 3) { ex[g] = exact(ex[g]); ex[g + 1] = sub(ex[g + 1]); ex[g + 2] = sub(ex[g + 2]); }
      }
      if (tag === "PLOT") {
        var cv = f[f.length - 1];
        if (Array.isArray(cv)) for (var h = 0; h + 16 < cv.length; h += 17) cv[h] = exact(cv[h]);
      }
    });
  }
  function eachObject(tree, fn) {
    ["VARSYS", "PROCSYS", "COMPSYS", "LINKSYS", "CALCSYS", "PLOTSYS"].forEach(function (sec) {
      var list = sectionList(tree, sec, false);
      for (var i = 0; i + 1 < list.length; i += 2) if (Array.isArray(list[i + 1])) fn(list[i], list[i + 1]);
    });
  }

  function pairSet(list, key, value, width) {
    // list of tuples [key, v1, ...]; value null removes, array sets the rest
    for (var i = 0; i + width - 1 < list.length; i += width) {
      if (list[i] === key) {
        if (value == null) list.splice(i, width);
        else for (var k = 1; k < width; k++) list[i + k] = value[k - 1];
        return;
      }
    }
    if (value != null) list.push.apply(list, [key].concat(value));
  }

  function usersOfName(model, name) {
    var g = buildGraph(model), out = {};
    g.edges.forEach(function (e) {
      if (e.from === "var:" + name || e.from === "state:" + name) out[e.to.replace(/^\w+:/, "")] = true;
      if (e.role === "stoichiometry" && e.to === "state:" + name) out[e.from.replace(/^\w+:/, "")] = true;
    });
    model.plots.forEach(function (p) { if (p.curves.some(function (c) { return c.variable === name; })) out["plot " + p.name] = true; });
    return Object.keys(out);
  }

  // Templates of the verified layouts (Stage 2: new objects).
  var ACC_FILM = ["0.001", "0.001", "0.001", "0.001", "0.001", "1e-007", "0.001", "0.001"];
  function newObject(tree, op) {
    var k = op.kind, name = String(op.name || "").trim();
    var sec = { constant: "variable", formula: "variable", state: "variable", process: "process",
                mixcomp: "compartment", filmcomp: "compartment", difflink: "link", calc: "calc" }[k];
    if (!sec) throw new Error("Unknown object kind " + k + ".");
    checkName(tree, sec, name);
    var tag, f, d = text(op.description || "", "Description");
    if (k === "constant") {
      tag = "CONSTVAR";
      var val = number(op.value, "Value");
      f = ["1", name, d, text(op.unit || "", "Unit"), val, number(op.stdev || "1", "Standard deviation"),
           number(op.min != null && op.min !== "" ? op.min : "0", "Minimum"),
           number(op.max != null && op.max !== "" ? op.max : String(Math.max(10, Math.abs(Number(val)) * 10)), "Maximum"),
           flag(op.sens), flag(op.fit)];
    } else if (k === "formula") {
      tag = "FORMVAR"; f = ["1", name, d, text(op.unit || "", "Unit"), text(op.expression, "Expression").trim() || "0"];
    } else if (k === "state") {
      tag = "STATEVAR"; f = ["1", name, d, text(op.unit || "", "Unit"), "VOL", number(op.relAcc || "1e-006", "Relative accuracy"), number(op.absAcc || "1e-006", "Absolute accuracy")];
    } else if (k === "process") {
      tag = "DYNPROC"; f = ["1", name, d, text(op.rate, "Rate").trim() || "0", []];
      (op.stoichiometry || []).forEach(function (s) { f[4].push(text(s.variable), text(s.coefficient)); });
    } else if (k === "mixcomp") {
      tag = "MIXCOMP";
      f = ["4", name, d, number(op.index || "0", "Index"), [], [], "TRUE", text(op.inflow || "0", "Inflow"), [], [], "TRUE",
           text(op.volume || "1", "Volume"), "", "0.001", "0.001", "0.001", "0.001"];
    } else if (k === "filmcomp") {
      tag = "FILMCOMP";
      var vol = text(op.volume || "1", "Bulk volume");
      f = ["5", name, d, number(op.index || "0", "Index"), [], [], "TRUE", text(op.inflow || "0", "Inflow"), [], [], [], [],
           "FALSE", vol, vol, "FALSE", "FALSE", "TRUE", text(op.detach || "0", "Detachment velocity"), text(op.surface || "1", "Film surface"),
           "0", number(op.gridPoints || "10", "Grid points"), "FALSE"].concat(ACC_FILM);
    } else if (k === "difflink") {
      tag = "DIFFLINK";
      need(tree, "compartment", op.comp1); need(tree, "compartment", op.comp2);
      f = ["2", name, d, number(op.index || "0", "Index"), op.comp1, number(op.conn1 || "0", "Connection 1"), op.comp2, number(op.conn2 || "0", "Connection 2"), []];
    } else if (k === "calc") {
      tag = "CALC";
      f = ["2", name, d, number(op.number || "0", "Calculation number"), number(op.initialTime || "0", "Initial time"), "FALSE",
           [number(op.stepSize || "1", "Step size"), number(op.steps || "10", "Number of steps")], "TRUE", flag(op.sensActive)];
    }
    sectionList(tree, SECTION[sec], true).push(tag, f);
  }

  // Apply one edit to a copy of the model; returns the new file text.
  // Every op is plain data, so a list of ops documents the changes.
  function applyEdit(model, op) {
    var tree = clone(model.tree);
    var m = { tree: tree, rawHeader: model.rawHeader, eol: model.eol };
    switch (op.op) {
      case "set": setField(tree, op); break;
      case "rename":
        if (op.kind !== "variable") throw new Error("Only variables can be renamed here.");
        renameVariable(tree, op.name, String(op.newName || "").trim()); break;
      case "add": newObject(tree, op); break;
      case "delete": {
        var o = need(tree, op.kind, op.name);
        if (op.kind === "variable") {
          var users = usersOfName(model, op.name);
          if (users.length) throw new Error(op.name + " is used in: " + users.join(", ") + ". Remove these uses first.");
        }
        if (op.kind === "process") {
          var act = model.compartments.filter(function (c) { return c.processes.indexOf(op.name) >= 0; }).map(function (c) { return c.name; });
          if (act.length) throw new Error(op.name + " is active in: " + act.join(", ") + ". Deactivate it first.");
        }
        if (op.kind === "compartment") {
          var ln = model.links.filter(function (l) { return l.comp1 === op.name || l.comp2 === op.name; }).map(function (l) { return l.name; });
          if (ln.length) throw new Error(op.name + " is connected by: " + ln.join(", ") + ". Delete the link first.");
        }
        o.list.splice(o.index, 2);
        break;
      }
      case "stoich": {
        var p = need(tree, "process", op.process);
        if (p.tag !== "DYNPROC") throw new Error("Only dynamic processes can be edited.");
        var sv = model.variables.filter(function (x) { return x.name === op.variable; })[0];
        if (!sv || sv.kind !== "state") throw new Error(op.variable + " is not a state variable.");
        var c = op.coefficient == null || String(op.coefficient).trim() === "" ? null : [text(op.coefficient, "Coefficient").trim()];
        pairSet(asList(p.fields, 4), op.variable, c, 2);
        break;
      }
      case "active": {
        var cp = need(tree, "compartment", op.compartment);
        var idx = op.list === "processes" ? 5 : 4, lst = asList(cp.fields, idx);
        if (op.list === "processes") need(tree, "process", op.name);
        else {
          var st = model.variables.filter(function (x) { return x.name === op.name; })[0];
          if (!st || st.kind !== "state") throw new Error(op.name + " is not a state variable.");
        }
        var at = lst.indexOf(op.name);
        if (op.on && at < 0) {
          lst.push(op.name);
          if (cp.tag === "FILMCOMP" && op.list !== "processes") {
            // a biofilm compartment needs the properties of each active variable
            if (op.particulate) pairSet(asList(cp.fields, 10), op.name, [op.density || "1", "0", "0", "0", "0", "0", "0", "0"], 9);
            else pairSet(asList(cp.fields, 11), op.name, [op.layerResist || "0", op.poreDiff || "0"], 3);
          }
        }
        if (!op.on && at >= 0) {
          lst.splice(at, 1);
          if (cp.tag === "FILMCOMP" && op.list !== "processes") {
            pairSet(asList(cp.fields, 10), op.name, null, 9);
            pairSet(asList(cp.fields, 11), op.name, null, 3);
          }
        }
        break;
      }
      case "init": {
        var ci = need(tree, "compartment", op.compartment), ini = asList(ci.fields, 9), zone = String(op.zone || "0");
        for (var i = 0; i + 2 < ini.length; i += 3) {
          if (ini[i] === zone && ini[i + 1] === op.variable) {
            if (op.value == null || String(op.value).trim() === "") ini.splice(i, 3); else ini[i + 2] = text(op.value, "Initial condition").trim();
            zone = null; break;
          }
        }
        if (zone !== null && op.value != null && String(op.value).trim() !== "") ini.push(zone, op.variable, text(op.value, "Initial condition").trim());
        break;
      }
      case "loading": {
        var cl = need(tree, "compartment", op.compartment);
        var lv = op.value == null || String(op.value).trim() === "" ? null : [text(op.value, "Loading")];
        pairSet(asList(cl.fields, 8), op.variable, lv, 2);
        break;
      }
      case "filmprop": {
        var cf = need(tree, "compartment", op.compartment);
        if (cf.tag !== "FILMCOMP") throw new Error(op.compartment + " is not a biofilm compartment.");
        var PCOL = { density: 1, surfAtt: 2, surfDet: 3, volAtt: 4, volDet: 5, layerResist: 6, poreDiff: 7, matrixDiff: 8 };
        var DCOL = { layerResist: 1, poreDiff: 2 };
        var tbl = op.table === "particulate" ? asList(cf.fields, 10) : asList(cf.fields, 11);
        var w = op.table === "particulate" ? 9 : 3, col = (op.table === "particulate" ? PCOL : DCOL)[op.field];
        if (!col) throw new Error("Unknown property " + op.field + ".");
        var done = false;
        for (var r = 0; r + w - 1 < tbl.length; r += w) if (tbl[r] === op.variable) { tbl[r + col] = text(op.value, op.field).trim() || "0"; done = true; }
        if (!done) throw new Error(op.variable + " has no " + op.table + " entry in " + op.compartment + ".");
        break;
      }
      case "exchange": {
        var lk = need(tree, "link", op.link);
        var xv = op.coefficient == null || String(op.coefficient).trim() === "" ? null : [text(op.coefficient, "Coefficient"), text(op.conversion || "1", "Conversion factor")];
        pairSet(asList(lk.fields, 8), op.variable, xv, 3);
        break;
      }
      case "steps": {
        var cc = need(tree, "calc", op.calc), steps = [];
        (op.steps || []).forEach(function (s) { steps.push(number(s[0], "Step size"), number(s[1], "Number of steps")); });
        if (!steps.length) throw new Error("At least one step sequence is needed.");
        cc.fields[6] = steps;
        break;
      }
      default: throw new Error("Unknown edit " + op.op + ".");
    }
    var out = serialize(m);
    readModel(out); // must parse again
    return out;
  }

  // Consistency checks before export. errors block the export, warnings do not.
  function validate(model) {
    var errors = [], warnings = [];
    var names = {};
    model.variables.forEach(function (v) {
      if (names[v.name]) errors.push("Variable " + v.name + " is defined twice.");
      names[v.name] = v;
      if (!NAME_RE.test(v.name)) errors.push("Invalid variable name " + v.name + ".");
      if (v.kind === "constant" && toNumber(v.value) === null) errors.push("Constant " + v.name + " has no numeric value.");
    });
    function expr(where, e) {
      var s = String(e || ""), depth = 0;
      for (var i = 0; i < s.length; i++) { if (s[i] === "(") depth++; if (s[i] === ")") depth--; if (depth < 0) break; }
      if (depth !== 0) errors.push(where + ": unbalanced brackets in " + s);
      var ids = identifiers(s).map(function (x) { return x.toLowerCase(); });
      var nIf = ids.filter(function (x) { return x === "if"; }).length, nEnd = ids.filter(function (x) { return x === "endif"; }).length;
      if (nIf !== nEnd) errors.push(where + ": 'if' and 'endif' do not match in " + s);
    }
    model.variables.forEach(function (v) { if (v.kind === "formula") expr("Formula " + v.name, v.expression); });
    model.processes.forEach(function (p) {
      if (p.kind !== "dynamic") return;
      expr("Rate of " + p.name, p.rate);
      p.stoichiometry.forEach(function (s) {
        expr("Stoichiometry of " + p.name, s.coefficient);
        if (!names[s.variable] || names[s.variable].kind !== "state") errors.push(p.name + ": " + s.variable + " in the stoichiometry is not a state variable.");
      });
      if (!p.stoichiometry.length) warnings.push(p.name + " has no stoichiometric coefficients.");
    });
    var g = buildGraph(model);
    Object.keys(g.unknownIdentifiers).forEach(function (id) {
      errors.push("Unknown name " + id + " in " + g.unknownIdentifiers[id].join("; "));
    });
    // formula cycles
    var deps = {};
    g.edges.forEach(function (e) { if (e.role === "formula") (deps[e.to.slice(4)] = deps[e.to.slice(4)] || []).push(e.from.slice(4)); });
    var state = {};
    function visit(n, path) {
      if (state[n] === 1) { errors.push("Formula variables refer to each other in a circle: " + path.concat(n).join(" → ")); return; }
      if (state[n] === 2) return;
      state[n] = 1;
      (deps[n] || []).forEach(function (d) { if (names[d] && names[d].kind === "formula") visit(d, path.concat(n)); });
      state[n] = 2;
    }
    Object.keys(deps).forEach(function (n) { visit(n, []); });
    var procNames = {};
    model.processes.forEach(function (p) { procNames[p.name] = p; });
    var compNames = {};
    model.compartments.forEach(function (c) {
      if (compNames[c.name]) errors.push("Compartment " + c.name + " is defined twice.");
      compNames[c.name] = c;
      c.variables.forEach(function (v) { if (!names[v] || names[v].kind !== "state") errors.push(c.name + ": active variable " + v + " is not a state variable."); });
      c.processes.forEach(function (p) {
        if (!procNames[p]) errors.push(c.name + ": active process " + p + " does not exist.");
        else (procNames[p].stoichiometry || []).forEach(function (s) {
          if (c.variables.indexOf(s.variable) < 0) warnings.push(c.name + ": process " + p + " changes " + s.variable + ", which is not active in this compartment.");
        });
      });
      if (c.kind === "biofilm") {
        var has = {};
        c.particulate.forEach(function (p) { has[p.variable] = "particulate"; });
        c.dissolved.forEach(function (d) { has[d.variable] = has[d.variable] ? "both" : "dissolved"; });
        c.variables.forEach(function (v) { if (!has[v]) warnings.push(c.name + ": active variable " + v + " is neither particulate nor dissolved."); });
        Object.keys(has).forEach(function (v) { if (has[v] === "both") errors.push(c.name + ": " + v + " is particulate and dissolved."); });
      }
    });
    model.links.forEach(function (l) {
      if (l.kind !== "diffusive") return;
      [l.comp1, l.comp2].forEach(function (c) { if (!compNames[c]) errors.push("Link " + l.name + ": compartment " + c + " does not exist."); });
      l.exchange.forEach(function (x) {
        if (!names[x.variable] || names[x.variable].kind !== "state") errors.push("Link " + l.name + ": " + x.variable + " is not a state variable.");
      });
    });
    model.plots.forEach(function (p) {
      p.curves.forEach(function (c) {
        if (!names[c.variable]) warnings.push("Plot " + p.name + ": variable " + c.variable + " does not exist.");
        if (!compNames[c.compartment]) warnings.push("Plot " + p.name + ": compartment " + c.compartment + " does not exist.");
      });
    });
    if (!model.calculations.length) warnings.push("No calculation is defined.");
    model.warnings.forEach(function (w) { warnings.push("Viewer: " + w); });
    return { errors: errors, warnings: warnings };
  }

  // Describe an edit in one line (change log).
  function describeEdit(op) {
    switch (op.op) {
      case "set": return op.kind + " " + op.name + ": " + op.field + " = " + op.value;
      case "rename": return "variable " + op.name + " renamed to " + op.newName;
      case "add": return "new " + op.kind + " " + op.name;
      case "delete": return op.kind + " " + op.name + " deleted";
      case "stoich": return "process " + op.process + ": coefficient of " + op.variable + " = " + (op.coefficient == null || op.coefficient === "" ? "(removed)" : op.coefficient);
      case "active": return "compartment " + op.compartment + ": " + op.name + (op.on ? " activated" : " deactivated");
      case "init": return "compartment " + op.compartment + ": initial condition " + op.variable + "(zone " + (op.zone || 0) + ") = " + (op.value || "(removed)");
      case "loading": return "compartment " + op.compartment + ": loading " + op.variable + " = " + (op.value || "(removed)");
      case "filmprop": return "compartment " + op.compartment + ": " + op.table + " " + op.variable + " " + op.field + " = " + op.value;
      case "exchange": return "link " + op.link + ": exchange " + op.variable + " = " + (op.coefficient || "(removed)") + (op.conversion ? ", " + op.conversion : "");
      case "steps": return "calculation " + op.calc + ": steps " + (op.steps || []).map(function (s) { return s.join(" × "); }).join(", ");
      default: return JSON.stringify(op);
    }
  }

  // ------------------------------------------------- a second model as data set

  // Constants and biofilm-compartment settings of another model as a reference data set.
  function modelAsDataset(model, fileName) {
    var entries = {};
    model.variables.forEach(function (v) {
      if (v.kind !== "constant") return;
      entries[v.name] = { value: v.value, unit: v.unit, source: fileName, locator: "constant variable", status: "",
                          temperature: "", symbol: v.name, note: v.description, basis: "" };
    });
    var basis = describe(model, buildGraph(model)).decayBasis.basis;
    if (basis === "DR" || basis === "ER") Object.keys(entries).forEach(function (k) { entries[k].basis = basis; });
    var temps = modelTemperature(model, describe(model, buildGraph(model)));
    if (temps.length && temps[0].celsius != null) Object.keys(entries).forEach(function (k) { entries[k].temperature = String(temps[0].celsius); });
    var seenComp = null;
    settings(model).forEach(function (st) {
      if (seenComp === null) seenComp = st.compartment;
      var key = st.variable ? st.key + "|" + st.variable : st.key;
      if (st.compartment !== seenComp && entries[key]) return; // first biofilm compartment wins
      if (!entries[key]) entries[key] = { value: st.value, unit: st.unit, source: fileName, locator: st.compartment + (st.via ? " (" + st.via + ")" : ""),
                                         status: "", temperature: "", symbol: st.via || st.key, note: st.label, basis: "" };
    });
    return { name: fileName.replace(/\.aqu$/i, ""), entries: entries, model: model, file: fileName };
  }

  // Structural differences between two models (names, formulas, rates, stoichiometry, compartments).
  function structuralDiff(a, b) {
    var out = [];
    function byName(list) { var o = {}; list.forEach(function (x) { o[x.name] = x; }); return o; }
    var va = byName(a.variables), vb = byName(b.variables);
    Object.keys(va).forEach(function (n) {
      if (!vb[n]) out.push({ what: "variable", name: n, a: va[n].kind, b: "–" });
      else if (va[n].kind !== vb[n].kind) out.push({ what: "variable type", name: n, a: va[n].kind, b: vb[n].kind });
      else if (va[n].kind === "formula" && va[n].expression.replace(/\s/g, "") !== vb[n].expression.replace(/\s/g, ""))
        out.push({ what: "formula", name: n, a: va[n].expression, b: vb[n].expression });
    });
    Object.keys(vb).forEach(function (n) { if (!va[n]) out.push({ what: "variable", name: n, a: "–", b: vb[n].kind }); });
    var pa = byName(a.processes), pb = byName(b.processes);
    function st(p) { return (p.stoichiometry || []).map(function (s) { return s.variable + ": " + s.coefficient.replace(/\s/g, ""); }).sort().join("; "); }
    Object.keys(pa).forEach(function (n) {
      if (!pb[n]) { out.push({ what: "process", name: n, a: pa[n].rate || pa[n].tag, b: "–" }); return; }
      if (String(pa[n].rate).replace(/\s/g, "") !== String(pb[n].rate).replace(/\s/g, "")) out.push({ what: "rate", name: n, a: pa[n].rate, b: pb[n].rate });
      if (st(pa[n]) !== st(pb[n])) out.push({ what: "stoichiometry", name: n, a: st(pa[n]), b: st(pb[n]) });
    });
    Object.keys(pb).forEach(function (n) { if (!pa[n]) out.push({ what: "process", name: n, a: "–", b: pb[n].rate || pb[n].tag }); });
    var ca = byName(a.compartments), cb = byName(b.compartments);
    Object.keys(ca).forEach(function (n) {
      if (!cb[n]) { out.push({ what: "compartment", name: n, a: ca[n].tag, b: "–" }); return; }
      ["variables", "processes"].forEach(function (k) {
        var x = ca[n][k].slice().sort().join(", "), y = cb[n][k].slice().sort().join(", ");
        if (x !== y) out.push({ what: "active " + k, name: n, a: x, b: y });
      });
    });
    Object.keys(cb).forEach(function (n) { if (!ca[n]) out.push({ what: "compartment", name: n, a: "–", b: cb[n].tag }); });
    var la = byName(a.links), lb = byName(b.links);
    function lk(l) {
      if (l.kind !== "diffusive") return l.tag;
      return l.comp1 + " (" + zoneName(a, l.comp1, l.conn1, "link") + ") ↔ " + l.comp2 + " (" + zoneName(a, l.comp2, l.conn2, "link") + "); " +
        l.exchange.map(function (x) { return x.variable + ": " + x.coefficient + ", " + x.conversion; }).join("; ");
    }
    Object.keys(la).forEach(function (n) {
      if (!lb[n]) out.push({ what: "link", name: n, a: lk(la[n]), b: "–" });
      else if (lk(la[n]) !== lk(lb[n])) out.push({ what: "link", name: n, a: lk(la[n]), b: lk(lb[n]) });
    });
    Object.keys(lb).forEach(function (n) { if (!la[n]) out.push({ what: "link", name: n, a: "–", b: lk(lb[n]) }); });
    return out;
  }

  return { aquNumber: aquNumber, decayBasis: decayBasis, roles: roles, inertRelevant: inertRelevant, modelAsDataset: modelAsDataset, structuralDiff: structuralDiff, serialize: serialize, blankText: blankText, applyEdit: applyEdit, validate: validate, describeEdit: describeEdit, usersOfName: usersOfName,
           describe: describe, variableOrder: variableOrder, modelTemperature: modelTemperature, referenceTheta: referenceTheta, CATEGORIES: CATEGORIES,
           readModel: readModel, readReferences: readReferences, compareReferences: compareReferences, parseCsv: parseCsv, buildGraph: buildGraph, checks: checks, identifiers: identifiers,
           listing: listing, compareListing: compareListing, sameUnit: sameUnit, zoneName: zoneName };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AquCore;
