// AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-16T12:00:00Z | Human review: pending
// Study builder – logic without DOM (testable in Node): factor values, number of
// runs, run-time estimate, and the generated study file, Python script and
// PowerShell command. The study file is read by aquasim_interface/study.py.
var StudyCore = (function () {
  "use strict";

  var MIN_GRID = 7; // smallest number of grid points AQUASIM 2.1g reads (tested 2026-12-16)
  var NUM = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

  function round(x) { return Number(x.toPrecision(12)); }

  // spec: {mode: "list", text} | {mode: "step", start, step, count} | {mode: "log", from, to, count}
  // integer: true for grid points. Returns {values, error}.
  function values(spec, integer) {
    var out = [], err = null;
    function num(s, what) {
      s = String(s == null ? "" : s).trim();
      if (!NUM.test(s)) throw new Error(what + ": \"" + s + "\" is not a number (decimal point; separate values with spaces, \";\" or \", \").");
      return Number(s);
    }
    try {
      if (spec.mode === "list") {
        var parts = String(spec.text || "").split(/[\s;]+|,(?=\s)|,$/).filter(Boolean);
        parts.forEach(function (p) {
          if (/,/.test(p)) throw new Error("\"" + p + "\" is ambiguous (decimal comma or list?). Use a decimal point and separate values with spaces, \";\" or \", \".");
        });
        out = parts.map(function (p) { return num(p, "Value"); });
      } else if (spec.mode === "step") {
        var a = num(spec.start, "Start"), h = num(spec.step, "Step"), n = num(spec.count, "Number");
        if (n < 1 || n !== Math.floor(n)) throw new Error("Number of values must be a whole number ≥ 1.");
        if (h === 0 && n > 1) throw new Error("Step must not be 0.");
        for (var i = 0; i < n; i++) out.push(round(a + i * h));
      } else if (spec.mode === "log") {
        var lo = num(spec.from, "From"), hi = num(spec.to, "To"), m = num(spec.count, "Number");
        if (lo <= 0 || hi <= 0) throw new Error("Logarithmic spacing needs positive values.");
        if (m < 2 || m !== Math.floor(m)) throw new Error("Number of values must be a whole number ≥ 2.");
        for (var j = 0; j < m; j++) out.push(round(lo * Math.pow(hi / lo, j / (m - 1))));
      } else throw new Error("Unknown mode " + spec.mode);
      if (!out.length) throw new Error("No values.");
      if (integer) {
        out.forEach(function (v) { if (v !== Math.round(v) || v < MIN_GRID) throw new Error("Grid points must be whole numbers ≥ " + MIN_GRID + " (got " + v + "); AQUASIM 2.1g does not read fewer (7 grid points = 5 volumes)."); });
      }
      var seen = {};
      out.forEach(function (v) { if (seen[v]) throw new Error("Value " + v + " appears twice."); seen[v] = true; });
      if (spec.min != null && spec.max != null) {
        var bad = out.filter(function (v) { return v < spec.min || v > spec.max; });
        if (bad.length) throw new Error("Outside the range [" + spec.min + ", " + spec.max + "] set in the model: " + bad.join(", ") + ". Widen the range in the model if needed.");
      }
    } catch (e) { err = e.message; out = []; }
    return { values: out, error: err };
  }

  function runCount(factors) {
    return factors.reduce(function (n, f) { return n * Math.max(1, f.values.length); }, 1);
  }

  // All runs as arrays of values, in the order of aquasim_interface.study.expand.
  function runs(factors) {
    var out = [[]];
    factors.forEach(function (f) {
      var next = [];
      out.forEach(function (r) { f.values.forEach(function (v) { next.push(r.concat([v])); }); });
      out = next;
    });
    return out;
  }

  // profile: {a, b} = seconds per simulated time unit = a * n^b (n grid points; b = 0 without biofilm)
  // Returns {perRun: [...], total, wall, jobs} in seconds; wall = longest-first assignment to jobs.
  function estimate(factors, profile, span, defaultGrid, jobs, rows) {
    if (!profile || !(profile.a > 0) || !(span > 0)) return null;
    var gridIdx = factors.map(function (f, i) { return f.kind === "grid_points" ? i : -1; }).filter(function (i) { return i >= 0; });
    var per = (rows || runs(factors)).map(function (r) {
      var n = gridIdx.length ? Math.max.apply(null, gridIdx.map(function (i) { return r[i]; })) : defaultGrid;
      var factor = n ? Math.pow(n, profile.b || 0) : 1;
      return profile.a * factor * span;
    });
    var total = per.reduce(function (s, x) { return s + x; }, 0);
    var k = Math.max(1, Math.min(jobs || 1, per.length));
    var load = []; for (var i = 0; i < k; i++) load.push(0);
    per.slice().sort(function (x, y) { return y - x; }).forEach(function (t) {
      var m = 0; for (var j = 1; j < k; j++) if (load[j] < load[m]) m = j;
      load[m] += t;
    });
    return { perRun: per, total: total, wall: Math.max.apply(null, load), jobs: k };
  }

  function duration(s) {
    if (s == null || !isFinite(s)) return "–";
    if (s < 90) return Math.round(s) + " s";
    if (s < 5400) return Math.round(s / 60) + " min";
    if (s < 172800) return (s / 3600).toFixed(1) + " h";
    return (s / 86400).toFixed(1) + " days";
  }

  // ------------------------------------------------------------ generated files

  function lit(s) {
    s = String(s);
    if (/'/.test(s) || /[\r\n]/.test(s)) throw new Error("Paths and names must not contain ' or line breaks: " + s);
    return "'" + s + "'";
  }
  function tomlNum(v) { return String(v); }
  function tomlKey(k) { return /^[A-Za-z0-9_\-]+$/.test(k) ? k : "\"" + String(k).replace(/"/g, "") + "\""; }
  function factorKey(f) { return f.kind === "grid_points" ? "grid_points[" + f.name + "]" : f.name; }
  function tomlValue(v) { return typeof v === "number" ? tomlNum(v) : lit(v); }
  function safeName(s) { return /^[A-Za-z0-9_\-]+$/.test(s); }

  // study: {name, model, resultDir, aquasim, jobs, factors:[{kind,name,values}], outputs:[...], created}
  function toml(st) {
    if (!safeName(st.name)) throw new Error("Study name: letters, digits, _ and - only.");
    var L = ["# Study file for aquasim_interface.study (AQUASIM Tools)",
      "# Created with the study builder" + (st.created ? " on " + st.created : "") + ". " +
        (st.design && st.design.rows ? st.design.rows.length + " runs (" + st.design.label + ")." : runCount(st.factors) + " runs (full factorial)."),
      "", "[study]",
      "name = " + lit(st.name),
      "model = " + lit(st.model),
      "result_dir = " + lit(st.resultDir),
      "aquasim = " + lit(st.aquasim),
      "jobs = " + (st.jobs | 0)];
    if (st.endTime != null) L.push("end_time = " + tomlNum(st.endTime) + "  # simulate the active calculation to this time (model: " + st.modelEndTime + ")");
    if (st.design && st.design.rows) {
      L.push("", "[design]");
      Object.keys(st.design.info || {}).forEach(function (k) { L.push(k + " = " + tomlValue(st.design.info[k])); });
    }
    st.factors.forEach(function (f) {
      var vals = f.values;
      if (st.design && st.design.rows) {
        var i = st.factors.indexOf(f), seen = {};
        vals = st.design.rows.map(function (r) { return r[i]; }).filter(function (v) { if (seen[v]) return false; seen[v] = true; return true; }).sort(function (a, b) { return a - b; });
      }
      L.push("", "[[factor]]", "kind = " + lit(f.kind), "name = " + lit(f.name), "values = [" + vals.map(tomlNum).join(", ") + "]");
    });
    if (st.design && st.design.rows) {
      st.design.rows.forEach(function (r, n) {
        L.push("", "[[run]]", "values = { " + st.factors.map(function (f, i) { return tomlKey(factorKey(f)) + " = " + tomlNum(r[i]); }).join(", ") + " }");
        var meta = (st.design.meta || [])[n] || {};
        Object.keys(meta).forEach(function (k) { L.push(k + " = " + tomlValue(meta[k])); });
      });
    }
    st.outputs.forEach(function (o) {
      L.push("", "[[output]]",
        "variables = [" + o.variables.map(lit).join(", ") + "]",
        "calculation = " + (o.calculation | 0),
        "compartment = " + lit(o.compartment),
        "zone = " + (o.zone | 0),
        "times = [" + o.times.map(tomlNum).join(", ") + "]",
        "positions = [" + o.positions.map(tomlNum).join(", ") + "]",
        "coordinate_mode = " + lit(o.coordinateMode));
    });
    return L.join("\n") + "\n";
  }

  function pyString(s) {
    s = String(s);
    if (/['\r\n]/.test(s) || /\\$/.test(s)) throw new Error("Path must not contain ' or end with \\: " + s);
    return "r'" + s + "'";
  }

  function script(st) {
    return [
      "# Runs the study " + st.name + " with AQUASIM (study file: " + st.name + ".toml next to this script).",
      "# Created with the AQUASIM Tools study builder" + (st.created ? " on " + st.created : "") + ".",
      "#   Restart after an interruption: finished runs are skipped.",
      "#   Repeat failed runs: add --retry.",
      "import sys",
      "from pathlib import Path",
      "",
      "INTERFACE = Path(" + pyString(st.interfaceDir) + ")  # folder that contains aquasim_interface",
      "if not (INTERFACE / \"aquasim_interface\" / \"study.py\").is_file():",
      "    sys.exit(f\"AQUASIM Tools not found: {INTERFACE} must contain the folder aquasim_interface with study.py.\\n\"",
      "             \"Download or clone https://github.com/MilanRadko/aquasim-tools and enter that folder in the study builder.\")",
      "sys.path.insert(0, str(INTERFACE))",
      "",
      "from aquasim_interface.study import StudyRunner, load_study  # noqa: E402",
      "",
      "if __name__ == \"__main__\":",
      "    study = load_study(Path(__file__).with_name(\"" + st.name + ".toml\"))",
      "    code = StudyRunner(study, retry=\"--retry\" in sys.argv).execute()",
      "    try:  # effects of the varied constants -> <result folder>/evaluation/report.html",
      "        from aquasim_interface.evaluate import main as evaluate",
      "        evaluate([str(study.result_dir)])",
      "    except Exception as err:  # noqa: BLE001 - the runs are finished; evaluation can be repeated",
      "        print(f\"Evaluation not possible: {err}\")",
      "    sys.exit(code)",
      ""].join("\n");
  }

  function psQuote(s) { return "'" + String(s).replace(/'/g, "''") + "'"; }
  // Joins with the separator the folder already uses (backslash by default, Windows).
  function joinWin(dir, file) {
    dir = String(dir);
    var sep = dir.indexOf("/") >= 0 && dir.indexOf("\\") < 0 ? "/" : "\\";
    return dir.replace(/[\\\/]+$/, "") + sep + file;
  }

  function powershell(st) {
    return "& " + psQuote(st.python || "python") + " " + psQuote(joinWin(st.scriptDir, st.name + ".py"));
  }

  // Command for the evaluation after the study (run in any folder: -m needs the tools folder on the path).
  function evaluateCommand(st) {
    return "& " + psQuote(st.python || "python") + " -c " + psQuote("import sys; sys.path.insert(0, r'" + st.interfaceDir + "'); from aquasim_interface.evaluate import main; sys.exit(main())") +
      " " + psQuote(st.resultDir);
  }

  return { evaluateCommand: evaluateCommand, MIN_GRID: MIN_GRID, values: values, runCount: runCount, runs: runs, estimate: estimate, duration: duration,
           toml: toml, script: script, powershell: powershell, joinWin: joinWin };
})();
if (typeof module !== "undefined" && module.exports) module.exports = StudyCore;
