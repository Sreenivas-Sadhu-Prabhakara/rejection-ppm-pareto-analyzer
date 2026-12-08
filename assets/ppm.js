/* Rejection PPM & Pareto analyzer — pure logic, no DOM, no network.
   Quantities are whole pieces; money is integer minor units (paise / centavos).
   Dates are "YYYY-MM-DD" strings, which sort and compare as text.
   Works as a browser global (window.PPM) and a CommonJS module. */
(function (root) {
  "use strict";

  var ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var SOURCES = ["customer", "internal"];
  var DISPOSITIONS = ["scrap", "rework", "use-as-is", "returned"];

  // ---------- parsing ----------
  function isDate(s) {
    var m = ISO_RE.exec(String(s == null ? "" : s).trim());
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (y < 1900 || mo < 1 || mo > 12 || d < 1) return false;
    var dim = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
    return d <= dim;
  }

  // Whole non-negative piece count, or null. Accepts "1,200" and "1200".
  function parseQty(s) {
    var t = String(s == null ? "" : s).replace(/[,\s]/g, "");
    if (!/^\d+$/.test(t)) return null;
    var n = Number(t);
    return Number.isSafeInteger(n) ? n : null;
  }

  // Money text -> integer minor units, or null. Up to 2 decimals, no floats involved.
  // Blank is 0 so optional cost fields can stay empty.
  function parseMoney(s) {
    var t = String(s == null ? "" : s).replace(/[,\s₹₱]/g, "");
    if (t === "") return 0;
    var m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(t);
    if (!m) return null;
    var minor = Number(m[1]) * 100 + Number(((m[2] || "") + "00").slice(0, 2));
    return Number.isSafeInteger(minor) ? minor : null;
  }

  // Integer minor units -> "1,23,456.78" (INR, lakh grouping) or "123,456.78" (PHP).
  function formatMoney(minor, cur) {
    var neg = minor < 0, a = Math.abs(minor);
    var whole = String(Math.floor(a / 100)), frac = String(a % 100).padStart(2, "0");
    var g;
    if (cur === "INR" && whole.length > 3) {
      var head = whole.slice(0, -3), tail = whole.slice(-3);
      g = head.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + tail;
    } else {
      g = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    }
    return (neg ? "-" : "") + (cur === "PHP" ? "₱" : "₹") + g + "." + frac;
  }

  // ---------- metrics ----------
  // Parts per million, rounded half up, using integers only. null when nothing was supplied.
  function ppm(rejected, total) {
    if (!(total > 0)) return null;
    return Math.floor((rejected * 2000000 + total) / (2 * total));
  }

  // Share as a percentage with one decimal (display only; inputs are integers).
  function pct(part, whole) {
    if (!(whole > 0)) return 0;
    return Math.round(part * 1000 / whole) / 10;
  }

  function rejectionCost(r) {
    return r.qty * (r.unitCost || 0) + (r.otherCost || 0);
  }

  // ---------- validation ----------
  function str(v, max) { return String(v == null ? "" : v).trim().slice(0, max || 120); }

  // Raw form/CSV values -> {entry, errors}. Codes and customers are upper/trim-normalised
  // so "acme " and "ACME" are one customer.
  function makeShipment(raw) {
    var errors = [];
    var e = {
      date: str(raw.date, 10),
      customer: str(raw.customer, 80).toUpperCase(),
      part: str(raw.part, 60).toUpperCase(),
      delivered: parseQty(raw.delivered),
      produced: str(raw.produced) === "" ? null : parseQty(raw.produced)
    };
    if (!isDate(e.date)) errors.push("date must be a real date (YYYY-MM-DD)");
    if (!e.customer) errors.push("customer is required");
    if (e.delivered === null) errors.push("delivered qty must be a whole number");
    if (str(raw.produced) !== "" && e.produced === null) errors.push("produced qty must be a whole number or blank");
    return { entry: e, errors: errors };
  }

  function makeRejection(raw) {
    var errors = [];
    var e = {
      date: str(raw.date, 10),
      customer: str(raw.customer, 80).toUpperCase(),
      part: str(raw.part, 60).toUpperCase(),
      defect: str(raw.defect, 30).toUpperCase(),
      source: str(raw.source, 20).toLowerCase() || "internal",
      disposition: str(raw.disposition, 20).toLowerCase() || "scrap",
      qty: parseQty(raw.qty),
      unitCost: parseMoney(raw.unitCost),
      otherCost: parseMoney(raw.otherCost),
      note: str(raw.note, 200)
    };
    if (!isDate(e.date)) errors.push("date must be a real date (YYYY-MM-DD)");
    if (!e.customer) errors.push("customer is required");
    if (!e.defect) errors.push("defect code is required");
    if (SOURCES.indexOf(e.source) < 0) errors.push("found at must be customer or internal");
    if (DISPOSITIONS.indexOf(e.disposition) < 0) errors.push("disposition must be one of " + DISPOSITIONS.join(", "));
    if (e.qty === null || e.qty === 0) errors.push("rejected qty must be a whole number above 0");
    if (e.unitCost === null) errors.push("cost per piece must be an amount like 125.50");
    if (e.otherCost === null) errors.push("other cost must be an amount like 2500");
    if (e.qty && e.unitCost !== null && e.otherCost !== null && !Number.isSafeInteger(rejectionCost(e))) errors.push("cost is too large");
    return { entry: e, errors: errors };
  }

  // ---------- filtering ----------
  // f: {from, to, customer, part, source}; blank fields match everything.
  function matches(e, f) {
    f = f || {};
    if (f.from && e.date < f.from) return false;
    if (f.to && e.date > f.to) return false;
    if (f.customer && e.customer !== f.customer) return false;
    if (f.part && e.part !== f.part) return false;
    if (f.source && e.source !== undefined && e.source !== f.source) return false;
    return true;
  }
  function select(list, f) { return list.filter(function (e) { return matches(e, f); }); }

  // ---------- per-customer scorecard ----------
  // Customer PPM  = rejects found by the customer ÷ pieces delivered to them × 1e6.
  // Internal PPM  = rejects found in-house ÷ pieces produced × 1e6 (produced defaults to delivered).
  function scorecard(shipments, rejections, targets, f) {
    var base = { from: f && f.from, to: f && f.to, part: f && f.part };
    var by = {};
    function row(c) {
      return by[c] || (by[c] = { customer: c, delivered: 0, produced: 0, custRej: 0, intRej: 0, extCost: 0, intCost: 0 });
    }
    select(shipments, base).forEach(function (s) {
      var r = row(s.customer);
      r.delivered += s.delivered;
      r.produced += s.produced == null ? s.delivered : s.produced;
    });
    select(rejections, base).forEach(function (j) {
      var r = row(j.customer), c = rejectionCost(j);
      if (j.source === "customer") { r.custRej += j.qty; r.extCost += c; }
      else { r.intRej += j.qty; r.intCost += c; }
    });
    var rows = Object.keys(by).sort().map(function (k) {
      var r = by[k];
      r.custPPM = ppm(r.custRej, r.delivered);
      r.intPPM = ppm(r.intRej, r.produced);
      r.copq = r.extCost + r.intCost;
      r.target = targets && targets[k] != null ? targets[k] : null;
      r.status = r.custPPM == null ? "no-deliveries" : r.target == null ? "no-target" : r.custPPM <= r.target ? "meets" : "over";
      return r;
    });
    if (f && f.customer) rows = rows.filter(function (r) { return r.customer === f.customer; });
    var t = { customer: "All customers", delivered: 0, produced: 0, custRej: 0, intRej: 0, extCost: 0, intCost: 0 };
    rows.forEach(function (r) {
      ["delivered", "produced", "custRej", "intRej", "extCost", "intCost"].forEach(function (k) { t[k] += r[k]; });
    });
    t.custPPM = ppm(t.custRej, t.delivered);
    t.intPPM = ppm(t.intRej, t.produced);
    t.copq = t.extCost + t.intCost;
    return { rows: rows, total: t };
  }

  // ---------- Pareto ----------
  // by: "qty" or "cost". A code is in the "vital few" when the cumulative share before it is
  // still under the cutoff, so the bar that crosses the line is included.
  function pareto(rejections, f, by, cutoffPct) {
    by = by === "cost" ? "cost" : "qty";
    var cut = cutoffPct > 0 && cutoffPct <= 100 ? cutoffPct : 80;
    var agg = {};
    select(rejections, f).forEach(function (r) {
      var a = agg[r.defect] || (agg[r.defect] = { defect: r.defect, qty: 0, cost: 0, entries: 0 });
      a.qty += r.qty;
      a.cost += rejectionCost(r);
      a.entries += 1;
    });
    var rows = Object.keys(agg).map(function (k) { return agg[k]; });
    rows.sort(function (a, b) {
      return (b[by] - a[by]) || (by === "qty" ? b.cost - a.cost : b.qty - a.qty) || (a.defect < b.defect ? -1 : 1);
    });
    var total = rows.reduce(function (s, r) { return s + r[by]; }, 0);
    var cum = 0;
    rows.forEach(function (r) {
      r.value = r[by];
      r.vital = total > 0 && cum * 100 < cut * total;
      cum += r.value;
      r.share = pct(r.value, total);
      r.cumShare = pct(cum, total);
    });
    return { by: by, cutoff: cut, total: total, rows: rows };
  }

  // ---------- COPQ ----------
  function copq(rejections, f) {
    var out = { total: 0, external: 0, internal: 0, byDisposition: {} };
    DISPOSITIONS.forEach(function (d) { out.byDisposition[d] = { qty: 0, cost: 0 }; });
    select(rejections, f).forEach(function (r) {
      var c = rejectionCost(r);
      out.total += c;
      if (r.source === "customer") out.external += c; else out.internal += c;
      out.byDisposition[r.disposition].qty += r.qty;
      out.byDisposition[r.disposition].cost += c;
    });
    return out;
  }

  // ---------- monthly trend ----------
  function monthly(shipments, rejections, f) {
    var m = {};
    function row(k) { return m[k] || (m[k] = { month: k, delivered: 0, produced: 0, custRej: 0, intRej: 0, cost: 0 }); }
    select(shipments, f).forEach(function (s) {
      var r = row(s.date.slice(0, 7));
      r.delivered += s.delivered;
      r.produced += s.produced == null ? s.delivered : s.produced;
    });
    select(rejections, f).forEach(function (j) {
      var r = row(j.date.slice(0, 7));
      if (j.source === "customer") r.custRej += j.qty; else r.intRej += j.qty;
      r.cost += rejectionCost(j);
    });
    return Object.keys(m).sort().map(function (k) {
      var r = m[k];
      r.custPPM = ppm(r.custRej, r.delivered);
      r.intPPM = ppm(r.intRej, r.produced);
      return r;
    });
  }

  // ---------- CSV (RFC 4180) ----------
  function parseCSV(text) {
    var rows = [], row = [], cell = "", q = false, i = 0, s = String(text || "").replace(/^﻿/, "");
    for (; i < s.length; i++) {
      var ch = s[i];
      if (q) {
        if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === ",") { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && s[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return c.trim() !== ""; }); });
  }

  function csvCell(v) {
    var t = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; // stop spreadsheet formula injection
    return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  function toCSV(header, rows) {
    return [header].concat(rows).map(function (r) { return r.map(csvCell).join(","); }).join("\r\n") + "\r\n";
  }

  // Header row (case-insensitive) -> objects; returns {entries, errors:["row N: ..."]}.
  function importCSV(text, kind) {
    var rows = parseCSV(text), make = kind === "shipments" ? makeShipment : makeRejection;
    if (!rows.length) return { entries: [], errors: ["file is empty"] };
    var head = rows[0].map(function (h) { return h.trim().toLowerCase().replace(/[\s-]+/g, "_"); });
    var alias = { found_at: "source", unit_cost: "unitCost", cost_per_piece: "unitCost", other_cost: "otherCost", defect_code: "defect", part_no: "part", delivered_qty: "delivered", produced_qty: "produced", rejected_qty: "qty" };
    head = head.map(function (h) { return alias[h] || h; });
    var entries = [], errors = [];
    rows.slice(1).forEach(function (r, i) {
      var raw = {};
      head.forEach(function (h, j) { raw[h] = r[j]; });
      var res = make(raw);
      if (res.errors.length) errors.push("row " + (i + 2) + ": " + res.errors.join("; "));
      else entries.push(res.entry);
    });
    return { entries: entries, errors: errors };
  }

  function minorToText(minor) { return Math.floor(minor / 100) + "." + String(minor % 100).padStart(2, "0"); }

  var SHIP_HEAD = ["date", "customer", "part", "delivered", "produced"];
  var REJ_HEAD = ["date", "customer", "part", "defect", "source", "disposition", "qty", "unit_cost", "other_cost", "note"];
  function shipmentsCSV(list) {
    return toCSV(SHIP_HEAD, list.map(function (s) { return [s.date, s.customer, s.part, s.delivered, s.produced == null ? "" : s.produced]; }));
  }
  function rejectionsCSV(list) {
    return toCSV(REJ_HEAD, list.map(function (r) {
      return [r.date, r.customer, r.part, r.defect, r.source, r.disposition, r.qty, minorToText(r.unitCost), minorToText(r.otherCost), r.note];
    }));
  }

  var api = {
    SOURCES: SOURCES, DISPOSITIONS: DISPOSITIONS,
    isDate: isDate, parseQty: parseQty, parseMoney: parseMoney, formatMoney: formatMoney, minorToText: minorToText,
    ppm: ppm, pct: pct, rejectionCost: rejectionCost,
    makeShipment: makeShipment, makeRejection: makeRejection, matches: matches, select: select,
    scorecard: scorecard, pareto: pareto, copq: copq, monthly: monthly,
    parseCSV: parseCSV, toCSV: toCSV, importCSV: importCSV, shipmentsCSV: shipmentsCSV, rejectionsCSV: rejectionsCSV
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PPM = api;
})(typeof self !== "undefined" ? self : this);
