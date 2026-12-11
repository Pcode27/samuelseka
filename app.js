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
    var svg = root(c, W, H, "Funnel from 17,086 product rows to 2,919 mapped rows to 1,680 canonical products");
    var stages = [
      { k: "Product rows, four facilities", v: 17086, tip: "<b>17,086</b> product rows across four facilities after per-facility de-duplication" },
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

  // ---------------------------------------------------------------- 3. hospital revenue (illustrative)

  function revenueData() {
    var rng = mulberry32(11), months = [], n = 640, avg = 18.0;
    var names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb"];
    for (var i = 0; i < names.length; i++) {
      n = Math.round(n * (1 + 0.012 + 0.05 * normal(rng)));
      avg = avg * (1 + 0.006 + 0.03 * normal(rng));
      months.push({ m: names[i], n: n, avg: avg });
    }
    months[months.length - 1].n = Math.round(months[months.length - 2].n * 0.56); // extract cut short
    months.forEach(function (r, i) {
      r.rev = r.n * r.avg / 1000; // KES millions
      if (i > 0) { var p = months[i - 1]; r.vol = (r.n - p.n) * p.avg / 1000; r.int = (r.avg - p.avg) * p.n / 1000; }
      var w = months.slice(Math.max(0, i - 2), i + 1);
      r.roll3 = mean(w.map(function (x) { return x.n * x.avg / 1000; }));
    });
    var last = months.length - 1, ref = median([months[last - 3].n, months[last - 2].n, months[last - 1].n]);
    var mom = months[last].n / months[last - 1].n - 1;
    months.forEach(function (r) { r.complete = true; });
    if (months[last].n < 0.75 * ref || mom < -0.25) months[last].complete = false;
    return months;
  }
  // Exposure counted once: open receivables are a balance, leakage is a flow, unknown payer is a subset.
  function exposureBridge(e) {
    var flow = e.pharmacy + e.theatre + e.credit;
    return { totalAr: e.pending + e.submitted, flow: flow, attributedPending: e.pending - e.unknownPending,
             recoverableInternal: e.pending + flow, totalExposure: e.pending + e.submitted + flow,
             doubleCounted: e.pending + e.submitted + flow + e.unknown };
  }
  // KES millions, synthetic. Shares follow the split the module documents, not its amounts.
  var EXPOSURE = { pending: 24.4, submitted: 15.6, unknown: 3.1, unknownPending: 3.1, pharmacy: 2.2, theatre: 0.28, credit: 0.32 };

  // Reporting: weekly targets judged on pace (last four weekly gains) against what the remaining weeks need.
  var RUN_RATE_WINDOW = 4, QUARTER_WEEKS = 13;
  function paceStatus(value, target, rate, need) {
    if (target && value >= target) return "met";
    if (rate === null || !target) return null;
    if (need === null) return "off";
    return rate >= need * 0.95 ? "on" : rate >= need * 0.7 ? "risk" : "off";
  }
  function reportingData() {
    function cum(start, inc) { var v = start, a = []; inc.forEach(function (d) { v += d; a.push(v); }); return a; }
    return [
      { k: "Unique patients", target: 52000, s: cum(6000, [3000, 3200, 3500, 3600, 3800, 4000, 4100, 4300, 4400, 4500, 4600, 4700, 4800]) },
      { k: "Partner agreements", target: 16, s: cum(6, [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1]) },
      { k: "Facilities live", target: 40, s: cum(2, [1, 2, 2, 3, 2, 3, 3, 3, 3, 4, 3, 4, 3]) },
      { k: "Associates onboarded", target: 120, s: cum(20, [6, 6, 5, 7, 8, 6, 7, 8, 7, 6, 7, 8, 7]) }
    ];
  }
  function trackAt(t, week) {
    var i = week - 1, value = t.s[i], weeksLeft = QUARTER_WEEKS - week;
    var j = Math.max(0, i - RUN_RATE_WINDOW), rate = i - j >= 1 ? (t.s[i] - t.s[j]) / (i - j) : null;
    var need = weeksLeft > 0 ? Math.max(t.target - value, 0) / weeksLeft : null;
    return { value: value, pct: value / t.target, rate: rate, need: need, status: paceStatus(value, t.target, rate, need) };
  }

  var STATUS = { met: ["Target met", C.green, C.greenSoft], on: ["On track", C.navy, C.navySoft], risk: ["At risk", C.amber, C.amberSoft], off: ["Off track", C.red, C.redSoft] };


  function kpis(container, items) {
    var wrap = html("div", { class: "kpis" }, container);
    items.forEach(function (k) {
      var d = html("div", { class: "kpi" + (k.tone ? " " + k.tone : "") }, wrap);
      html("span", { text: k.label }, d); html("b", { text: k.value }, d);
      if (k.note) html("small", { text: k.note }, d);
    });
  }

  function vizRevenue(c, mini) {
    if (mini) return hospitalMini(c);
    var rule = true, view = "once", data = revenueData(), ex = exposureBridge(EXPOSURE);
    var bar = controls(c), top = html("div", {}, c), holder = html("div", {}, c);
    toggleGroup(bar, [{ label: "Partial-month rule on", value: true }, { label: "Rule off", value: false }], rule, function (v) { rule = v; draw(); });
    function draw() {
      top.innerHTML = ""; holder.innerHTML = "";
      var n = data.length, last = data[n - 1];
      var cur = rule && !last.complete ? data[n - 2] : last, pri = data[data.indexOf(cur) - 1], mom = 100 * (cur.rev / pri.rev - 1);
      kpis(top, [
        { label: rule ? "Latest complete month" : "Latest month", value: "KES " + fmt(cur.rev, 1) + "M", note: (mom >= 0 ? "+" : "") + fmt(mom, 1) + "% vs prior", tone: mom < -20 ? "bad" : "" },
        { label: "Open receivables", value: "KES " + fmt(ex.totalAr, 1) + "M", note: fmt(100 * EXPOSURE.pending / ex.totalAr) + "% not yet submitted" },
        { label: "Recoverable without the payer", value: fmt(100 * ex.recoverableInternal / ex.totalExposure) + "%", note: "of total exposure" },
        { label: "Unknown payer", value: fmt(100 * EXPOSURE.unknownPending / EXPOSURE.pending, 1) + "%", note: "of unsubmitted claims" }
      ]);
      var W = 860, H = 300, svg = root(holder, W, H, "Monthly revenue with three-month average and volume versus intensity drivers");
      var L = 52, R = W - 12, topY = 10, topH = 150, slot = (R - L) / n, xc = function (i) { return L + slot * (i + 0.5); };
      var rMax = Math.max.apply(null, data.map(function (d) { return d.rev; })) * 1.12, yr = function (v) { return topY + topH - topH * v / rMax; };
      [0, 0.5, 1].forEach(function (f) { var v = rMax * f; el("line", { x1: L, x2: R, y1: yr(v), y2: yr(v), class: "gridline" }, svg); text(svg, L - 8, yr(v) + 4, fmt(v, 0) + "M", { "text-anchor": "end" }); });
      var shown = data.filter(function (d) { return !(rule && !d.complete); });
      var area = "M" + xc(0) + "," + yr(0) + " " + shown.map(function (d, i) { return "L" + xc(i) + "," + yr(d.rev); }).join(" ") + " L" + xc(shown.length - 1) + "," + yr(0) + "Z";
      el("path", { d: area, fill: C.navy, opacity: 0.08 }, svg);
      el("polyline", { points: shown.map(function (d, i) { return xc(i) + "," + yr(d.rev); }).join(" "), fill: "none", stroke: C.navy, "stroke-width": 2.4 }, svg);
      el("polyline", { points: data.map(function (d, i) { return xc(i) + "," + yr(d.roll3); }).join(" "), fill: "none", stroke: C.ink2, "stroke-width": 1.4, "stroke-dasharray": "2 4" }, svg);
      text(svg, xc(2), yr(data[2].roll3) + 16, "3-month average", { style: "fill:" + C.ink2 });
      if (rule && !last.complete) {
        el("line", { x1: xc(n - 2), y1: yr(data[n - 2].rev), x2: xc(n - 1), y2: yr(last.rev), stroke: C.amber, "stroke-width": 1.6, "stroke-dasharray": "4 4" }, svg);
        el("circle", { cx: xc(n - 1), cy: yr(last.rev), r: 6, fill: "#fff", stroke: C.amber, "stroke-width": 2.4, class: "hot",
          "data-tip": "<b>" + last.m + "</b>: " + fmt(last.n) + " invoices, under 75% of the trailing median<br>Flagged in flight, kept out of the headline" }, svg);
        text(svg, xc(n - 1) - 10, yr(last.rev) + 22, "in flight", { "text-anchor": "end", style: "fill:" + C.amber });
      } else {
        text(svg, xc(n - 1) - 8, yr(last.rev) + 18, "reads as a collapse", { "text-anchor": "end", style: "fill:" + C.red });
      }
      shown.forEach(function (d, i) {
        el("circle", { cx: xc(i), cy: yr(d.rev), r: 9, fill: "transparent", class: "hot",
          "data-tip": "<b>" + d.m + "</b>: KES " + fmt(d.rev, 2) + "M from " + fmt(d.n) + " invoices<br>3-month average " + fmt(d.roll3, 2) + "M" }, svg);
      });
      data.forEach(function (d, i) { text(svg, xc(i), topY + topH + 16, d.m, { "text-anchor": "middle" }); });
      // driver bars: last 8 months
      var eY = topY + topH + 46, eH = H - eY - 6, mid = eY + eH / 2, recent = data.slice(n - 8);
      var scaled = recent.filter(function (d) { return !(rule && !d.complete); });
      var eMax = Math.max.apply(null, scaled.map(function (d) { return Math.max(Math.abs(d.vol), Math.abs(d.int)); })) * 1.1;
      el("line", { x1: L, x2: R, y1: mid, y2: mid, class: "axis" }, svg);
      text(svg, L - 8, mid + 4, "drivers", { "text-anchor": "end" });
      recent.forEach(function (d) {
        var i = data.indexOf(d), bw = slot * 0.26;
        if (rule && !d.complete) { text(svg, xc(i), mid + 4, "excl.", { "text-anchor": "middle" }); return; }
        [[d.vol, C.navy, -bw - 1, "volume (more or fewer invoices)"], [d.int, C.amber, 1, "intensity (value per invoice)"]].forEach(function (e) {
          var h = (eH / 2) * Math.abs(e[0]) / eMax;
          el("rect", { x: xc(i) + e[2], y: e[0] >= 0 ? mid - h : mid, width: bw, height: Math.max(1, h), fill: e[1], class: "hot",
            "data-tip": "<b>" + d.m + "</b> " + e[3] + ": " + (e[0] >= 0 ? "+" : "") + fmt(e[0], 2) + "M" }, svg);
        });
      });
      el("rect", { x: R - 190, y: eY - 14, width: 10, height: 10, fill: C.navy }, svg); text(svg, R - 176, eY - 5, "volume");
      el("rect", { x: R - 120, y: eY - 14, width: 10, height: 10, fill: C.amber }, svg); text(svg, R - 106, eY - 5, "intensity");
    }
    draw();
  }

  function vizExposure(c, mini) {
    var view = "once", ex = exposureBridge(EXPOSURE);
    var bar2 = controls(c), exHolder = html("div", {}, c), read = html("p", { class: "readout" }, c);
    toggleGroup(bar2, [{ label: "Exposure counted once", value: "once" }, { label: "Unknown payer added on top", value: "double" }], view, function (v) { view = v; drawExposure(); });
    function drawExposure() {
      exHolder.innerHTML = "";
      var W = 860, H = 92, svg = root(exHolder, W, H, "Financial exposure split into unsubmitted claims, submitted unpaid claims and leakage");
      var total = view === "once" ? ex.totalExposure : ex.doubleCounted, L = 0, R = W, y = 22, h = 30;
      var segs = [
        { k: "Not yet submitted (our clock)", v: EXPOSURE.pending, f: C.red },
        { k: "Submitted, unpaid (payer's clock)", v: EXPOSURE.submitted, f: C.amber },
        { k: "Leakage: pharmacy, theatre, credit notes", v: ex.flow, f: "#64748B" }
      ];
      if (view === "double") segs.push({ k: "Unknown payer counted a second time", v: EXPOSURE.unknown, f: "url(#dbl)" });
      var defs = el("defs", {}, svg), pat = el("pattern", { id: "dbl", width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, defs);
      el("rect", { width: 6, height: 6, fill: C.redSoft }, pat); el("line", { x1: 0, y1: 0, x2: 0, y2: 6, stroke: C.red, "stroke-width": 2 }, pat);
      text(svg, 0, 13, "Total exposure KES " + fmt(total, 1) + "M" + (view === "double" ? "  (overstated)" : ""), { class: "lbl", style: view === "double" ? "fill:" + C.red : null });
      var x = L;
      segs.forEach(function (s) {
        var w = (R - L) * s.v / total;
        el("rect", { x: x, y: y, width: Math.max(1, w - 1), height: h, fill: s.f, class: "hot", "data-tip": "<b>" + s.k + "</b><br>KES " + fmt(s.v, 2) + "M, " + fmt(100 * s.v / total, 1) + "%" }, svg);
        if (w > 60) text(svg, x + 8, y + h / 2 + 4, fmt(100 * s.v / total) + "%", { style: "fill:#fff;font-weight:700" });
        x += w;
      });
      var lx = 0;
      segs.forEach(function (s) {
        el("rect", { x: lx, y: 66, width: 10, height: 10, rx: 2, fill: s.f }, svg);
        text(svg, lx + 14, 75, s.k); lx += s.k.length * 5.6 + 34;
      });
      read.innerHTML = view === "once"
        ? "Receivables are a balance and leakage is a flow, so they add once. The unknown-payer balance already sits inside unsubmitted claims: <b>" + fmt(100 * EXPOSURE.unknownPending / EXPOSURE.pending, 1) + "%</b> of it."
        : "Adding the unknown-payer balance on top counts it twice and overstates exposure by <b>" + fmt(100 * (ex.doubleCounted / ex.totalExposure - 1), 1) + "%</b>. The module's docstring records an earlier headline that did this.";
    }
    drawExposure();
  }

  // ---------------------------------------------------------------- 3a. internal reporting: pace

  function vizPace(c, mini) {
    if (mini) return paceMini(c);
    var week = 9, data = reportingData();
    var bar = controls(c), holder = html("div", {}, c), read = html("p", { class: "readout" }, c);
    var lab = html("label", {}, bar); lab.appendChild(document.createTextNode("Week ending "));
    var slider = html("input", { type: "range", min: 2, max: QUARTER_WEEKS, step: 1, value: week, "aria-label": "Week of quarter" }, lab);
    var out = html("b", { text: "week " + week + " of " + QUARTER_WEEKS }, lab);
    slider.addEventListener("input", function () { week = +slider.value; out.textContent = "week " + week + " of " + QUARTER_WEEKS; draw(); });
    function draw() {
      holder.innerHTML = "";
      var W = 860, H = 230, svg = root(holder, W, H, "Quarterly targets with percent complete and pace status");
      var cw = W / data.length, worst = null;
      data.forEach(function (t, i) {
        var a = trackAt(t, week), cx = cw * i + cw / 2, cy = 70, r = 46, st = STATUS[a.status] || ["Needs two weeks", C.muted, "#F1F5F9"];
        var circ = 2 * Math.PI * r, p = Math.min(1, a.pct);
        el("circle", { cx: cx, cy: cy, r: r, fill: "none", stroke: C.grid, "stroke-width": 9 }, svg);
        el("circle", { cx: cx, cy: cy, r: r, fill: "none", stroke: st[1], "stroke-width": 9, "stroke-linecap": "round",
          "stroke-dasharray": (circ * p) + " " + circ, transform: "rotate(-90 " + cx + " " + cy + ")" }, svg);
        text(svg, cx, cy + 6, fmt(100 * a.pct) + "%", { "text-anchor": "middle", class: "big", style: "font-size:18px" });
        text(svg, cx, cy + 74, t.k, { "text-anchor": "middle", class: "lbl" });
        text(svg, cx, cy + 92, fmt(a.value) + " of " + fmt(t.target), { "text-anchor": "middle" });
        var pw = 92;
        var g = el("g", { class: "hot", "data-tip": "<b>" + t.k + "</b><br>pace " + (a.rate === null ? "n/a" : fmt(a.rate, 1) + "/week") + " over the last " + RUN_RATE_WINDOW + " weeks<br>needed " + (a.need === null ? "n/a" : fmt(a.need, 1) + "/week") + " for " + (QUARTER_WEEKS - week) + " weeks left" }, svg);
        el("rect", { x: cx - pw / 2, y: cy + 102, width: pw, height: 22, rx: 11, fill: st[2], stroke: st[1] }, g);
        text(g, cx, cy + 117, st[0], { "text-anchor": "middle", style: "fill:" + st[1] + ";font-weight:700" });
        if (a.status && a.status !== "met" && a.status !== "on" && (!worst || a.pct > worst.a.pct)) worst = { t: t, a: a };
      });
      read.innerHTML = worst
        ? "<b>" + worst.t.k + "</b> is " + fmt(100 * worst.a.pct) + "% done, which looks fine as a percentage. Pace says otherwise: " + fmt(worst.a.rate, 1) + "/week against " + fmt(worst.a.need, 1) + "/week needed. Status: <b>" + STATUS[worst.a.status][0].toLowerCase() + "</b>."
        : "Every target is on pace or met this week. Hover a status for its pace and what the remaining weeks need.";
    }
    draw();
  }

  function paceMini(c) {
    var data = reportingData(), W = 640, H = 300, svg = root(c, W, H, "Preview: quarterly targets with pace status");
    text(svg, 10, 16, "Quarterly targets, week 9 of 13", { class: "lbl" });
    var cw = W / data.length;
    data.forEach(function (t, i) {
      var a = trackAt(t, 9), cx = cw * i + cw / 2, cy = 120, r = 52, st = STATUS[a.status] || ["", C.muted, "#F1F5F9"], circ = 2 * Math.PI * r;
      el("circle", { cx: cx, cy: cy, r: r, fill: "none", stroke: C.grid, "stroke-width": 11 }, svg);
      el("circle", { cx: cx, cy: cy, r: r, fill: "none", stroke: st[1], "stroke-width": 11, "stroke-linecap": "round", "stroke-dasharray": (circ * Math.min(1, a.pct)) + " " + circ, transform: "rotate(-90 " + cx + " " + cy + ")" }, svg);
      text(svg, cx, cy + 7, fmt(100 * a.pct) + "%", { "text-anchor": "middle", class: "big", style: "font-size:20px" });
      text(svg, cx, cy + 84, t.k, { "text-anchor": "middle", class: "lbl" });
      el("rect", { x: cx - 46, y: cy + 98, width: 92, height: 22, rx: 11, fill: st[2], stroke: st[1] }, svg);
      text(svg, cx, cy + 113, st[0], { "text-anchor": "middle", style: "fill:" + st[1] + ";font-weight:700" });
    });
  }

  // ---------------------------------------------------------------- 3b. hospital inventory (V3 rules, illustrative)
  // Move before you buy: a store that is short borrows from a store holding surplus of the same product.
  var DOS_CRITICAL = 7, DOS_LOW = 30, SURPLUS_DOS = 90, KEEP_DAYS = 60;
  function stockStatus(s) {
    if (s.qty < 0) return "Negative";
    if (s.adc <= 0) return "No recent demand";
    if (s.qty === 0) return "Stocked out";
    var dos = s.qty / s.adc;
    return dos < DOS_CRITICAL ? "Critical" : dos < DOS_LOW ? "Low" : "Adequate";
  }
  function redistribute(stores) {
    var rows = stores.map(function (s) {
      var r = Object.assign({}, s); r.avail = Math.max(0, s.qty); r.status = stockStatus(s);
      r.dos = s.adc > 0 ? r.avail / s.adc : null; return r;
    });
    var recv = rows.filter(function (r) { return ["Critical", "Stocked out", "Negative"].indexOf(r.status) >= 0 && r.adc > 0; })
      .map(function (r) { return { s: r, need: Math.ceil(r.adc * DOS_LOW - r.avail) }; });
    var don = rows.filter(function (r) { return r.avail > 0 && !r.noUsage && ((r.dos !== null && r.dos > SURPLUS_DOS) || r.status === "No recent demand"); })
      .map(function (r) { return { s: r, spare: Math.floor(r.avail - r.adc * KEEP_DAYS) }; })
      .filter(function (d) { return d.spare > 0; });
    if (!recv.length || !don.length) return [];
    var best = don.slice().sort(function (a, b) { return b.spare - a.spare; })[0]; // one donor per receiver: most spare
    var given = 0, out = [];
    recv.sort(function (a, b) { return b.need - a.need; }).forEach(function (r) {   // largest need first, spare allocated once
      var q = Math.min(r.need, Math.max(0, best.spare - given));
      given += r.need;
      if (q > 0) out.push({ from: best.s.name, to: r.s.name, qty: q, coverAfter: (r.s.avail + q) / r.s.adc });
    });
    return out;
  }
  var TRANSFER_CASES = {
    antibiotic: { label: "Oral antibiotic", stores: [
      { name: "Main store", qty: 2400, adc: 9 }, { name: "Outpatient pharmacy", qty: 40, adc: 22 },
      { name: "Inpatient pharmacy", qty: 0, adc: 8 }, { name: "Theatre", qty: 120, adc: 1 }] },
    fluid: { label: "IV fluid", stores: [
      { name: "Main store", qty: 300, adc: 14 }, { name: "Inpatient pharmacy", qty: 60, adc: 12 },
      { name: "Maternity ward", qty: 30, adc: 6 }, { name: "Theatre", qty: 900, adc: 4 }] },
    reagent: { label: "Lab reagent", stores: [
      { name: "Laboratory", qty: 500, adc: 0, noUsage: true }, { name: "Outpatient pharmacy", qty: 5, adc: 3 },
      { name: "Main store", qty: 0, adc: 2 }] }
  };

  // Lead time from real receipts: low-stock point to next receipt, median per item, capped against reaction delay.
  function madSpread(a) { var m = median(a); return 1.4826 * median(a.map(function (x) { return Math.abs(x - m); })); }
  function leadTimeData() {
    var rng = mulberry32(41), obs = [];
    for (var i = 0; i < 150; i++) obs.push(Math.max(1, Math.round(Math.exp(Math.log(9) + 0.45 * normal(rng)))));
    for (var j = 0; j < 22; j++) obs.push(Math.round(60 + 110 * rng()));       // items simply left at zero for months
    obs = obs.filter(function (x) { return x >= 1 && x <= 180; });
    return { obs: obs, median: median(obs), sd: madSpread(obs), rawSd: std(obs) };
  }
  function itemLeadTime(itemObs, fac) {
    if (itemObs.length < 3) return { lt: fac.median, sd: fac.sd, source: "Facility median" };
    var cap = 2 * fac.median, m = median(itemObs), s = madSpread(itemObs);
    return { lt: Math.min(m, cap), sd: Math.min(s, fac.sd), source: m > cap || s > fac.sd ? "Measured, capped" : "Measured (this item)" };
  }
  function safetyStock(z, lt, sdDemand, d, sdLt) { return z * Math.sqrt(lt * sdDemand * sdDemand + d * d * sdLt * sdLt); }

  // Seasonality: disease calendar blended with the facility's own month-of-year index; more years, more trust.
  function seasonalAlpha(years) { return years >= 4 ? 0.75 : ({ 1: 0.20, 2: 0.40, 3: 0.60 }[years] || 0); }
  function seasonalBlend(cal, idx, years) {
    var a = seasonalAlpha(years), v = (1 - a) * cal + a * idx;
    return Math.min(1.8, Math.max(0.7, v));
  }
  var CAL_PEAKS = [3, 4, 5, 10, 11], CAL_MULT = 1.45;
  var FAC_INDEX = [0.92, 0.95, 1.18, 1.32, 1.24, 0.97, 0.88, 0.86, 0.9, 1.12, 1.21, 1.0];

  // Idle and excess stock: what to do with money sitting on shelves.
  function idleActionV3(it) {
    if (it.usedIn && it.usedIn !== it.store) return "Transfer to a store that uses it";
    if (it.idle === null || it.idle >= 180) return "Review: return or write off";
    if (it.idle >= 90) return "Stop reordering";
    return "Reduce next order";
  }
  function idleData() {
    var rng = mulberry32(53), u = function (a, b) { return a + (b - a) * rng(); }, out = [];
    var stores = ["Main store", "Outpatient pharmacy", "Inpatient pharmacy", "Theatre", "Maternity ward"];
    for (var i = 0; i < 90; i++) {
      var store = stores[Math.floor(rng() * stores.length)], r = rng();
      var idle = r < 0.08 ? null : Math.round(r < 0.45 ? u(30, 89) : r < 0.75 ? u(90, 179) : u(180, 600));
      var elsewhere = rng() < 0.35 ? stores[Math.floor(rng() * stores.length)] : null;
      var qty = Math.round(u(5, 400)), cost = Math.exp(u(Math.log(20), Math.log(2500)));
      out.push({ store: store, idle: idle, qty: qty, cost: cost, value: qty * cost, usedIn: elsewhere, usedRate: u(0.5, 4) });
    }
    for (var k = 0; k < 18; k++) {            // in use, but far more cover than needed
      var adc = u(1, 12), q = Math.round(adc * u(200, 520)), c = Math.exp(u(Math.log(20), Math.log(1500)));
      out.push({ store: stores[k % stores.length], idle: Math.round(u(0, 10)), qty: q, cost: c, value: q * c, adc: adc });
    }
    return out;
  }
  function idleSummaryV3(items, threshold) {
    var r = { idleValue: 0, slowValue: 0, releasable: 0, excess: 0, byAction: {}, idleN: 0 };
    items.forEach(function (it) {
      if (it.adc) {                                   // excess: the part above 180 days of cover
        var cover = it.qty / it.adc;
        if (cover > 180) r.excess += Math.floor(it.qty - it.adc * 180) * it.cost;
        return;
      }
      var dead = it.idle === null || it.idle >= threshold;
      if (dead) {
        var a = idleActionV3(it);
        r.idleValue += it.value; r.idleN++;
        r.byAction[a] = (r.byAction[a] || 0) + it.value;
        if (a.indexOf("Transfer") === 0) r.releasable += Math.min(it.qty, it.usedRate * 182) * it.cost;
      } else if (it.idle >= 30) r.slowValue += it.value;
    });
    return r;
  }
  var ACTION_COLOR = { "Transfer to a store that uses it": C.green, "Reduce next order": "#7B93D6", "Stop reordering": C.amber, "Review: return or write off": C.red };

  function vizTransfer(c, mini) {
    var key = "antibiotic", bar = mini ? null : controls(c), holder = html("div", {}, c), read = mini ? null : html("p", { class: "readout" }, c);
    if (bar) toggleGroup(bar, Object.keys(TRANSFER_CASES).map(function (k) { return { label: TRANSFER_CASES[k].label, value: k }; }), key, function (v) { key = v; draw(); });
    function draw() {
      holder.innerHTML = "";
      var cs = TRANSFER_CASES[key], moves = redistribute(cs.stores), W = 760, rowH = 46, H = 40 + cs.stores.length * rowH;
      var svg = root(holder, W, H, "Days of cover per store before and after a suggested transfer");
      var L = 170, R = W - 170, maxD = 120, x = function (d) { return L + (R - L) * Math.min(d, maxD) / maxD; };
      [0, 7, 30, 90, 120].forEach(function (d) { el("line", { x1: x(d), x2: x(d), y1: 14, y2: H - 18, class: d === 7 || d === 30 ? "axis" : "gridline", "stroke-dasharray": d === 7 || d === 30 ? "3 3" : null }, svg); text(svg, x(d), H - 4, d === 120 ? "120+ days" : d + "d", { "text-anchor": "middle" }); });
      text(svg, x(7) + 3, 10, "critical", { style: "fill:" + C.red }); text(svg, x(30) + 3, 10, "low", { style: "fill:" + C.amber });
      cs.stores.forEach(function (s, i) {
        var y = 22 + i * rowH, st = stockStatus(s), dos = s.adc > 0 ? Math.max(0, s.qty) / s.adc : maxD;
        var mv = moves.filter(function (m) { return m.to === s.name || m.from === s.name; })[0];
        text(svg, L - 10, y + 14, s.name, { "text-anchor": "end", class: "lbl" });
        text(svg, L - 10, y + 28, s.noUsage ? "records no usage" : s.adc + " units/day", { "text-anchor": "end" });
        var col = st === "Critical" || st === "Stocked out" ? C.red : st === "Low" ? C.amber : C.navy;
        el("rect", { x: L, y: y + 4, width: Math.max(3, x(dos) - L), height: 16, rx: 3, fill: col, opacity: 0.85, class: "hot",
          "data-tip": "<b>" + s.name + "</b>: " + fmt(s.qty) + " on hand, " + (s.adc > 0 ? fmt(dos, 0) + " days of cover (" + st + ")" : "no recorded use") }, svg);
        if (mv && mv.to === s.name) {
          el("rect", { x: x(dos), y: y + 4, width: Math.max(3, x(mv.coverAfter) - x(dos)), height: 16, rx: 3, fill: C.green, opacity: 0.55, class: "hot",
            "data-tip": "After transfer: <b>" + fmt(mv.coverAfter, 0) + " days</b> of cover (" + fmt(mv.qty) + " units from " + mv.from + ")" }, svg);
          text(svg, x(mv.coverAfter) + 6, y + 16, "+" + fmt(mv.qty) + " in", { style: "fill:" + C.green + ";font-weight:700" });
        } else if (mv && mv.from === s.name) {
          var gave = moves.filter(function (m) { return m.from === s.name; }).reduce(function (a, m) { return a + m.qty; }, 0);
          text(svg, Math.min(x(dos), R) + 6, y + 16, "−" + fmt(gave) + " out, keeps 60+ days", { style: "fill:" + C.ink2 });
        }
      });
      if (read) read.innerHTML = moves.length
        ? moves.map(function (m) { return "Move <b>" + fmt(m.qty) + "</b> from " + m.from + " to " + m.to + " (" + fmt(m.coverAfter, 0) + " days after)"; }).join("; ") + ". No purchase order needed."
        : "No transfer suggested: the only store holding surplus records no usage, so its stock cannot be verified and it never donates. This one goes on the order list.";
    }
    draw();
  }

  function vizLeadTime(c, mini) {
    var mode = "median", lt = leadTimeData(), bar = mini ? null : controls(c), holder = html("div", {}, c), read = mini ? null : html("p", { class: "readout" }, c);
    if (bar) toggleGroup(bar, [{ label: "Median-based spread, capped (as built)", value: "median" }, { label: "Plain average and spread", value: "raw" }], mode, function (v) { mode = v; draw(); });
    function draw() {
      holder.innerHTML = "";
      var W = 760, H = 230, svg = root(holder, W, H, "Distribution of measured waits from low stock to the next receipt");
      var L = 40, R = W - 10, T = 14, B = H - 30, bins = [];
      for (var b = 0; b < 36; b++) bins.push(0);
      lt.obs.forEach(function (v) { bins[Math.min(35, Math.floor((v - 1) / 5))]++; });
      var mx = Math.max.apply(null, bins), bw = (R - L) / 36, x = function (d) { return L + (R - L) * (d - 1) / 180; };
      bins.forEach(function (n, i) {
        el("rect", { x: L + i * bw + 1, y: B - (B - T) * n / mx, width: bw - 2, height: (B - T) * n / mx, fill: i * 5 + 1 > 2 * lt.median ? C.line : C.navy, opacity: 0.85, class: "hot",
          "data-tip": (i * 5 + 1) + "–" + (i * 5 + 5) + " days: " + n + " observed waits" }, svg);
      });
      [1, 30, 60, 90, 120, 150, 180].forEach(function (d) { text(svg, x(d), B + 16, d + "d", { "text-anchor": "middle" }); });
      var meanV = mean(lt.obs), centre = mode === "median" ? lt.median : meanV;
      el("line", { x1: x(centre), x2: x(centre), y1: T, y2: B, stroke: C.amber, "stroke-width": 2 }, svg);
      text(svg, x(centre) + 5, T + 10, (mode === "median" ? "median " : "mean ") + fmt(centre, 0) + "d", { style: "fill:" + C.amber + ";font-weight:700" });
      if (mode === "median") {
        el("line", { x1: x(2 * lt.median), x2: x(2 * lt.median), y1: T, y2: B, stroke: C.red, "stroke-dasharray": "4 3" }, svg);
        text(svg, x(2 * lt.median) + 5, T + 26, "item cap: 2 × median", { style: "fill:" + C.red });
      }
      var sd = mode === "median" ? lt.sd : lt.rawSd, ss = safetyStock(1.645, centre, 4, 10, sd);
      if (read) read.innerHTML = "Spread of waits: <b>" + fmt(sd, 1) + " days</b>. For an item using 10 ± 4 units a day at a 95% service level, safety stock would be <b>" + fmt(ss) + " units</b>" +
        (mode === "median" ? ". The long tail is items left at zero for months: reordering delay, not supplier speed, so it is not allowed to inflate every item's buffer." : ", because a handful of forgotten items set the buffer for everything.");
    }
    draw();
  }

  function vizSeasonal(c, mini) {
    var years = 2, bar = mini ? null : controls(c), holder = html("div", {}, c), read = mini ? null : html("p", { class: "readout" }, c);
    if (bar) {
      var lab = html("label", {}, bar); lab.appendChild(document.createTextNode("Years of the facility's own history "));
      var s = html("input", { type: "range", min: 0, max: 4, step: 1, value: years, "aria-label": "Years of history" }, lab);
      var o = html("b", { text: years + "" }, lab);
      s.addEventListener("input", function () { years = +s.value; o.textContent = years === 4 ? "4+" : years + ""; draw(); });
    }
    function draw() {
      holder.innerHTML = "";
      var W = 760, H = 250, svg = root(holder, W, H, "Antimalarial demand multiplier by month: disease calendar, facility index and blend");
      var L = 44, R = W - 10, T = 14, B = H - 30, M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      var x = function (i) { return L + (R - L) * (i + 0.5) / 12; }, y = function (v) { return B - (B - T) * (v - 0.7) / (1.6 - 0.7); };
      [0.8, 1.0, 1.2, 1.4].forEach(function (v) { el("line", { x1: L, x2: R, y1: y(v), y2: y(v), class: v === 1 ? "axis" : "gridline" }, svg); text(svg, L - 6, y(v) + 4, "×" + v.toFixed(1), { "text-anchor": "end" }); });
      M.forEach(function (m, i) { text(svg, x(i), B + 16, m, { "text-anchor": "middle" }); });
      var cal = M.map(function (m, i) { return CAL_PEAKS.indexOf(i + 1) >= 0 ? CAL_MULT : 1.0; });
      var blend = M.map(function (m, i) { return seasonalBlend(cal[i], FAC_INDEX[i], years); });
      cal.forEach(function (v, i) { el("rect", { x: x(i) - 14, y: y(v), width: 28, height: y(1) - y(v), fill: C.amberSoft, stroke: v > 1 ? C.amber : "none" }, svg); });
      el("polyline", { points: FAC_INDEX.map(function (v, i) { return x(i) + "," + y(v); }).join(" "), fill: "none", stroke: C.muted, "stroke-width": 1.5, "stroke-dasharray": "4 4" }, svg);
      el("polyline", { points: blend.map(function (v, i) { return x(i) + "," + y(v); }).join(" "), fill: "none", stroke: C.navy, "stroke-width": 2.6 }, svg);
      blend.forEach(function (v, i) { el("circle", { cx: x(i), cy: y(v), r: 4, fill: C.navy, class: "hot", "data-tip": "<b>" + M[i] + "</b>: calendar ×" + cal[i].toFixed(2) + ", facility ×" + FAC_INDEX[i].toFixed(2) + " → planning ×" + v.toFixed(2) }, svg); });
      [["calendar peak", C.amber, 0], ["facility's own pattern", C.muted, 120], ["planning multiplier", C.navy, 280]].forEach(function (l) {
        el("rect", { x: L + l[2], y: 0, width: 10, height: 10, fill: l[1] }, svg); text(svg, L + l[2] + 14, 9, l[0]);
      });
      if (read) read.innerHTML = "Weight on the facility's own data: <b>" + Math.round(100 * seasonalAlpha(years)) + "%</b>. " +
        (years === 0 ? "With no full year of history, ordering follows the public disease calendar alone." : "Each extra year of local history earns more trust, up to 75%, so the plan drifts from the textbook calendar toward what this hospital actually sees.");
    }
    draw();
  }

  function vizIdle(c, mini) {
    var threshold = 90, items = idleData(), bar = mini ? null : controls(c), top = html("div", {}, c), holder = html("div", {}, c), read = mini ? null : html("p", { class: "readout" }, c);
    if (bar) toggleGroup(bar, [{ label: "Idle 60+ days", value: 60 }, { label: "90+ days", value: 90 }, { label: "180+ days", value: 180 }], threshold, function (v) { threshold = v; draw(); });
    function draw() {
      top.innerHTML = ""; holder.innerHTML = "";
      var sm = idleSummaryV3(items, threshold), M = function (v) { return "KES " + fmt(v / 1e6, 2) + "M"; };
      if (!mini) kpis(top, [
        { label: "Idle " + threshold + "+ days", value: M(sm.idleValue), note: sm.idleN + " store items", tone: "warn" },
        { label: "Slow (30 to " + (threshold - 1) + " days)", value: M(sm.slowValue) },
        { label: "Releasable by transfer", value: M(sm.releasable), note: "what the receiving store would use in 6 months" },
        { label: "Excess stock", value: M(sm.excess), note: "in use, above 180 days of cover" }
      ]);
      var acts = Object.keys(ACTION_COLOR), W = 760, H = mini ? 120 : 190, svg = root(holder, W, H, "Idle stock value by recommended action");
      var L = mini ? 6 : 230, R = W - (mini ? 6 : 90), mx = Math.max.apply(null, acts.map(function (a) { return sm.byAction[a] || 0; }).concat([1]));
      acts.forEach(function (a, i) {
        var y = 8 + i * (mini ? 28 : 44), w = (R - L) * (sm.byAction[a] || 0) / mx;
        if (!mini) text(svg, L - 10, y + 17, a, { "text-anchor": "end", class: "lbl" });
        el("rect", { x: L, y: y, width: Math.max(2, w), height: mini ? 18 : 26, rx: 4, fill: ACTION_COLOR[a], class: "hot", "data-tip": "<b>" + a + "</b>: " + M(sm.byAction[a] || 0) }, svg);
        if (!mini) text(svg, L + w + 8, y + 17, M(sm.byAction[a] || 0), { class: "big" });
      });
      if (read) read.innerHTML = "Transfer comes first: if another store is using the item, moving it releases cash without a write-off. Only stock nobody uses, or that has not moved in 180 days, goes to the return-or-write-off review.";
    }
    draw();
  }

  function hospitalMini(c) {
    var W = 640, H = 300, svg = root(c, W, H, "Preview: revenue with the in-flight month marked, exposure counted once, idle stock by action");
    var data = revenueData(), n = data.length, L = 10, R = 630, T = 18, Hh = 130;
    text(svg, L, 12, "Monthly revenue", { class: "lbl" });
    var rMax = Math.max.apply(null, data.map(function (d) { return d.rev; })) * 1.1, slot = (R - L) / n;
    var xc = function (i) { return L + slot * (i + 0.5); }, yr = function (v) { return T + Hh - Hh * v / rMax; };
    var done = data.filter(function (d) { return d.complete; });
    el("path", { d: "M" + xc(0) + "," + yr(0) + " " + done.map(function (d, i) { return "L" + xc(i) + "," + yr(d.rev); }).join(" ") + " L" + xc(done.length - 1) + "," + yr(0) + "Z", fill: C.navy, opacity: 0.08 }, svg);
    el("polyline", { points: done.map(function (d, i) { return xc(i) + "," + yr(d.rev); }).join(" "), fill: "none", stroke: C.navy, "stroke-width": 2.6 }, svg);
    el("line", { x1: xc(n - 2), y1: yr(data[n - 2].rev), x2: xc(n - 1), y2: yr(data[n - 1].rev), stroke: C.amber, "stroke-width": 1.6, "stroke-dasharray": "4 4" }, svg);
    el("circle", { cx: xc(n - 1), cy: yr(data[n - 1].rev), r: 6, fill: "#fff", stroke: C.amber, "stroke-width": 2.4 }, svg);
    text(svg, xc(n - 1) - 12, yr(data[n - 1].rev) + 4, "in flight", { "text-anchor": "end", style: "fill:" + C.amber });
    var ex = exposureBridge(EXPOSURE), y2 = 182, x = L;
    text(svg, L, y2 - 6, "Money owed, counted once", { class: "lbl" });
    [[EXPOSURE.pending, C.red], [EXPOSURE.submitted, C.amber], [ex.flow, "#64748B"]].forEach(function (s) { var w = (R - L) * s[0] / ex.totalExposure; el("rect", { x: x, y: y2, width: Math.max(1, w - 2), height: 16, rx: 2, fill: s[1] }, svg); x += w; });
    var sm = idleSummaryV3(idleData(), 90), acts = Object.keys(ACTION_COLOR), y3 = 236; x = L;
    text(svg, L, y3 - 6, "Idle stock value by recommended action", { class: "lbl" });
    acts.forEach(function (a) { var w = (R - L) * (sm.byAction[a] || 0) / sm.idleValue; el("rect", { x: x, y: y3, width: Math.max(1, w - 2), height: 16, rx: 2, fill: ACTION_COLOR[a] }, svg); x += w; });
    var lx = L;
    ["Transfer", "Reduce order", "Stop reordering", "Review"].forEach(function (k, i) { el("rect", { x: lx, y: y3 + 26, width: 9, height: 9, rx: 2, fill: ACTION_COLOR[acts[i]] }, svg); text(svg, lx + 13, y3 + 34, k); lx += k.length * 5.8 + 32; });
  }

  // ---------------------------------------------------------------- 3c. internal reporting: patient counts
  // Per source: keep the latest version of each record, drop deleted ones, count distinct patients; checks gate publishing.
  var NOT_DELETED = ["", "null", "NULL", "None", "none", "false", "FALSE", "0"];
  function countSource(rows, prev) {
    var latest = {}, keyless = [];
    rows.forEach(function (r) {
      if (r.rk === null) { keyless.push(r); return; }
      var cur = latest[r.rk];
      if (!cur || (r.ver || 0) > (cur.ver || 0)) latest[r.rk] = r;
    });
    var kept = Object.keys(latest).map(function (k) { return latest[k]; }).concat(keyless);
    var superseded = rows.length - kept.length, live = kept.filter(function (r) { return NOT_DELETED.indexOf(String(r.del)) >= 0; });
    var ids = {}, nokey = 0;
    live.forEach(function (r) { var u = (r.uk === null ? "" : String(r.uk)).trim(); if (u) ids[u] = 1; else nokey++; });
    var res = { raw: rows.length, superseded: superseded, deleted: kept.length - live.length, records: live.length, patients: Object.keys(ids).length, nokey: nokey, reasons: [] };
    if (res.records === 0) res.reasons.push("no records");
    if (res.patients > res.records) res.reasons.push("more patients than records");
    if (res.records && nokey / res.records > 0.05) res.reasons.push("over 5% of records have no patient ID");
    if (prev && prev.records && Math.abs(res.records / prev.records - 1) > 0.2) res.reasons.push("records moved over 20% since last publish");
    if (prev && prev.patients && Math.abs(res.patients / prev.patients - 1) > 0.2) res.reasons.push("patients moved over 20% since last publish");
    res.status = res.reasons.length ? "review" : "ok";
    return res;
  }
  function countRows(extra) {
    var rng = mulberry32(61), rows = [], n = 0;
    for (var p = 0; p < 520 + (extra || 0); p++) {
      var visits = 1 + Math.floor(-Math.log(1 - rng()) * 0.9);
      for (var v = 0; v < visits; v++) {
        n++;
        var versions = rng() < 0.18 ? 2 + Math.floor(rng() * 2) : 1;
        for (var k = 1; k <= versions; k++) rows.push({ rk: "R" + n, ver: k, del: k === versions && rng() < 0.03 ? "1" : "0", uk: rng() < 0.012 ? "" : "P" + p });
      }
    }
    return rows;
  }
  function vizCounts(c, mini) {
    var scen = "normal", bar = mini ? null : controls(c), holder = html("div", {}, c), read = mini ? null : html("p", { class: "readout" }, c);
    if (bar) toggleGroup(bar, [{ label: "Normal weekly refresh", value: "normal" }, { label: "A source re-sends its history", value: "jump" }], scen, function (v) { scen = v; draw(); });
    function draw() {
      holder.innerHTML = "";
      var base = countSource(countRows(0)), r = scen === "normal" ? countSource(countRows(18), base) : countSource(countRows(0).concat(countRows(0).map(function (x) { return Object.assign({}, x, { rk: x.rk + "b" }); })), base);
      var stages = [["Rows received", r.raw, "#CBD5E1"], ["After dropping older versions", r.raw - r.superseded, "#94A3B8"], ["Patient records (deleted removed)", r.records, C.navy], ["Unique patients", r.patients, C.green]];
      var W = 760, H = mini ? 130 : 230, svg = root(holder, W, H, "From rows received to unique patients for one source");
      var L = mini ? 6 : 250, R = W - (mini ? 6 : 80), mx = stages[0][1], bh = mini ? 22 : 30, gap = mini ? 9 : 16;
      stages.forEach(function (s, i) {
        var y = 6 + i * (bh + gap), w = (R - L) * s[1] / mx;
        if (!mini) text(svg, L - 10, y + bh / 2 + 4, s[0], { "text-anchor": "end", class: "lbl" });
        el("rect", { x: L, y: y, width: w, height: bh, rx: 4, fill: s[2], class: "hot", "data-tip": "<b>" + s[0] + "</b>: " + fmt(s[1]) }, svg);
        if (!mini) text(svg, L + w + 8, y + bh / 2 + 4, fmt(s[1]), { class: "big" });
      });
      if (read) read.innerHTML = r.status === "ok"
        ? "Checks passed: published. " + fmt(r.superseded) + " edited copies and " + fmt(r.deleted) + " deleted records never reach the count; " + fmt(r.nokey) + " records without a patient ID are counted as records but not as patients."
        : "<b>Held for review, not published</b>: " + r.reasons.join("; ") + ". The dashboard keeps showing last week's figure until someone looks.";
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
      { k: "False alarms", v: 1 / 15, t: 0.15, dir: "≤", tip: "Benign cases routed above their maximum tier: 1 of 15 in the latest run" },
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
      ["Linear regression*", 0.6028, 10669.40], ["SVR*", -0.0923, 17693.04]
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

  var VIZ = { revenue: vizRevenue, exposure: vizExposure, transfer: vizTransfer, leadtime: vizLeadTime, seasonal: vizSeasonal, idle: vizIdle,
              pace: vizPace, counts: vizCounts, master: vizMaster, tax: vizTax, peerpal: vizPeerPal, basket: vizBasket, ibr: vizIbr, ukweli: vizUkweli, eo: vizEo };

  // ---------------------------------------------------------------- page wiring
  function render(container) {
    if (container.dataset.done) return;
    var fn = VIZ[container.dataset.viz];
    if (!fn) return;
    container.dataset.done = "1";
    fn(container, container.hasAttribute("data-mini"));
    if (!container.hasAttribute("data-mini")) bindTips(container);
  }

  // Pure logic is exported for the gate tests (node); the browser never sees module.
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { revenueData: revenueData, basketData: basketData, fee: fee, VIZ: Object.keys(VIZ),
                       exposureBridge: exposureBridge, EXPOSURE: EXPOSURE, paceStatus: paceStatus, reportingData: reportingData, trackAt: trackAt,
                       stockStatus: stockStatus, redistribute: redistribute, TRANSFER_CASES: TRANSFER_CASES, madSpread: madSpread,
                       leadTimeData: leadTimeData, itemLeadTime: itemLeadTime, safetyStock: safetyStock, seasonalAlpha: seasonalAlpha,
                       seasonalBlend: seasonalBlend, idleActionV3: idleActionV3, idleData: idleData, idleSummaryV3: idleSummaryV3,
                       countSource: countSource, countRows: countRows };
  }
  if (typeof document === "undefined") return;

  document.addEventListener("DOMContentLoaded", function () {
    tipEl = document.getElementById("tip");
    document.querySelectorAll(".viz").forEach(render);
  });
})();
