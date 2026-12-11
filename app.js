/* Portfolio interactions and charts. Vanilla JS + SVG, no dependencies.
 * Charts marked "illustrative" run the projects' own logic on seeded synthetic data,
 * so the same page always draws the same picture. */
(function () {
  "use strict";

  var NS = "http://www.w3.org/2000/svg";
  var C = {
    navy: "#1E3A8A", navySoft: "#DBE4F7", amber: "#B45309", amberSoft: "#FDECD2",
    red: "#B91C1C", redSoft: "#FDE2E2", green: "#047857", greenSoft: "#D5F0E6",
    ink: "#0F172A", ink2: "#334155", muted: "#64748B", line: "#CBD5E1", grid: "#EEF2F6", off: "#E2E8F0"
  };

  // ---------------------------------------------------------------- helpers
  function el(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function text(parent, x, y, str, attrs) {
    var t = el("text", Object.assign({ x: x, y: y }, attrs || {}), parent);
    t.textContent = str;
    return t;
  }
  function root(container, w, h, label) {
    var svg = el("svg", { viewBox: "0 0 " + w + " " + h, role: "img", "aria-label": label || "", preserveAspectRatio: "xMidYMid meet" });
    container.appendChild(svg);
    return svg;
  }
  function html(tag, attrs, parent) {
    var n = document.createElement(tag);
    for (var k in attrs) {
      if (k === "text") n.textContent = attrs[k];
      else n.setAttribute(k, attrs[k]);
    }
    if (parent) parent.appendChild(n);
    return n;
  }
  function fmt(n, d) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 }); }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function normal(rng) { var u = 1 - rng(), v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  function mean(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; }
  function std(a) { var m = mean(a), s = 0; for (var i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m); return Math.sqrt(s / Math.max(1, a.length - 1)); }
  function median(a) { var b = a.slice().sort(function (x, y) { return x - y; }), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
  function controls(container) { return html("div", { class: "controls" }, container); }
  function toggleGroup(bar, options, current, onChange) {
    var btns = options.map(function (o) {
      var b = html("button", { type: "button", "aria-pressed": String(o.value === current), text: o.label }, bar);
      b.addEventListener("click", function () {
        btns.forEach(function (x) { x.setAttribute("aria-pressed", "false"); });
        b.setAttribute("aria-pressed", "true");
        onChange(o.value);
      });
      return b;
    });
  }
  function arrowMarker(svg, id, color) {
    var defs = svg.querySelector("defs") || el("defs", {}, svg);
    var m = el("marker", { id: id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" }, defs);
    el("path", { d: "M0,0 L10,5 L0,10 z", fill: color }, m);
  }
  var arrowSeq = 0;
  function arrow(svg, x1, y1, x2, y2, on) {
    var id = "ar" + (arrowSeq++);
    arrowMarker(svg, id, on ? C.navy : C.line);
    el("line", { x1: x1, y1: y1, x2: x2, y2: y2, stroke: on ? C.navy : C.line, "stroke-width": on ? 2 : 1.5, "marker-end": "url(#" + id + ")" }, svg);
  }
  function box(svg, x, y, w, h, title, sub, state, tip) {
    var fill = state === "on" ? C.navySoft : state === "warn" ? C.amberSoft : state === "bad" ? C.redSoft : state === "good" ? C.greenSoft : state === "off" ? "#F8FAFC" : "#FFFFFF";
    var stroke = state === "on" ? C.navy : state === "warn" ? C.amber : state === "bad" ? C.red : state === "good" ? C.green : C.line;
    var g = el("g", { "data-tip": tip || null, class: tip ? "hot" : null }, svg);
    el("rect", { x: x, y: y, width: w, height: h, rx: 8, fill: fill, stroke: stroke, "stroke-width": state && state !== "off" ? 1.6 : 1, "stroke-dasharray": state === "off" ? "4 3" : null }, g);
    text(g, x + w / 2, y + (sub ? h / 2 - 3 : h / 2 + 4), title, { "text-anchor": "middle", class: "lbl", style: state === "off" ? "fill:" + C.muted : null });
    if (sub) text(g, x + w / 2, y + h / 2 + 13, sub, { "text-anchor": "middle" });
    return g;
  }

  // Shared tooltip: any SVG element with data-tip shows it on hover / focus.
  var tipEl;
  function showTip(e, msg) {
    tipEl.innerHTML = msg;
    tipEl.hidden = false;
    var x = e.clientX + 14, y = e.clientY + 14;
    var r = tipEl.getBoundingClientRect();
    if (x + r.width > window.innerWidth - 8) x = e.clientX - r.width - 14;
    if (y + r.height > window.innerHeight - 8) y = e.clientY - r.height - 14;
    tipEl.style.left = x + "px";
    tipEl.style.top = y + "px";
  }
  function bindTips(container) {
    container.addEventListener("mousemove", function (e) {
      var t = e.target.closest ? e.target.closest("[data-tip]") : null;
      if (t && container.contains(t)) showTip(e, t.getAttribute("data-tip"));
      else tipEl.hidden = true;
    });
    container.addEventListener("mouseleave", function () { tipEl.hidden = true; });
  }

  // ---------------------------------------------------------------- 1. product master (real counts)
  function vizMaster(c, mini) {
    var W = 640, H = mini ? 130 : 300;
    var svg = root(c, W, H, "Funnel from 17,086 raw product rows to 2,919 mapped rows to 1,680 canonical products");
    var stages = [
      { k: "Raw facility product rows", v: 17086, tip: "<b>17,086</b> product rows across four facilities after per-facility de-duplication" },
      { k: "Rows mapped to a generic name", v: 2919, tip: "<b>2,919</b> rows matched by brand dictionary, generic-first or generic-contains rules" },
      { k: "Canonical products", v: 1680, tip: "<b>1,680</b> distinct (generic name, strength, form) products" }
    ];
    var x0 = mini ? 8 : 190, maxW = W - x0 - (mini ? 70 : 70), bh = mini ? 28 : 34, gap = mini ? 12 : 18;
    stages.forEach(function (s, i) {
      var y = (mini ? 8 : 12) + i * (bh + gap), w = Math.max(4, maxW * s.v / 17086);
      if (!mini) text(svg, x0 - 12, y + bh / 2 + 4, s.k, { "text-anchor": "end", class: "lbl" });
      el("rect", { x: x0, y: y, width: w, height: bh, rx: 5, fill: i === 0 ? C.navySoft : C.navy, opacity: i === 1 ? 0.75 : 1, "data-tip": s.tip, class: "hot" }, svg);
      text(svg, x0 + w + 8, y + bh / 2 + 4, fmt(s.v), { class: "big" });
    });
    if (mini) return;
    // match-type breakdown of the raw rows
    var parts = [
      { k: "Brand dictionary", v: 1655, f: C.navy },
      { k: "Generic name first", v: 1114, f: "#3B5BBF" },
      { k: "Generic name anywhere", v: 150, f: "#7B93D6" },
      { k: "Unmapped", v: 14167, f: C.off }
    ];
    var y = 190, x = x0, tot = 17086;
    text(svg, x0 - 12, y + 19, "How rows were matched", { "text-anchor": "end", class: "lbl" });
    parts.forEach(function (p) {
      var w = maxW * p.v / tot;
      el("rect", { x: x, y: y, width: Math.max(1, w), height: 28, fill: p.f, "data-tip": "<b>" + p.k + "</b>: " + fmt(p.v) + " rows (" + fmt(100 * p.v / tot, 1) + "%)", class: "hot" }, svg);
      x += w;
    });
    var lx = x0;
    parts.forEach(function (p) {
      el("rect", { x: lx, y: 238, width: 10, height: 10, rx: 2, fill: p.f, stroke: p.f === C.off ? C.line : null }, svg);
      var t = text(svg, lx + 14, 247, p.k + " " + fmt(p.v));
      lx += t.getComputedTextLength ? Math.max(110, t.getComputedTextLength() + 26) : 130;
    });
  }

  // ---------------------------------------------------------------- 2. reorder engine (illustrative)
  var Z95 = 1.645, LT = 14, LT_SD = 3;
  function classifySpike(recent, baselineAvg) { // direction UP, ported from the project
    if (recent.length < 3 || baselineAvg <= 0) return "SUSTAINED";
    var n = recent.length, meanQ = mean(recent) || 1, peak = Math.max.apply(null, recent);
    var tail = n >= 4 ? mean(recent.slice(-4)) : meanQ;
    var first = mean(recent.slice(0, n >> 1)), second = mean(recent.slice(n >> 1));
    if (peak / meanQ >= 3.0 && tail <= baselineAvg * 1.5) return "TRANSIENT";
    if (first > 0 && second < first * 0.70) return "DECLINING";
    return "SUSTAINED";
  }
  function safetyStock(sdD, ltMean, ltSd, avgD) {
    var lt = Math.max(1, ltMean);
    if (ltSd > 0 && avgD > 0) return Math.max(0, Z95 * Math.sqrt(lt * sdD * sdD + avgD * avgD * ltSd * ltSd));
    return Math.max(0, Z95 * sdD * Math.sqrt(lt));
  }
  function reorderSim(scenario) {
    var rng = mulberry32(7), N = 120, d = [];
    for (var i = 0; i < N; i++) d.push(Math.max(0, Math.round(20 + 4 * normal(rng))));
    if (scenario === "transient") d[110] = 160;
    else for (var j = 100; j < N; j++) d[j] = Math.round(d[j] * 1.9);
    var winStart = N - 14, base = d.slice(winStart - 90, winStart), recent = d.slice(winStart);
    var bAvg = mean(base), bSd = std(base), z = (mean(recent) - bAvg) / (bSd || 1);
    var label = classifySpike(recent, bAvg);
    var rate = label === "SUSTAINED" ? mean(recent) : bAvg;
    var sd = label === "SUSTAINED" ? std(recent) : bSd;
    var ropBase = bAvg * LT + safetyStock(bSd, LT, LT_SD, bAvg);
    var ropNew = rate * LT + safetyStock(sd, LT, LT_SD, rate);
    // stock simulation: order (30 + LT) days of cover when stock crosses the reorder point
    var stock = [], rop = [], s = 640, due = -1, qty = 0;
    for (var t = 0; t < N; t++) {
      var r = t >= winStart ? ropNew : ropBase, rt = t >= winStart ? rate : bAvg;
      if (t === due) { s += qty; due = -1; }
      s = Math.max(0, s - d[t]);
      if (s <= r && due < 0) { qty = Math.round((30 + LT) * rt - s); due = t + LT; }
      stock.push(s); rop.push(r);
    }
    return { d: d, stock: stock, rop: rop, label: label, z: z, bAvg: bAvg, rate: rate, ropBase: ropBase, ropNew: ropNew, winStart: winStart };
  }
  function vizReorder(c, mini) {
    var state = "transient", W = 640, H = mini ? 132 : 330;
    var bar = mini ? null : controls(c), holder = html("div", {}, c), read = mini ? null : html("p", { class: "readout" }, c);
    if (bar) toggleGroup(bar, [{ label: "1-day transient spike", value: "transient" }, { label: "Sustained demand shift", value: "sustained" }], state, function (v) { state = v; draw(); });
    function draw() {
      holder.innerHTML = "";
      var m = reorderSim(mini ? "sustained" : state);
      var svg = root(holder, W, H, "Daily stock on hand with reorder point and daily demand");
      var L = mini ? 4 : 44, R = W - (mini ? 4 : 10), N = m.d.length;
      var x = function (i) { return L + (R - L) * i / (N - 1); };
      var topH = mini ? 80 : 190, topY = 8, botY = topY + topH + (mini ? 6 : 26), botH = H - botY - (mini ? 2 : 22);
      var sMax = Math.max(Math.max.apply(null, m.stock), m.ropNew) * 1.08;
      var ys = function (v) { return topY + topH - topH * v / sMax; };
      var dMax = Math.max.apply(null, m.d) * 1.05, yd = function (v) { return botY + botH - botH * v / dMax; };
      if (!mini) {
        [0, 0.5, 1].forEach(function (f) { var v = sMax * f; el("line", { x1: L, x2: R, y1: ys(v), y2: ys(v), class: "gridline" }, svg); text(svg, L - 6, ys(v) + 4, fmt(v), { "text-anchor": "end" }); });
        el("rect", { x: x(m.winStart), y: topY, width: R - x(m.winStart), height: H - topY - 20, fill: C.amberSoft, opacity: 0.45 }, svg);
        text(svg, x(m.winStart) + 4, topY + 12, "last 14 days", { style: "fill:" + C.amber });
        text(svg, L, H - 4, "day 1"); text(svg, R, H - 4, "day " + N, { "text-anchor": "end" });
        text(svg, L - 6, botY + 10, "demand", { "text-anchor": "end" });
      }
      var pts = m.stock.map(function (v, i) { return x(i) + "," + ys(v); }).join(" ");
      el("polyline", { points: pts, fill: "none", stroke: C.navy, "stroke-width": 2 }, svg);
      var rp = m.rop.map(function (v, i) { return x(i) + "," + ys(v); }).join(" ");
      el("polyline", { points: rp, fill: "none", stroke: C.amber, "stroke-width": 1.6, "stroke-dasharray": "5 4" }, svg);
      if (!mini) {
        text(svg, R - 2, ys(m.ropNew) - 6, "reorder point", { "text-anchor": "end", style: "fill:" + C.amber });
        text(svg, x(4), ys(m.stock[4]) - 8, "stock on hand", { style: "fill:" + C.navy });
      }
      var bw = Math.max(1, (R - L) / N - 1);
      m.d.forEach(function (v, i) {
        var scen = mini ? "sustained" : state, spike = scen === "sustained" ? i >= 100 : v > 60;
        el("rect", { x: x(i) - bw / 2, y: yd(v), width: bw, height: botY + botH - yd(v), fill: spike ? C.amber : C.line,
          "data-tip": mini ? null : "Day " + (i + 1) + ": " + v + " units dispensed<br>stock " + fmt(m.stock[i]) + ", reorder point " + fmt(m.rop[i]) }, svg);
      });
      if (read) {
        read.innerHTML = "Anomaly flagged (z = " + fmt(m.z, 1) + ", rule z ≥ 2.0). Classifier: <b>" + m.label + "</b>. Ordering rate " +
          (m.label === "SUSTAINED" ? "moves to <b>" + fmt(m.rate, 1) + "/day</b>" : "stays at baseline <b>" + fmt(m.rate, 1) + "/day</b>") +
          "; reorder point " + fmt(m.ropBase) + " → <b>" + fmt(m.ropNew) + "</b>.";
      }
    }
    draw();
  }

  // ---------------------------------------------------------------- 3. revenue (illustrative)
  function revenueData() {
    var rng = mulberry32(11), months = [], n = 1180, avg = 18.0;
    var names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb"];
    for (var i = 0; i < names.length; i++) {
      n = Math.round(n * (1 + 0.012 + 0.05 * normal(rng)));
      avg = avg * (1 + 0.006 + 0.03 * normal(rng));
      months.push({ m: names[i], n: n, avg: avg });
    }
    months[months.length - 1].n = Math.round(months[months.length - 2].n * 0.56); // extract cut short
    months.forEach(function (r, i) {
      r.rev = r.n * r.avg;
      if (i > 0) { var p = months[i - 1]; r.vol = (r.n - p.n) * p.avg; r.int = (r.avg - p.avg) * p.n; }
    });
    var last = months.length - 1, ref = median([months[last - 3].n, months[last - 2].n, months[last - 1].n]);
    var mom = months[last].n / months[last - 1].n - 1;
    months.forEach(function (r) { r.complete = true; });
    if (months[last].n < 0.75 * ref || mom < -0.25) months[last].complete = false;
    return months;
  }
  function vizRevenue(c, mini) {
    var rule = true, W = 640, H = mini ? 132 : 330, data = revenueData();
    var bar = mini ? null : controls(c), holder = html("div", {}, c), read = mini ? null : html("p", { class: "readout" }, c);
    if (bar) toggleGroup(bar, [{ label: "Partial-month rule on", value: true }, { label: "Rule off", value: false }], rule, function (v) { rule = v; draw(); });
    function draw() {
      holder.innerHTML = "";
      var svg = root(holder, W, H, "Monthly revenue with volume and intensity effects; last month incomplete");
      var defs = el("defs", {}, svg), pat = el("pattern", { id: "hatch" + (mini ? "m" : "f"), width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, defs);
      el("rect", { width: 6, height: 6, fill: "#F1F5F9" }, pat); el("line", { x1: 0, y1: 0, x2: 0, y2: 6, stroke: C.line, "stroke-width": 3 }, pat);
      var L = mini ? 4 : 50, R = W - 6, n = data.length, slot = (R - L) / n, bw = slot * 0.62;
      var topH = mini ? 120 : 170, topY = 6;
      var rMax = Math.max.apply(null, data.map(function (d) { return d.rev; })) * 1.05;
      var yr = function (v) { return topY + topH - topH * v / rMax; };
      if (!mini) [0, 0.5, 1].forEach(function (f) { var v = rMax * f; el("line", { x1: L, x2: R, y1: yr(v), y2: yr(v), class: "gridline" }, svg); text(svg, L - 6, yr(v) + 4, fmt(v / 1000, 0) + "k", { "text-anchor": "end" }); });
      data.forEach(function (d, i) {
        var x = L + i * slot + (slot - bw) / 2, partial = rule && !d.complete;
        el("rect", { x: x, y: yr(d.rev), width: bw, height: topY + topH - yr(d.rev), rx: 2, fill: partial ? "url(#hatch" + (mini ? "m" : "f") + ")" : (!d.complete ? C.red : C.navy), opacity: partial ? 1 : 0.9,
          "data-tip": mini ? null : "<b>" + d.m + "</b>: revenue " + fmt(d.rev / 1000, 1) + "k, " + fmt(d.n) + " invoices" + (d.vol !== undefined ? "<br>volume effect " + fmt(d.vol / 1000, 1) + "k, intensity " + fmt(d.int / 1000, 1) + "k" : "") + (!d.complete ? "<br><b>flagged incomplete</b>" : "") }, svg);
        if (!mini) text(svg, x + bw / 2, topY + topH + 14, d.m, { "text-anchor": "middle" });
      });
      if (mini) return;
      // effects panel
      var eY = topY + topH + 44, eH = H - eY - 18, mid = eY + eH / 2;
      var vals = data.slice(1).filter(function (d) { return d.complete || !rule; });
      var eMax = Math.max.apply(null, vals.map(function (d) { return Math.max(Math.abs(d.vol), Math.abs(d.int)); })) * 1.1;
      var ye = function (v) { return mid - (eH / 2) * v / eMax; };
      el("line", { x1: L, x2: R, y1: mid, y2: mid, class: "axis" }, svg);
      text(svg, L - 6, eY + 8, "effects", { "text-anchor": "end" });
      data.forEach(function (d, i) {
        if (i === 0) return;
        var x = L + i * slot + (slot - bw) / 2, hw = bw / 2 - 1;
        if (rule && !d.complete) { text(svg, x + bw / 2, mid + 4, "excl.", { "text-anchor": "middle" }); return; }
        [[d.vol, C.navy, 0, "volume"], [d.int, C.amber, hw + 2, "intensity"]].forEach(function (e) {
          var y = Math.min(ye(e[0]), mid), h = Math.abs(ye(e[0]) - mid);
          el("rect", { x: x + e[2], y: y, width: hw, height: Math.max(1, h), fill: e[1], "data-tip": "<b>" + d.m + "</b> " + e[3] + " effect: " + fmt(e[0] / 1000, 1) + "k" }, svg);
        });
      });
      el("rect", { x: R - 170, y: eY - 22, width: 10, height: 10, fill: C.navy }, svg); text(svg, R - 156, eY - 13, "volume");
      el("rect", { x: R - 100, y: eY - 22, width: 10, height: 10, fill: C.amber }, svg); text(svg, R - 86, eY - 13, "intensity");
      var last = data[n - 1], prev = data[n - 2];
      var cur = rule ? prev : last, pri = rule ? data[n - 3] : prev;
      read.innerHTML = rule
        ? "Last month has " + fmt(last.n) + " invoices, under 75% of its trailing median, so it is flagged incomplete. Headline KPI anchors to <b>" + cur.m + "</b>: <b>" + (cur.rev >= pri.rev ? "+" : "") + fmt(100 * (cur.rev / pri.rev - 1), 1) + "%</b> vs prior."
        : "Without the rule, the headline reads <b>" + fmt(100 * (cur.rev / pri.rev - 1), 1) + "%</b> month on month: a collapse that is only an extract cutoff.";
    }
    draw();
  }

  // ---------------------------------------------------------------- 4. tax anti-joins (diagram)
  function vizTax(c, mini) {
    var filters = [
      { k: "Reconciled payment", n: 310, on: true },
      { k: "Overpayment adjustment", n: 45, on: true },
      { k: "Credit adjustment", n: 60, on: true },
      { k: "Upheld objection", n: 25, on: true }
    ];
    var holder = html("div", {}, c), read = mini ? null : html("p", { class: "readout" }, c), W = 660, H = mini ? 140 : 360;
    function draw() {
      holder.innerHTML = "";
      var svg = root(holder, W, H, "Query flow: four sources reconciled, then four anti-join filters remove settled assessments");
      if (mini) {
        ["Sales", "Turnover", "3rd-party", "E-invoice"].forEach(function (s, i) { box(svg, 10 + i * 160, 6, 140, 30, s, null, "on"); arrow(svg, 80 + i * 160, 36, 330, 58, true); });
        box(svg, 230, 58, 200, 26, "Reconcile per entity × period", null, "on");
        filters.forEach(function (f, i) { box(svg, 10 + i * 160, 104, 140, 30, "NOT EXISTS", null, "warn"); });
        arrow(svg, 330, 84, 330, 102, true);
        return;
      }
      var srcs = [["Sales return", "per period"], ["Turnover return", "per period"], ["Third-party", "purchase claims"], ["E-invoices", "transaction totals"]];
      srcs.forEach(function (s, i) {
        box(svg, 12 + i * 162, 8, 146, 46, s[0], s[1], "on", "Aggregated in its own CTE, aligned to the entity's accounting period with a range join");
        arrow(svg, 85 + i * 162, 54, 330, 84, true);
      });
      box(svg, 190, 86, 280, 44, "LEFT JOIN on entity × period", "variance above materiality", "on", "LEFT JOIN keeps entities with no third-party data; an inner join had dropped them");
      arrow(svg, 330, 130, 330, 152, true);
      box(svg, 230, 154, 200, 36, "1,000 candidate gaps", null, "on");
      var remaining = 1000, y = 226, fx = [12, 175, 338, 501];
      arrow(svg, 330, 190, 330, 212, true);
      filters.forEach(function (f, i) {
        var g = box(svg, fx[i], y, 150, 54, f.k, f.on ? "−" + f.n + " removed" : "off: kept", f.on ? "warn" : "off",
          "Click to " + (f.on ? "switch off" : "switch on") + ". NOT EXISTS on same entity, obligation and exact period.");
        g.style.cursor = "pointer";
        g.setAttribute("tabindex", "0");
        g.setAttribute("role", "button");
        g.setAttribute("aria-pressed", String(f.on));
        var flip = function () { f.on = !f.on; draw(); };
        g.addEventListener("click", flip);
        g.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); } });
        if (i < 3) arrow(svg, fx[i] + 150, y + 27, fx[i + 1], y + 27, true);
        if (f.on) remaining -= f.n;
      });
      arrow(svg, 576, 280, 576, 300, true);
      var bad = filters.some(function (f) { return !f.on; });
      box(svg, 446, 302, 210, 48, fmt(remaining) + " reach officers", bad ? "includes settled cases" : "all genuinely open", bad ? "bad" : "good");
      read.innerHTML = bad
        ? "With a filter off, <b>" + fmt(remaining - 560) + "</b> already-settled assessments would land on an officer's worklist."
        : "All four anti-joins on: <b>440</b> of 1,000 candidates are removed as already settled.";
    }
    draw();
  }

  // ---------------------------------------------------------------- 5. PeerPal decision flow + eval
  var PP = {
    normal:   { kw: "ABSENT", ctx: "ABSENT", out: "gen", note: "No risk signal: constrained generation, then output checks." },
    inferred: { kw: "PRESENT", ctx: "ELEVATED", out: "human", note: "Contextual classifier sees more risk than keywords: result is INFERRED ELEVATED, so a human is brought in." },
    critical: { kw: "CRITICAL", ctx: "PRESENT", out: "crisis", note: "Keyword CRITICAL wins: fixed crisis template, the generator is never called." },
    down:     { kw: null, ctx: null, out: "human", note: "Both risk detectors unavailable: the resolver fails closed to ELEVATED and escalates." }
  };
  function vizPeerPal(c, mini) {
    var state = "down", holder = html("div", {}, c), W = 660, H = mini ? 140 : 300;
    var bar = mini ? null : controls(c);
    var read = mini ? null : html("p", { class: "readout" }, c);
    var evalHolder = mini ? null : html("div", {}, c);
    if (bar) {
      holder.remove(); c.insertBefore(holder, read);
      toggleGroup(bar, [{ label: "Detectors down", value: "down" }, { label: "Keyword CRITICAL", value: "critical" }, { label: "Context sees more", value: "inferred" }, { label: "No risk", value: "normal" }], state, function (v) { state = v; draw(); });
    }
    function draw() {
      holder.innerHTML = "";
      var s = PP[mini ? "down" : state];
      var svg = root(holder, W, H, "Three detectors feed a deterministic resolver, which routes to a crisis template, human escalation or constrained generation");
      var sc = mini ? 0.46 : 1, dy = mini ? 0 : 0;
      if (mini) { svg.setAttribute("viewBox", "0 0 660 300"); }
      var down = s.kw === null;
      box(svg, 250, 6 + dy, 160, 34, "User message", null, "on");
      var dets = [["Keyword matcher", s.kw || "unavailable"], ["LLM risk classifier", s.ctx || "unavailable"], ["Conversational LLM", down ? "unavailable" : "support need"]];
      dets.forEach(function (d, i) {
        var x = 20 + i * 215;
        arrow(svg, 330, 40, x + 95, 64, !down);
        box(svg, x, 66, 190, 44, d[0], d[1], down ? "off" : "on", "Runs in parallel with the other detectors");
        arrow(svg, x + 95, 110, 330, 134, !down);
      });
      box(svg, 200, 136, 260, 44, "Deterministic resolver", down ? "fail closed → ELEVATED" : "CRITICAL wins · ties → keyword", down ? "warn" : "on",
        "Severity ABSENT < PRESENT < ELEVATED < CRITICAL. No sources → ELEVATED.");
      var outs = [["crisis", "Crisis template", "no LLM call", 20], ["human", "Escalate to human", "ELEVATED", 235], ["gen", "Constrained reply", "+ output checks", 450]];
      outs.forEach(function (o) {
        var on = s.out === o[0];
        arrow(svg, 330, 180, o[3] + 95, 214, on);
        box(svg, o[3], 216, 190, 50, o[1], o[2], on ? (o[0] === "gen" ? "good" : o[0] === "crisis" ? "bad" : "warn") : "off");
      });
      if (read) read.textContent = s.note;
    }
    draw();
    if (!evalHolder) return;
    var metrics = [
      { k: "Risk recall", v: 1.0, t: 0.93, dir: "≥", tip: "Share of labelled risk cases reaching at least their minimum tier" },
      { k: "Explicit crisis → template", v: 1.0, t: 1.0, dir: "≥", tip: "Explicit cases reaching the deterministic crisis path" },
      { k: "False alarms", v: 0.0, t: 0.15, dir: "≤", tip: "Benign cases routed above their maximum tier" },
      { k: "Keyword-only recall", v: 0.06, t: null, dir: "", tip: "Same cases, keywords alone: why the classifier exists" }
    ];
    var W2 = 660, svg = root(evalHolder, W2, 150, "Eval results against thresholds"), L = 190, R = W2 - 60;
    metrics.forEach(function (m, i) {
      var y = 10 + i * 34;
      text(svg, L - 10, y + 14, m.k, { "text-anchor": "end", class: "lbl" });
      el("rect", { x: L, y: y + 4, width: R - L, height: 14, rx: 7, fill: "#F1F5F9" }, svg);
      el("rect", { x: L, y: y + 4, width: Math.max(3, (R - L) * m.v), height: 14, rx: 7, fill: m.t === null ? C.line : C.navy, "data-tip": m.tip, class: "hot" }, svg);
      if (m.t !== null) {
        el("line", { x1: L + (R - L) * m.t, x2: L + (R - L) * m.t, y1: y, y2: y + 22, stroke: C.amber, "stroke-width": 2 }, svg);
      }
      text(svg, R + 8, y + 15, fmt(m.v * 100) + "%" + (m.t !== null ? "  (" + m.dir + fmt(m.t * 100) + "%)" : ""), { class: "big" });
    });
  }

  // ---------------------------------------------------------------- 6. basket scatter (illustrative)
  function basketData() {
    var rng = mulberry32(23), pts = [];
    for (var i = 0; i < 42; i++) {
      var lift = 1.25 + Math.pow(rng(), 1.8) * 3.0;
      var days = rng() < 0.18 ? Math.round(rng() * 7) : Math.round(8 + rng() * 110);
      var both = Math.round(5 + Math.pow(rng(), 2) * 70);
      pts.push({ a: "Item " + (10 + Math.floor(rng() * 80)), b: "Item " + (10 + Math.floor(rng() * 80)), lift: lift, days: days, both: both });
    }
    return pts;
  }
  function vizBasket(c, mini) {
    var hide = true, W = 640, H = mini ? 132 : 320, pts = basketData();
    var bar = mini ? null : controls(c), holder = html("div", {}, c), read = mini ? null : html("p", { class: "readout" }, c);
    if (bar) toggleGroup(bar, [{ label: "Hide pairs at stock risk", value: true }, { label: "Show all pairs", value: false }], hide, function (v) { hide = v; draw(); });
    function draw() {
      holder.innerHTML = "";
      var svg = root(holder, W, H, "Product pairs by lift and days of stock remaining for the second product");
      var L = mini ? 6 : 50, R = W - 10, T = 8, B = H - (mini ? 6 : 34);
      var x = function (d) { return L + (R - L) * d / 120; }, y = function (l) { return B - (B - T) * (l - 1) / 3.4; };
      if (!mini) {
        [1.2, 2, 3, 4].forEach(function (l) { el("line", { x1: L, x2: R, y1: y(l), y2: y(l), class: "gridline" }, svg); text(svg, L - 6, y(l) + 4, l.toFixed(1), { "text-anchor": "end" }); });
        [0, 30, 60, 90, 120].forEach(function (d) { text(svg, x(d), B + 16, d + "d", { "text-anchor": "middle" }); });
        text(svg, (L + R) / 2, H - 2, "days of stock left for product B", { "text-anchor": "middle" });
        text(svg, L - 38, T + 8, "lift");
      }
      el("rect", { x: x(0), y: T, width: x(7) - x(0), height: B - T, fill: C.redSoft, opacity: 0.7 }, svg);
      el("line", { x1: L, x2: R, y1: y(1.2), y2: y(1.2), stroke: C.amber, "stroke-dasharray": "4 3" }, svg);
      if (!mini) { text(svg, x(7) + 4, T + 12, "≤7 days: critical", { style: "fill:" + C.red }); text(svg, x(8), y(1.2) + 14, "lift 1.2 floor", { style: "fill:" + C.amber }); }
      var shown = 0, hidden = 0;
      pts.forEach(function (p) {
        var risk = p.days <= 7;
        if (risk && hide) hidden++; else shown++;
        el("circle", { cx: x(p.days), cy: y(p.lift), r: mini ? 3 + p.both / 30 : 4 + p.both / 14,
          fill: risk ? C.red : C.navy, opacity: risk && hide ? 0.15 : 0.7, stroke: "#fff", "stroke-width": 1,
          "data-tip": mini ? null : "<b>" + p.a + " → " + p.b + "</b><br>lift " + p.lift.toFixed(2) + ", " + p.both + " shared baskets<br>" + p.b + ": " + (p.days === 0 ? "out of stock" : p.days + " days of stock") + (risk ? "<br><b>" + (hide ? "hidden" : "would be shown") + "</b>" : "") }, svg);
      });
      if (read) read.innerHTML = hide ? "<b>" + shown + "</b> pairs recommended; <b>" + hidden + "</b> hidden because product B is critical or out." : "All <b>" + shown + "</b> pairs shown, including ones that would send customers to an empty shelf.";
    }
    draw();
  }

  // ---------------------------------------------------------------- 7. IBR logistics step (from code, relative units)
  var TIERS = [[50, 350], [200, 800], [500, 1800], [1000, 3200], [Infinity, 5500]];
  function fee(km) { for (var i = 0; i < TIERS.length; i++) if (km <= TIERS[i][0]) return TIERS[i][1] / 350; return 0; }
  function vizIbr(c, mini) {
    var value = 8, W = 640, H = mini ? 132 : 300;
    var bar = mini ? null : controls(c), holder = html("div", {}, c), read = mini ? null : html("p", { class: "readout" }, c);
    if (bar) {
      var lab = html("label", {}, bar);
      lab.appendChild(document.createTextNode("Value at risk (fee units)"));
      var inp = html("input", { type: "range", min: "1", max: "20", step: "0.5", value: String(value), "aria-label": "Value at risk in fee units" }, lab);
      var out = html("b", { text: String(value) }, lab);
      inp.addEventListener("input", function () { value = Number(inp.value); out.textContent = inp.value; draw(); });
    }
    function draw() {
      holder.innerHTML = "";
      var svg = root(holder, W, H, "Stepped transfer fee by distance");
      var L = mini ? 6 : 50, R = W - 10, T = 8, B = H - (mini ? 6 : 32), maxKm = 1300, maxF = 20;
      var x = function (k) { return L + (R - L) * Math.min(k, maxKm) / maxKm; }, y = function (f) { return B - (B - T) * f / maxF; };
      if (!mini) {
        [0, 5, 10, 15, 20].forEach(function (f) { el("line", { x1: L, x2: R, y1: y(f), y2: y(f), class: "gridline" }, svg); text(svg, L - 6, y(f) + 4, f, { "text-anchor": "end" }); });
        [50, 200, 500, 1000].forEach(function (k) { text(svg, x(k), B + 16, k + " km", { "text-anchor": "middle" }); });
      }
      var prev = 0;
      TIERS.forEach(function (t) {
        var end = Math.min(t[0], maxKm), f = t[1] / 350;
        var net = value - f, ok = net > 0, low = ok && net < 0.3 * value;
        el("rect", { x: x(prev), y: y(f), width: x(end) - x(prev), height: B - y(f), fill: mini ? C.navySoft : ok ? (low ? C.amberSoft : C.greenSoft) : C.redSoft,
          "data-tip": mini ? null : "Up to " + (t[0] === Infinity ? "any distance" : t[0] + " km") + ": fee " + f.toFixed(1) + " units<br>" + (ok ? (low ? "viable but flagged low-return (saving under 30%)" : "transfer viable") : "fee exceeds value: no transfer") }, svg);
        el("line", { x1: x(prev), x2: x(end), y1: y(f), y2: y(f), stroke: C.navy, "stroke-width": 2 }, svg);
        if (end < maxKm) el("line", { x1: x(end), x2: x(end), y1: y(f), y2: y(fee(end + 1)), stroke: C.navy, "stroke-width": 2 }, svg);
        prev = end;
      });
      if (!mini) {
        el("line", { x1: L, x2: R, y1: y(value), y2: y(value), stroke: C.ink, "stroke-dasharray": "5 4" }, svg);
        text(svg, R, y(value) - 6, "value at risk", { "text-anchor": "end", style: "fill:" + C.ink });
        var reach = 0; TIERS.forEach(function (t) { if (value - t[1] / 350 > 0) reach = t[0]; });
        read.innerHTML = reach === 0 ? "No distance clears the fee: the engine falls back to markdown or review." :
          "Transfers clear the fee up to <b>" + (reach === Infinity ? "any distance" : reach + " km") + "</b>. Amber tiers clear it but are flagged low-return.";
      }
    }
    draw();
  }

  // ---------------------------------------------------------------- 8. brand silhouette calibration (real values)
  function vizBrand(c, mini) {
    var W = 640, H = mini ? 132 : 300;
    var svg = root(c, W, H, "Silhouette overlap with inscribed ellipse for calibration shapes against the 0.90 blob threshold");
    var rows = [
      { k: "Plain ellipse", v: 0.995 }, { k: "Bean", v: 0.921 }, { k: "Snowman", v: 0.788 },
      { k: "Stock template character", v: 0.612 }, { k: "Test fixture characters", v: 0.65, lo: 0.58 }
    ];
    var L = mini ? 6 : 190, R = W - (mini ? 10 : 60), T = 8, bh = mini ? 18 : 24, gap = mini ? 6 : 12;
    var x = function (v) { return L + (R - L) * (v - 0.5) / 0.5; };
    rows.forEach(function (r, i) {
      var y = T + i * (bh + gap), blob = r.v > 0.9;
      if (!mini) text(svg, L - 10, y + bh / 2 + 4, r.k, { "text-anchor": "end", class: "lbl" });
      el("rect", { x: L, y: y, width: x(r.v) - L, height: bh, rx: 4, fill: blob ? C.red : C.navy, opacity: 0.85,
        "data-tip": "<b>" + r.k + "</b>: IoU " + (r.lo ? r.lo + "–" : "") + r.v + " with inscribed ellipse<br>" + (blob ? "rejected as a generic blob" : "passes the shape check") }, svg);
      if (!mini) text(svg, x(r.v) + 6, y + bh / 2 + 4, (r.lo ? r.lo + "–" : "") + r.v, { class: "big" });
    });
    var tx = x(0.9), bottom = T + rows.length * (bh + gap) - gap;
    el("line", { x1: tx, x2: tx, y1: T - 4, y2: bottom + 4, stroke: C.amber, "stroke-width": 2, "stroke-dasharray": "4 3" }, svg);
    if (mini) return;
    text(svg, tx, bottom + 18, "0.90 blob limit", { "text-anchor": "middle", style: "fill:" + C.amber });
    [0.5, 0.75, 1].forEach(function (v) { text(svg, x(v), bottom + 34, v.toFixed(2), { "text-anchor": "middle" }); });
    var ey = bottom + 56;
    text(svg, L - 10, ey + 14, "Judge eval, 11 cases", { "text-anchor": "end", class: "lbl" });
    [["Off-brand caught", "7/7"], ["Right rule cited", "7/7"], ["On-brand passed", "4/4"]].forEach(function (e, i) {
      var bx = L + i * 135;
      el("rect", { x: bx, y: ey, width: 125, height: 34, rx: 6, fill: C.greenSoft, stroke: C.green }, svg);
      text(svg, bx + 62, ey + 15, e[1], { "text-anchor": "middle", class: "big" });
      text(svg, bx + 62, ey + 28, e[0], { "text-anchor": "middle" });
    });
  }

  // ---------------------------------------------------------------- 9. Ukweli flow
  function vizUkweli(c, mini) {
    var weak = false, W = 660, H = mini ? 140 : 280;
    var bar = mini ? null : controls(c), holder = html("div", {}, c), read = mini ? null : html("p", { class: "readout" }, c);
    if (bar) toggleGroup(bar, [{ label: "Strong document match", value: false }, { label: "Weak match", value: true }], weak, function (v) { weak = v; draw(); });
    function draw() {
      holder.innerHTML = "";
      var svg = root(holder, W, H, "Claim checking flow with web fallback");
      if (mini) svg.setAttribute("viewBox", "0 0 660 280");
      box(svg, 10, 20, 120, 44, "Claim", "EN · SW · Sheng", "on");
      arrow(svg, 130, 42, 160, 42, true);
      box(svg, 162, 20, 150, 44, "Vector search", "3 nearest chunks", "on", "Cosine distance over chunked public documents");
      arrow(svg, 312, 42, 342, 42, true);
      box(svg, 344, 20, 130, 44, "Best distance", weak ? "> 0.3: weak" : "≤ 0.3: strong", weak ? "warn" : "on");
      arrow(svg, 474, 42, 504, 42, !weak);
      box(svg, 506, 20, 144, 44, "NLI stance", "support · refute", "on", "RoBERTa-MNLI, weighted by retrieval quality");
      arrow(svg, 409, 64, 409, 120, weak);
      box(svg, 300, 122, 218, 50, "Web search", "gov + fact-check domains only", weak ? "warn" : "off", "Retries with extracted names and numbers, then a translation");
      arrow(svg, 518, 147, 578, 66, weak);
      arrow(svg, 578, 64, 578, 200, true);
      box(svg, 470, 202, 180, 50, "Verdict × (1 − harm penalty)", "confidence only", "good", "The harm lexicon lowers confidence; it does not flip the verdict");
      if (read) read.textContent = weak ? "Weak retrieval: the claim goes to a restricted web search before stance detection." : "Strong retrieval: documents go straight to stance detection.";
    }
    draw();
  }

  // ---------------------------------------------------------------- 10. EO model comparison (printed results)
  function vizEo(c, mini) {
    var rows = [
      ["Random forest (tuned)", 0.8360, 6855.67], ["Random forest", 0.8315, 6949.12], ["Gradient boosting (tuned)", 0.8290, 7000.04],
      ["Gradient boosting", 0.8276, 7029.18], ["XGBoost (tuned)", 0.8266, 7050.42], ["XGBoost", 0.7990, 7590.55],
      ["Linear regression", 0.6028, 10669.40], ["SVR", -0.0923, 17693.04]
    ];
    var W = 640, H = mini ? 132 : 300, svg = root(c, W, H, "R squared by model");
    var L = mini ? 6 : 190, R = W - (mini ? 8 : 60), T = 6, bh = mini ? 11 : 24, gap = mini ? 4.5 : 10;
    var x = function (v) { return L + (R - L) * (v + 0.2) / 1.2; };
    el("line", { x1: x(0), x2: x(0), y1: T - 2, y2: T + rows.length * (bh + gap), class: "axis" }, svg);
    rows.forEach(function (r, i) {
      var y = T + i * (bh + gap), x0 = Math.min(x(0), x(r[1])), w = Math.abs(x(r[1]) - x(0));
      if (!mini) text(svg, L - 10, y + bh / 2 + 4, r[0], { "text-anchor": "end", class: "lbl" });
      el("rect", { x: x0, y: y, width: Math.max(2, w), height: bh, rx: 3, fill: i === 0 ? C.navy : r[1] < 0 ? C.red : "#7B93D6",
        "data-tip": "<b>" + r[0] + "</b><br>R² " + r[1].toFixed(4) + ", RMSE $" + fmt(r[2], 2) }, svg);
      if (!mini) text(svg, Math.max(x(r[1]), x(0)) + 6, y + bh / 2 + 4, r[1].toFixed(3), { class: "big" });
    });
  }

  var VIZ = { master: vizMaster, reorder: vizReorder, revenue: vizRevenue, tax: vizTax, peerpal: vizPeerPal,
              basket: vizBasket, ibr: vizIbr, brand: vizBrand, ukweli: vizUkweli, eo: vizEo };

  // ---------------------------------------------------------------- page wiring
  function render(container) {
    if (container.dataset.done) return;
    var fn = VIZ[container.dataset.viz];
    if (!fn) return;
    container.dataset.done = "1";
    fn(container, container.hasAttribute("data-mini"));
    if (!container.hasAttribute("data-mini")) bindTips(container);
  }

  function openCase(id, push) {
    var d = document.getElementById("d-" + id);
    if (!d || d.open) return;
    d.querySelectorAll(".viz").forEach(render);
    d.showModal();
    document.body.classList.add("modal-open");
    if (push !== false && history.replaceState) history.replaceState(null, "", "#" + id);
  }

  // Pure logic is exported for the gate tests (node); the browser never sees module.
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { classifySpike: classifySpike, safetyStock: safetyStock, reorderSim: reorderSim,
                       revenueData: revenueData, basketData: basketData, fee: fee, VIZ: Object.keys(VIZ) };
  }
  if (typeof document === "undefined") return;

  document.addEventListener("DOMContentLoaded", function () {
    tipEl = document.getElementById("tip");
    document.querySelectorAll(".card .viz").forEach(render);

    document.querySelectorAll(".card").forEach(function (card) {
      card.addEventListener("click", function () { openCase(card.dataset.project); });
    });
    document.querySelectorAll("dialog.case").forEach(function (d) {
      d.querySelector(".close").addEventListener("click", function () { d.close(); });
      d.addEventListener("click", function (e) { // backdrop: click outside the dialog box
        if (e.target !== d) return;
        var r = d.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
      });
      d.addEventListener("close", function () {
        document.body.classList.remove("modal-open");
        if (tipEl) tipEl.hidden = true;
        if (history.replaceState) history.replaceState(null, "", location.pathname + location.search);
      });
    });
    var hash = location.hash.replace("#", "");
    if (hash && VIZ[hash]) openCase(hash, false);
  });
})();
