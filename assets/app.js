/* Rejection PPM & Pareto analyzer — browser UI. Data in localStorage; nothing leaves the
   browser. All user text is set via textContent. Logic lives in ppm.js. */
(function () {
  "use strict";
  var P = window.PPM;
  var KEY = "omsme-rejection-ppm-v1";
  var SVG = "http://www.w3.org/2000/svg";
  var $ = function (id) { return document.getElementById(id); };

  // ---------- state ----------
  var state = load();
  var view = { from: "", to: "", customer: "", part: "", tab: "rejections" };

  function blank() { return { settings: { currency: "INR", targets: {} }, shipments: [], rejections: [] }; }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || "null");
      if (s && Array.isArray(s.shipments) && Array.isArray(s.rejections)) {
        var b = blank();
        b.settings = Object.assign(b.settings, s.settings);
        b.shipments = s.shipments; b.rejections = s.rejections;
        return b;
      }
    } catch (e) { /* corrupt or blocked storage: start empty */ }
    return blank();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { window.alert("Could not save to this browser's storage (" + e.name + "). Download a backup now."); }
  }
  var seq = 0;
  function makeId() { return Date.now().toString(36) + "-" + (seq++).toString(36) + Math.random().toString(36).slice(2, 6); }
  function cur() { return state.settings.currency; }
  function money(m) { return P.formatMoney(m, cur()); }
  function n(x) { return x == null ? "—" : x.toLocaleString(cur() === "INR" ? "en-IN" : "en-PH"); }
  function filt(extra) { return Object.assign({ from: view.from, to: view.to, customer: view.customer, part: view.part }, extra); }

  // ---------- dates ----------
  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function today() { return iso(new Date()); }
  function setRange(kind) {
    var d = new Date(), y = d.getFullYear(), m = d.getMonth();
    if (kind === "month") { view.from = iso(new Date(y, m, 1)); view.to = iso(new Date(y, m + 1, 0)); }
    else if (kind === "prev") { view.from = iso(new Date(y, m - 1, 1)); view.to = iso(new Date(y, m, 0)); }
    else if (kind === "ytd") { view.from = y + "-01-01"; view.to = today(); }
    else if (kind === "12") { view.from = iso(new Date(y, m - 11, 1)); view.to = iso(new Date(y, m + 1, 0)); }
    else { view.from = ""; view.to = ""; }
    $("f-from").value = view.from; $("f-to").value = view.to;
    render();
  }

  // ---------- DOM helpers ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function td(text, cls) { return el("td", cls, text); }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function svg(tag, attrs, text) {
    var e = document.createElementNS(SVG, tag);
    Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text != null) e.textContent = text;
    return e;
  }
  function emptyRow(tbody, cols, text) { var tr = el("tr"); var c = td(text, "fine"); c.colSpan = cols; tr.appendChild(c); tbody.appendChild(tr); }
  function uniq(key) {
    var s = {};
    state.shipments.concat(state.rejections).forEach(function (e) { if (e[key]) s[e[key]] = 1; });
    return Object.keys(s).sort();
  }
  function fillSelect(sel, values, firstLabel) {
    var keep = sel.value;
    clear(sel);
    var o = el("option", null, firstLabel); o.value = ""; sel.appendChild(o);
    values.forEach(function (v) { var x = el("option", null, v); x.value = v; sel.appendChild(x); });
    sel.value = values.indexOf(keep) >= 0 ? keep : "";
    return sel.value;
  }
  function fillList(dl, values) { clear(dl); values.forEach(function (v) { var o = el("option"); o.value = v; dl.appendChild(o); }); }

  // ---------- render ----------
  function render() {
    view.customer = fillSelect($("f-customer"), uniq("customer"), "All customers");
    view.part = fillSelect($("f-part"), uniq("part"), "All parts");
    fillList($("dl-customers"), uniq("customer"));
    fillList($("dl-parts"), uniq("part"));
    fillList($("dl-defects"), state.rejections.map(function (r) { return r.defect; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort());
    Array.prototype.forEach.call(document.querySelectorAll("[data-cur]"), function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-cur") === cur())); });
    Array.prototype.forEach.call(document.querySelectorAll(".cursym"), function (s) { s.textContent = cur() === "PHP" ? "₱" : "₹"; });
    $("empty").hidden = state.shipments.length + state.rejections.length > 0;
    var sc = P.scorecard(state.shipments, state.rejections, state.settings.targets, filt());
    renderTiles(sc.total);
    renderPareto();
    renderScorecard(sc);
    renderCopq();
    renderMonthly();
    renderEntries();
  }

  function renderTiles(t) {
    var box = $("tiles"); clear(box);
    [[n(t.custPPM), "Customer PPM"], [n(t.intPPM), "In-house PPM"], [money(t.copq), "Cost of poor quality"],
      [n(t.custRej) + " / " + n(t.intRej), "Rejects: customer / in-house"], [n(t.delivered), "Pieces delivered"]].forEach(function (x) {
      var d = el("div", "tile"); d.appendChild(el("span", "n", x[0])); d.appendChild(el("span", "k", x[1])); box.appendChild(d);
    });
  }

  function renderPareto() {
    var cut = Number($("p-cut").value);
    var p = P.pareto(state.rejections, filt({ source: $("p-source").value }), $("p-by").value, cut);
    var body = $("p-rows"); clear(body);
    if (!p.rows.length) emptyRow(body, 7, "No rejections in this selection.");
    p.rows.forEach(function (r, i) {
      var tr = el("tr");
      tr.appendChild(td(String(i + 1)));
      tr.appendChild(td(r.defect, "code"));
      tr.appendChild(td(n(r.qty), "num"));
      tr.appendChild(td(money(r.cost), "num"));
      tr.appendChild(td(r.share.toFixed(1) + " %", "num"));
      tr.appendChild(td(r.cumShare.toFixed(1) + " %", "num"));
      tr.appendChild(td(r.vital ? "Vital few" : "", r.vital ? "vital" : ""));
      body.appendChild(tr);
    });
    drawChart(p);
  }

  // Bars = value per defect code (top 9 + OTHER), line = cumulative %, dashed line = cutoff.
  function drawChart(p) {
    var box = $("chart"); clear(box);
    if (!p.rows.length || !p.total) return;
    var rows = p.rows.slice();
    if (rows.length > 10) {
      var rest = rows.splice(9);
      rows.push({ defect: "OTHER (" + rest.length + ")", value: rest.reduce(function (s, r) { return s + r.value; }, 0), vital: false, cumShare: 100 });
    }
    var W = 640, H = 290, L = 56, R = 44, T = 14, B = 70, w = W - L - R, h = H - T - B;
    var max = rows[0].value, slot = w / rows.length, bw = Math.min(56, slot * 0.7);
    var label = (p.by === "cost" ? "Cost" : "Rejected pieces") + " by defect code";
    var s = svg("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "Pareto chart: " + label + ". " +
      rows.map(function (r) { return r.defect + " " + r.cumShare.toFixed(1) + "% cumulative"; }).join(", ") });
    s.appendChild(svg("line", { x1: L, y1: T + h, x2: L + w, y2: T + h, "class": "axis" }));
    s.appendChild(svg("line", { x1: L, y1: T, x2: L, y2: T + h, "class": "axis" }));
    s.appendChild(svg("line", { x1: L + w, y1: T, x2: L + w, y2: T + h, "class": "axis" }));
    [0, 0.5, 1].forEach(function (f) {
      var y = T + h - f * h;
      var v = p.by === "cost" ? P.formatMoney(Math.round(max * f), cur()).replace(/\.\d\d$/, "") : String(Math.round(max * f));
      s.appendChild(svg("text", { x: L - 6, y: y + 4, "text-anchor": "end" }, v));
      s.appendChild(svg("text", { x: L + w + 6, y: y + 4 }, Math.round(f * 100) + "%"));
    });
    var cy = T + h - (p.cutoff / 100) * h;
    s.appendChild(svg("line", { x1: L, y1: cy, x2: L + w, y2: cy, "class": "cut" }));
    var pts = [];
    rows.forEach(function (r, i) {
      var x = L + slot * i + (slot - bw) / 2, bh = max ? (r.value / max) * h : 0;
      s.appendChild(svg("rect", { x: x, y: T + h - bh, width: bw, height: bh, "class": r.vital ? "bar" : "bar trivial" }));
      var cx = L + slot * i + slot / 2;
      var code = r.defect.length > 12 ? r.defect.slice(0, 11) + "…" : r.defect;
      s.appendChild(svg("text", { x: cx, y: T + h + 12, "text-anchor": "end", "class": "code", transform: "rotate(-35 " + cx + " " + (T + h + 12) + ")" }, code));
      pts.push(cx + "," + (T + h - (r.cumShare / 100) * h));
    });
    s.appendChild(svg("polyline", { points: pts.join(" "), "class": "cum" }));
    pts.forEach(function (pt) { var a = pt.split(","); s.appendChild(svg("circle", { cx: a[0], cy: a[1], r: 3, "class": "dotc" })); });
    box.appendChild(s);
  }

  var STATUS = { meets: ["Meets target", "st-meets"], over: ["Over target", "st-over"], "no-target": ["No target set", "st-none"], "no-deliveries": ["No deliveries logged", "st-over"] };
  function renderScorecard(sc) {
    var body = $("sc-rows"), foot = $("sc-foot"); clear(body); clear(foot);
    if (!sc.rows.length) emptyRow(body, 9, "No dispatches or rejections in this selection.");
    sc.rows.forEach(function (r) {
      var tr = el("tr");
      tr.appendChild(td(r.customer, "code"));
      tr.appendChild(td(n(r.delivered), "num"));
      tr.appendChild(td(n(r.custRej), "num"));
      tr.appendChild(td(n(r.custPPM), "num"));
      var tc = td(null, "num"), inp = el("input", "target");
      inp.type = "number"; inp.min = "0"; inp.step = "1"; inp.inputMode = "numeric";
      inp.value = r.target == null ? "" : String(r.target);
      inp.setAttribute("aria-label", "Target PPM for " + r.customer);
      inp.addEventListener("change", function () {
        var v = P.parseQty(inp.value);
        // re-render removes this input; a second change fired by that blur must be a no-op
        if (v === (state.settings.targets[r.customer] == null ? null : state.settings.targets[r.customer])) return;
        if (v === null) delete state.settings.targets[r.customer]; else state.settings.targets[r.customer] = v;
        save(); render();
      });
      tc.appendChild(inp); tr.appendChild(tc);
      var st = STATUS[r.status], sc2 = td(null, st[1]); sc2.appendChild(el("span", "badge", st[0])); tr.appendChild(sc2);
      tr.appendChild(td(n(r.intRej), "num"));
      tr.appendChild(td(n(r.intPPM), "num"));
      tr.appendChild(td(money(r.copq), "num"));
      body.appendChild(tr);
    });
    if (sc.rows.length > 1) {
      var t = sc.total, tr = el("tr");
      [[t.customer], [n(t.delivered), "num"], [n(t.custRej), "num"], [n(t.custPPM), "num"], [""], [""], [n(t.intRej), "num"], [n(t.intPPM), "num"], [money(t.copq), "num"]]
        .forEach(function (c) { tr.appendChild(td(c[0], c[1])); });
      foot.appendChild(tr);
    }
  }

  var DISP = { scrap: "Scrap", rework: "Rework", "use-as-is": "Use as is (concession)", returned: "Returned / replaced" };
  function renderCopq() {
    var c = P.copq(state.rejections, filt()), body = $("copq-rows"); clear(body);
    function row(label, val, cls) { var tr = el("tr", cls); tr.appendChild(td(label)); tr.appendChild(td(val, "num")); body.appendChild(tr); }
    row("External failure (found by customer)", money(c.external));
    row("Internal failure (found in-house)", money(c.internal));
    P.DISPOSITIONS.forEach(function (d) {
      var x = c.byDisposition[d];
      if (x.qty) row(DISP[d] + " · " + n(x.qty) + " pcs", money(x.cost), "sub");
    });
    row("Total cost of poor quality", money(c.total), "total");
  }

  function renderMonthly() {
    var body = $("m-rows"); clear(body);
    var rows = P.monthly(state.shipments, state.rejections, filt());
    if (!rows.length) emptyRow(body, 5, "Nothing logged in this selection.");
    rows.forEach(function (r) {
      var tr = el("tr");
      [[r.month, "code"], [n(r.delivered), "num"], [n(r.custPPM), "num"], [n(r.intPPM), "num"], [money(r.cost), "num"]].forEach(function (c) { tr.appendChild(td(c[0], c[1])); });
      body.appendChild(tr);
    });
  }

  var SRC = { customer: "Customer", internal: "In-house" };
  function renderEntries() {
    var rej = view.tab === "rejections";
    var head = $("e-head"), body = $("e-rows"); clear(head); clear(body);
    var cols = rej ? ["Date", "Customer", "Part", "Defect", "Found at", "Disposition", "Qty", "Cost", "Note", ""] : ["Date", "Customer", "Part", "Delivered", "Produced", ""];
    var hr = el("tr");
    cols.forEach(function (c) { var th = el("th", /^(Qty|Cost|Delivered|Produced)$/.test(c) ? "num" : null, c); if (!c) th.appendChild(el("span", "sr", "Actions")); hr.appendChild(th); });
    head.appendChild(hr);
    var list = (rej ? state.rejections : state.shipments).filter(function (e) { return P.matches(e, filt()); });
    list = list.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    $("e-count").textContent = "(" + list.length + ")";
    if (!list.length) emptyRow(body, cols.length, "No entries in this selection.");
    list.slice(0, 200).forEach(function (e) {
      var tr = el("tr");
      var cells = rej ? [[e.date, "nowrap"], [e.customer], [e.part], [e.defect, "code"], [SRC[e.source]], [DISP[e.disposition]], [n(e.qty), "num"], [money(P.rejectionCost(e)), "num"], [e.note]]
        : [[e.date, "nowrap"], [e.customer], [e.part], [n(e.delivered), "num"], [e.produced == null ? "—" : n(e.produced), "num"]];
      cells.forEach(function (c) { tr.appendChild(td(c[0], c[1])); });
      var act = td(null), b = el("button", "btn ghost small danger", "Delete");
      b.type = "button";
      b.setAttribute("aria-label", "Delete entry of " + e.date + " for " + e.customer);
      b.addEventListener("click", function () {
        if (!window.confirm("Delete this entry?")) return;
        var arr = rej ? state.rejections : state.shipments;
        var i = arr.indexOf(e); if (i >= 0) arr.splice(i, 1);
        save(); render();
      });
      act.appendChild(b); tr.appendChild(act);
      body.appendChild(tr);
    });
    if (list.length > 200) emptyRow(body, cols.length, "Showing the newest 200 of " + list.length + ". Narrow the filters or export CSV to see all.");
  }

  // ---------- forms ----------
  function val(id) { return $(id).value; }
  $("f-rej").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var res = P.makeRejection({ date: val("r-date"), customer: val("r-customer"), part: val("r-part"), defect: val("r-defect"), source: val("r-source"),
      disposition: val("r-disposition"), qty: val("r-qty"), unitCost: val("r-unitCost"), otherCost: val("r-otherCost"), note: val("r-note") });
    $("r-errors").textContent = res.errors.join("\n");
    if (res.errors.length) return;
    res.entry.id = makeId();
    state.rejections.push(res.entry);
    save();
    ["r-defect", "r-qty", "r-otherCost", "r-note"].forEach(function (id) { $(id).value = ""; });
    $("r-defect").focus();
    render();
  });
  $("f-ship").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var res = P.makeShipment({ date: val("s-date"), customer: val("s-customer"), part: val("s-part"), delivered: val("s-delivered"), produced: val("s-produced") });
    $("s-errors").textContent = res.errors.join("\n");
    if (res.errors.length) return;
    res.entry.id = makeId();
    state.shipments.push(res.entry);
    save();
    ["s-delivered", "s-produced"].forEach(function (id) { $(id).value = ""; });
    $("s-delivered").focus();
    render();
  });
  // Prefill cost per piece from the latest entry for the same part + disposition.
  function prefillCost() {
    if ($("r-unitCost").value !== "") return;
    var part = val("r-part").trim().toUpperCase(), d = val("r-disposition");
    if (!part) return;
    for (var i = state.rejections.length - 1; i >= 0; i--) {
      var r = state.rejections[i];
      if (r.part === part && r.disposition === d && r.unitCost) { $("r-unitCost").value = P.minorToText(r.unitCost); return; }
    }
  }
  $("r-part").addEventListener("change", prefillCost);
  $("r-disposition").addEventListener("change", function () { $("r-unitCost").value = ""; prefillCost(); });
  $("r-date").value = today(); $("s-date").value = today();

  // ---------- filters & controls ----------
  $("f-from").addEventListener("change", function () { view.from = this.value; render(); });
  $("f-to").addEventListener("change", function () { view.to = this.value; render(); });
  $("f-customer").addEventListener("change", function () { view.customer = this.value; render(); });
  $("f-part").addEventListener("change", function () { view.part = this.value; render(); });
  ["p-by", "p-source", "p-cut"].forEach(function (id) { $(id).addEventListener("change", renderPareto); });
  Array.prototype.forEach.call(document.querySelectorAll("[data-range]"), function (b) {
    b.addEventListener("click", function () { setRange(b.getAttribute("data-range")); });
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-cur]"), function (b) {
    b.addEventListener("click", function () { state.settings.currency = b.getAttribute("data-cur"); save(); render(); });
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-tab]"), function (b) {
    b.addEventListener("click", function () {
      view.tab = b.getAttribute("data-tab");
      Array.prototype.forEach.call(document.querySelectorAll("[data-tab]"), function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      renderEntries();
    });
  });
  $("print").addEventListener("click", function () { window.print(); });

  // ---------- import / export ----------
  function download(name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = el("a"); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function msg(text, ok) { var m = $("io-msg"); m.textContent = text; m.className = ok ? "errors ok" : "errors"; }
  $("rej-csv").addEventListener("click", function () { download("rejections-" + today() + ".csv", P.rejectionsCSV(state.rejections), "text/csv"); });
  $("ship-csv").addEventListener("click", function () { download("dispatches-" + today() + ".csv", P.shipmentsCSV(state.shipments), "text/csv"); });
  $("sc-csv").addEventListener("click", function () {
    var sc = P.scorecard(state.shipments, state.rejections, state.settings.targets, filt());
    var rows = sc.rows.concat([sc.total]).map(function (r) {
      return [r.customer, r.delivered, r.custRej, r.custPPM == null ? "" : r.custPPM, r.target == null ? "" : r.target, r.status || "",
        r.produced, r.intRej, r.intPPM == null ? "" : r.intPPM, P.minorToText(r.extCost), P.minorToText(r.intCost), P.minorToText(r.copq)];
    });
    var head = ["customer", "delivered", "customer_rejects", "customer_ppm", "target_ppm", "status", "produced", "inhouse_rejects", "inhouse_ppm", "external_failure_cost", "internal_failure_cost", "copq"];
    download("ppm-scorecard-" + (view.from || "start") + "-to-" + (view.to || today()) + ".csv", P.toCSV(head, rows), "text/csv");
  });
  $("csv-in").addEventListener("change", function () {
    var f = this.files[0], kind = val("csv-kind"), input = this;
    if (!f) return;
    f.text().then(function (text) {
      var res = P.importCSV(text, kind);
      res.entries.forEach(function (e) { e.id = makeId(); });
      Array.prototype.push.apply(kind === "shipments" ? state.shipments : state.rejections, res.entries);
      save(); render();
      var more = res.errors.length > 20 ? "\n… and " + (res.errors.length - 20) + " more" : "";
      msg("Imported " + res.entries.length + " " + (kind === "shipments" ? "dispatches" : "rejections") + "." +
        (res.errors.length ? " Skipped " + res.errors.length + ":\n" + res.errors.slice(0, 20).join("\n") + more : ""), !res.errors.length);
    }).catch(function (e) { msg("Could not read the file: " + e.message); }).then(function () { input.value = ""; });
  });
  $("backup").addEventListener("click", function () { download("rejection-ppm-backup-" + today() + ".json", JSON.stringify(state, null, 1), "application/json"); });
  $("restore").addEventListener("change", function () {
    var f = this.files[0], input = this;
    if (!f) return;
    f.text().then(function (text) {
      var s = JSON.parse(text);
      if (!s || !Array.isArray(s.shipments) || !Array.isArray(s.rejections)) throw new Error("not a backup from this tool");
      var bad = 0, ships = [], rejs = [];
      // Re-validate every row: a backup is a file from outside the app.
      s.shipments.forEach(function (x) { var r = P.makeShipment(x); if (r.errors.length) bad++; else { r.entry.id = x.id || makeId(); ships.push(r.entry); } });
      s.rejections.forEach(function (x) {
        var r = P.makeRejection(Object.assign({}, x, { unitCost: P.minorToText(x.unitCost || 0), otherCost: P.minorToText(x.otherCost || 0) }));
        if (r.errors.length) bad++; else { r.entry.id = x.id || makeId(); rejs.push(r.entry); }
      });
      if (!window.confirm("Replace all current data with this backup (" + ships.length + " dispatches, " + rejs.length + " rejections)?")) return;
      var targets = {};
      Object.keys((s.settings && s.settings.targets) || {}).forEach(function (k) { var v = P.parseQty(s.settings.targets[k]); if (v !== null) targets[k] = v; });
      state = { settings: { currency: s.settings && s.settings.currency === "PHP" ? "PHP" : "INR", targets: targets }, shipments: ships, rejections: rejs };
      save(); render();
      msg("Backup restored." + (bad ? " " + bad + " invalid rows were skipped." : ""), !bad);
    }).catch(function (e) { msg("Could not restore: " + e.message); }).then(function () { input.value = ""; });
  });
  $("clear").addEventListener("click", function () {
    if (!window.confirm("Delete ALL dispatches, rejections and targets from this browser? Download a backup first if you may need them.")) return;
    state = blank(); save(); render();
  });

  // ---------- sample data ----------
  $("demo").addEventListener("click", function () {
    var rnd = 42;
    function r(k) { rnd = (rnd * 1103515245 + 12345) % 2147483648; return rnd % k; }
    var d = new Date(), custs = [["SAHYADRI AUTO", "BRK-101", 250], ["LUZON MOTORS", "HUB-220", 500], ["DECCAN TRACTORS", "PIN-033", 1000]];
    var defects = [["BURR", 40], ["OD-OVERSIZE", 22], ["THREAD-NG", 12], ["DENT", 8], ["RUST", 6], ["PORE", 4], ["MISSING-OP", 3], ["WRONG-PART", 2]];
    var pool = []; defects.forEach(function (x) { for (var i = 0; i < x[1]; i++) pool.push(x[0]); });
    for (var mo = 5; mo >= 0; mo--) {
      custs.forEach(function (c, ci) {
        var date = iso(new Date(d.getFullYear(), d.getMonth() - mo, 5 + ci * 7));
        var deliv = 4000 + r(6) * 1000, prod = deliv + 150 + r(200);
        state.shipments.push({ id: makeId(), date: date, customer: c[0], part: c[1], delivered: deliv, produced: prod });
        for (var k = 0; k < 4 + r(4); k++) {
          var cust = r(5) === 0, disp = cust ? (r(2) ? "returned" : "use-as-is") : (r(3) ? "scrap" : "rework");
          state.rejections.push({ id: makeId(), date: date, customer: c[0], part: c[1], defect: pool[r(pool.length)], source: cust ? "customer" : "internal",
            disposition: disp, qty: cust ? 1 + r(4) : 3 + r(25), unitCost: disp === "rework" ? 1500 : 4800 + ci * 2500,
            otherCost: cust ? 150000 + r(5) * 50000 : 0, note: cust ? "Sorting + debit note" : "" });
        }
        state.settings.targets[c[0]] = c[2];
      });
    }
    save(); render();
  });

  render();
})();
