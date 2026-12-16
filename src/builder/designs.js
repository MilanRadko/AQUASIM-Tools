// AI provenance: Anthropic Claude | Model: Claude Opus 5.5 | Contribution: AI-generated | Generated: 2026-12-16T22:00:00Z | Human review: pending
// Designs of experiments for the study builder (no DOM, testable in Node).
// Coded designs: factorial-type designs use levels -1 / 0 / +1 (low / centre / high);
// space-filling and screening designs (Latin hypercube, Morris) use the unit interval 0…1.
// Every design returns {coded: [[...], ...], scale: "pm1" | "unit", info: {...}, meta: [{...}]}.
var Designs = (function () {
  "use strict";

  // ------------------------------------------------------------- helpers
  function fullFactorial2(m) {               // 2^m runs in standard order, levels ±1
    var out = [];
    for (var i = 0; i < Math.pow(2, m); i++) {
      var row = [];
      for (var j = 0; j < m; j++) row.push((i >> j) & 1 ? 1 : -1);
      out.push(row);
    }
    return out;
  }
  function rng(seed) {                        // mulberry32, reproducible
    var a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, r) {
    for (var i = arr.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
    return arr;
  }
  var LETTERS = "ABCDEFGHJKLMNOPQRSTUVWXYZ";   // I is skipped, as usual in DoE tables

  // --------------------------------------------------- fractional factorial
  // Generators of 2^(k-p) designs (Montgomery, Design and Analysis of Experiments,
  // table of selected fractional factorials). The resolution is computed from the
  // generators below, not taken from the table.
  var GENERATORS = {
    "3-1": ["AB"], "4-1": ["ABC"], "5-1": ["ABCD"], "5-2": ["AB", "AC"],
    "6-1": ["ABCDE"], "6-2": ["ABC", "BCD"], "6-3": ["AB", "AC", "BC"],
    "7-1": ["ABCDEF"], "7-2": ["ABCD", "ABDE"], "7-3": ["ABC", "BCD", "ACD"], "7-4": ["AB", "AC", "BC", "ABC"],
    "8-2": ["ABCD", "ABEF"], "8-3": ["ABC", "ABD", "BCDE"], "8-4": ["BCD", "ACD", "ABC", "ABD"],
    "9-3": ["ABCD", "ACEF", "CDEF"], "9-4": ["BCDE", "ACDE", "ABDE", "ABCE"], "9-5": ["ABC", "BCD", "ACD", "ABD", "ABCD"],
    "10-4": ["BCDF", "ACDF", "ABDE", "ABCE"], "10-5": ["ABCD", "ABCE", "ABDE", "ACDE", "BCDE"], "10-6": ["ABC", "BCD", "ACD", "ABD", "ABCD", "AB"],
    "11-5": ["CDE", "ABCD", "ABF", "BDEF", "ADEF"], "11-6": ["ABC", "BCD", "CDE", "ACD", "ADE", "BDE"], "11-7": ["ABC", "BCD", "ACD", "ABD", "ABCD", "AB", "AC"]
  };
  function wordMask(word, extra) {
    var m = 0;
    for (var i = 0; i < word.length; i++) m |= 1 << LETTERS.indexOf(word[i]);
    if (extra != null) m |= 1 << extra;
    return m;
  }
  function popcount(x) { var c = 0; while (x) { c += x & 1; x >>>= 1; } return c; }
  // Defining relation and resolution of a 2^(k-p) design.
  function resolution(k, p, gens) {
    var words = gens.map(function (g, i) { return wordMask(g, k - p + i); });
    var res = Infinity, shortest = [];
    for (var s = 1; s < Math.pow(2, p); s++) {
      var w = 0;
      for (var i = 0; i < p; i++) if ((s >> i) & 1) w ^= words[i];
      var len = popcount(w);
      if (len < res) { res = len; shortest = []; }
      if (len === res) shortest.push(w);
    }
    return { resolution: res, words: shortest.map(function (w) {
      var t = ""; for (var i = 0; i < 25; i++) if ((w >> i) & 1) t += LETTERS[i]; return t;
    }) };
  }
  function fractionOptions(k) {
    var out = [{ p: 0, runs: Math.pow(2, k), resolution: Infinity }];
    Object.keys(GENERATORS).forEach(function (key) {
      var kp = key.split("-").map(Number);
      if (kp[0] === k) out.push({ p: kp[1], runs: Math.pow(2, k - kp[1]), resolution: resolution(k, kp[1], GENERATORS[key]).resolution });
    });
    return out.sort(function (a, b) { return b.runs - a.runs; });
  }
  function fractional(k, p) {
    if (k < 2) throw new Error("A two-level design needs at least 2 factors.");
    if (!p) return { coded: fullFactorial2(k), scale: "pm1", info: { runs: Math.pow(2, k), resolution: Infinity, generators: [] }, meta: [] };
    var gens = GENERATORS[k + "-" + p];
    if (!gens) throw new Error("No 2^(" + k + "-" + p + ") design available.");
    var base = fullFactorial2(k - p);
    var coded = base.map(function (row) {
      return row.concat(gens.map(function (g) {
        return g.split("").reduce(function (prod, letter) { return prod * row[LETTERS.indexOf(letter)]; }, 1);
      }));
    });
    var r = resolution(k, p, gens);
    return { coded: coded, scale: "pm1", meta: [],
      info: { runs: coded.length, resolution: r.resolution, shortestWords: r.words,
              generators: gens.map(function (g, i) { return LETTERS[k - p + i] + " = " + g; }) } };
  }
  function resolutionText(res) {
    if (res === Infinity) return "full factorial: all main effects and interactions can be estimated";
    if (res <= 2) return "resolution " + res + ": main effects are confounded with each other – not usable";
    if (res === 3) return "resolution III: main effects are free of each other but aliased with two-factor interactions (screening only)";
    if (res === 4) return "resolution IV: main effects are free of two-factor interactions; two-factor interactions are aliased with each other";
    return "resolution " + (res === 5 ? "V" : res === 6 ? "VI" : res === 7 ? "VII" : res) + ": main effects and two-factor interactions can be estimated separately";
  }

  // -------------------------------------------------------- Plackett–Burman
  // First rows of the cyclic designs (Plackett & Burman 1946); 8, 16 and 32 runs from
  // Sylvester–Hadamard matrices. Orthogonality is checked in the tests.
  var PB_ROWS = {
    12: "++-+++---+-",
    20: "++--++++-+-+----++-",
    24: "+++++-+-++--++--+-+----"
  };
  function hadamard(n) {
    var h = [[1]];
    while (h.length < n) h = h.map(function (r) { return r.concat(r); }).concat(h.map(function (r) { return r.concat(r.map(function (x) { return -x; })); }));
    return h;
  }
  function plackettBurman(k) {
    var sizes = [8, 12, 16, 20, 24, 32];
    var n = sizes.filter(function (s) { return s >= k + 1; })[0];
    if (!n) throw new Error("Plackett–Burman designs are available for up to 31 factors.");
    var rows;
    if (PB_ROWS[n]) {
      var g = PB_ROWS[n].split("").map(function (c) { return c === "+" ? 1 : -1; });
      rows = [];
      for (var i = 0; i < n - 1; i++) rows.push(g.slice(n - 1 - i).concat(g.slice(0, n - 1 - i)));
      rows.push(g.map(function () { return -1; }));
    } else {
      rows = hadamard(n).map(function (r) { return r.slice(1); });
    }
    var coded = rows.map(function (r) { return r.slice(0, k); });
    return { coded: coded, scale: "pm1", meta: [], info: { runs: n, columns: n - 1, unused: n - 1 - k } };
  }

  // ------------------------------------------------------------ Box–Behnken
  function boxBehnken(k) {
    if (k < 3 || k > 5) throw new Error("Box–Behnken designs here: 3 to 5 factors.");
    var coded = [];
    for (var a = 0; a < k; a++) for (var b = a + 1; b < k; b++)
      fullFactorial2(2).forEach(function (pm) { var row = []; for (var j = 0; j < k; j++) row.push(0); row[a] = pm[0]; row[b] = pm[1]; coded.push(row); });
    var c = []; for (var j = 0; j < k; j++) c.push(0); coded.push(c);
    return { coded: coded, scale: "pm1", meta: [], info: { runs: coded.length, levels: 3 } };
  }

  // -------------------------------------------- central composite (face-centred)
  function centralComposite(k) {
    if (k < 2 || k > 8) throw new Error("Central composite designs here: 2 to 8 factors.");
    var part = k <= 5 ? fractional(k, 0) : fractional(k, k === 8 ? 2 : 1);
    var coded = part.coded.slice();
    for (var j = 0; j < k; j++) [-1, 1].forEach(function (s) { var row = []; for (var i = 0; i < k; i++) row.push(i === j ? s : 0); coded.push(row); });
    var c = []; for (var i = 0; i < k; i++) c.push(0); coded.push(c);
    return { coded: coded, scale: "pm1", meta: [], info: { runs: coded.length, factorial: part.coded.length, axial: 2 * k, levels: 3,
      resolution: part.info.resolution } };
  }

  // ---------------------------------------------------------- Latin hypercube
  // n points, maximin (largest smallest distance) of `tries` random hypercubes, cell centres.
  function latinHypercube(k, n, seed, tries) {
    if (n < 2) throw new Error("A Latin hypercube needs at least 2 runs.");
    var r = rng(seed || 1), best = null, bestD = -1;
    for (var t = 0; t < (tries || 200); t++) {
      var cols = [];
      for (var j = 0; j < k; j++) { var perm = []; for (var i = 0; i < n; i++) perm.push(i); cols.push(shuffle(perm, r)); }
      var pts = [];
      for (var i2 = 0; i2 < n; i2++) pts.push(cols.map(function (c) { return (c[i2] + 0.5) / n; }));
      var dmin = Infinity;
      for (var a = 0; a < n; a++) for (var b = a + 1; b < n; b++) {
        var d = 0; for (var q = 0; q < k; q++) d += Math.pow(pts[a][q] - pts[b][q], 2);
        if (d < dmin) dmin = d;
      }
      if (dmin > bestD) { bestD = dmin; best = pts; }
    }
    return { coded: best, scale: "unit", meta: [], info: { runs: n, seed: seed || 1, minDistance: Math.sqrt(bestD) } };
  }

  // ------------------------------------------------------------------ Morris
  // r trajectories of k+1 points on a p-level grid (Morris 1991); step Δ = p / (2 (p − 1)).
  function morris(k, r, levels, seed) {
    var p = levels || 4, delta = p / (2 * (p - 1)), rnd = rng(seed || 1);
    var coded = [], meta = [];
    var low = []; for (var l = 0; l <= p - 1; l++) if (l / (p - 1) + delta <= 1 + 1e-12) low.push(l / (p - 1));
    for (var t = 0; t < r; t++) {
      var x = [], dir = [];
      for (var j = 0; j < k; j++) {
        var base = low[Math.floor(rnd() * low.length)];
        if (rnd() < 0.5) { x.push(base); dir.push(1); } else { x.push(base + delta); dir.push(-1); }
      }
      var order = shuffle(Array.apply(null, { length: k }).map(function (_, i) { return i; }), rnd);
      coded.push(x.slice()); meta.push({ trajectory: t + 1, step: 0, factor: "" });
      order.forEach(function (j, s) {
        x[j] = Math.round((x[j] + dir[j] * delta) * 1e12) / 1e12;
        coded.push(x.slice()); meta.push({ trajectory: t + 1, step: s + 1, factorIndex: j });
      });
    }
    return { coded: coded, scale: "unit", meta: meta, info: { runs: r * (k + 1), trajectories: r, levels: p, delta: delta, seed: seed || 1 } };
  }

  // ------------------------------------------------------------- one at a time
  function oneAtATime(k) {
    var coded = [[]], meta = [{ changed: "" }];
    for (var j = 0; j < k; j++) coded[0].push(null);       // null = model value
    for (var j2 = 0; j2 < k; j2++) [-1, 1].forEach(function (s) {
      var row = coded[0].slice(); row[j2] = s; coded.push(row); meta.push({ factorIndex: j2, level: s });
    });
    return { coded: coded, scale: "pm1", meta: meta, info: { runs: 1 + 2 * k } };
  }

  // ----------------------------------------------------------- coded → values
  // f: {low, high, log, base}; base = value in the model (for one-at-a-time)
  function sig(x) { return Number(x.toPrecision(6)); }
  function decode(level, f, scale) {
    if (level == null) return f.base;
    var u = scale === "unit" ? level : (level + 1) / 2;
    return sig(f.log ? f.low * Math.pow(f.high / f.low, u) : f.low + u * (f.high - f.low));
  }

  var TYPES = [
    { id: "full", label: "Full factorial (all combinations of the values)" },
    { id: "oat", label: "One at a time (model values; each factor low and high)" },
    { id: "fractional", label: "Two-level fractional factorial (screening, interactions)" },
    { id: "pb", label: "Plackett–Burman (screening of many factors)" },
    { id: "bbd", label: "Box–Behnken (response surface, 3–5 factors)" },
    { id: "ccd", label: "Central composite, face-centred (response surface, 2–8 factors)" },
    { id: "lhs", label: "Latin hypercube (space-filling, any number of runs)" },
    { id: "morris", label: "Morris (global sensitivity screening)" }
  ];

  // spec: {type, p, runs, seed, trajectories, levels}; factors: [{low, high, log, base}]
  function make(spec, factors) {
    var k = factors.length;
    if (!k) throw new Error("Tick at least one constant.");
    var d;
    switch (spec.type) {
      case "oat": d = oneAtATime(k); break;
      case "fractional": d = fractional(k, spec.p || 0); break;
      case "pb": d = plackettBurman(k); break;
      case "bbd": d = boxBehnken(k); break;
      case "ccd": d = centralComposite(k); break;
      case "lhs": d = latinHypercube(k, spec.runs || 10 * k, spec.seed || 1, 200); break;
      case "morris": d = morris(k, spec.trajectories || 10, spec.levels || 4, spec.seed || 1); break;
      default: throw new Error("Unknown design " + spec.type);
    }
    d.values = d.coded.map(function (row) { return row.map(function (lv, j) { return decode(lv, factors[j], d.scale); }); });
    return d;
  }

  return { TYPES: TYPES, make: make, fractional: fractional, fractionOptions: fractionOptions, resolution: resolution,
           resolutionText: resolutionText, plackettBurman: plackettBurman, boxBehnken: boxBehnken,
           centralComposite: centralComposite, latinHypercube: latinHypercube, morris: morris, oneAtATime: oneAtATime,
           decode: decode, GENERATORS: GENERATORS, LETTERS: LETTERS };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Designs;
