"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../assets/ppm.js");

function ship(date, customer, delivered, produced) {
  const r = P.makeShipment({ date, customer, part: "BRK-101", delivered: String(delivered), produced: produced == null ? "" : String(produced) });
  assert.deepEqual(r.errors, []);
  return r.entry;
}
function rej(date, customer, defect, qty, source, disposition, unitCost, otherCost) {
  const r = P.makeRejection({ date, customer, part: "BRK-101", defect, qty: String(qty), source, disposition, unitCost: unitCost || "", otherCost: otherCost || "" });
  assert.deepEqual(r.errors, []);
  return r.entry;
}

test("parsing: dates, quantities, money in minor units", () => {
  assert.equal(P.isDate("2024-02-29"), true);
  assert.equal(P.isDate("2025-02-29"), false);
  assert.equal(P.isDate("2025-13-01"), false);
  assert.equal(P.parseQty("1,200"), 1200);
  assert.equal(P.parseQty("12.5"), null);
  assert.equal(P.parseQty("-3"), null);
  assert.equal(P.parseMoney("125.5"), 12550);
  assert.equal(P.parseMoney("₹1,234.05"), 123405);
  assert.equal(P.parseMoney("0.1"), 10);
  assert.equal(P.parseMoney(""), 0);
  assert.equal(P.parseMoney("1.234"), null);
  assert.equal(P.parseMoney("abc"), null);
  // 0.1 + 0.2 style float drift cannot happen: sums stay integers
  assert.equal(P.parseMoney("0.10") + P.parseMoney("0.20"), 30);
});

test("formatMoney groups INR in lakhs and PHP in thousands", () => {
  assert.equal(P.formatMoney(12345678905, "INR"), "₹12,34,56,789.05");
  assert.equal(P.formatMoney(12345678905, "PHP"), "₱123,456,789.05");
  assert.equal(P.formatMoney(99900, "INR"), "₹999.00");
  assert.equal(P.formatMoney(0, "PHP"), "₱0.00");
  assert.equal(P.formatMoney(-150, "INR"), "-₹1.50");
});

test("ppm: integer, rounded half up, null without a base", () => {
  assert.equal(P.ppm(3, 10000), 300);
  assert.equal(P.ppm(1, 3), 333333);
  assert.equal(P.ppm(2, 3), 666667);
  assert.equal(P.ppm(1, 8000000), 0); // 0.125 -> 0
  assert.equal(P.ppm(1, 2000000), 1); // 0.5 -> 1 (half up)
  assert.equal(P.ppm(0, 500), 0);
  assert.equal(P.ppm(5, 0), null);
});

test("validation rejects bad rows with readable reasons", () => {
  const r = P.makeRejection({ date: "2025-02-30", customer: "", defect: "", qty: "0", source: "field", disposition: "bin", unitCost: "1.999" });
  assert.equal(r.errors.length, 7);
  const s = P.makeShipment({ date: "2025-01-01", customer: "acme", delivered: "10", produced: "x" });
  assert.deepEqual(s.errors, ["produced qty must be a whole number or blank"]);
  const ok = P.makeRejection({ date: "2025-01-05", customer: " acme auto ", defect: "burr", qty: "4" });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.entry.customer, "ACME AUTO");
  assert.equal(ok.entry.defect, "BURR");
  assert.equal(ok.entry.source, "internal");
  assert.equal(ok.entry.disposition, "scrap");
});

const shipments = [
  ship("2025-01-10", "ACME", 10000, 10400),
  ship("2025-02-10", "ACME", 15000),
  ship("2025-01-15", "BETA", 2000),
];
const rejections = [
  rej("2025-01-12", "ACME", "BURR", 5, "customer", "returned", "50", "2000"),
  rej("2025-02-12", "ACME", "OD-OVERSIZE", 20, "internal", "rework", "12.50"),
  rej("2025-02-14", "ACME", "BURR", 100, "internal", "scrap", "50"),
  rej("2025-01-20", "BETA", "DENT", 4, "customer", "use-as-is", "", "500"),
  rej("2025-01-21", "BETA", "BURR", 2, "internal", "scrap", "80"),
  rej("2025-01-22", "GAMMA", "RUST", 1, "customer", "returned", "10"),
];

test("rejection cost = qty x cost per piece + other cost", () => {
  assert.equal(P.rejectionCost(rejections[0]), 5 * 5000 + 200000);
  assert.equal(P.rejectionCost(rejections[1]), 20 * 1250);
});

test("scorecard: customer PPM vs target, internal PPM, COPQ per customer", () => {
  const sc = P.scorecard(shipments, rejections, { ACME: 250, BETA: 1000 }, {});
  const [acme, beta, gamma] = sc.rows;
  assert.equal(acme.customer, "ACME");
  assert.equal(acme.delivered, 25000);
  assert.equal(acme.produced, 25400); // 10400 given + 15000 defaulted to delivered
  assert.equal(acme.custPPM, 200); // 5 / 25000
  assert.equal(acme.intPPM, P.ppm(120, 25400));
  assert.equal(acme.status, "meets");
  assert.equal(acme.extCost, 225000);
  assert.equal(acme.intCost, 25000 + 500000);
  assert.equal(beta.custPPM, 2000);
  assert.equal(beta.status, "over");
  assert.equal(beta.copq, 50000 + 16000);
  assert.equal(gamma.custPPM, null);
  assert.equal(gamma.status, "no-deliveries");
  assert.equal(sc.total.delivered, 27000);
  assert.equal(sc.total.custRej, 10);
  assert.equal(sc.total.custPPM, P.ppm(10, 27000));
  assert.equal(sc.total.copq, P.copq(rejections, {}).total);
});

test("scorecard respects period and customer filters", () => {
  const jan = P.scorecard(shipments, rejections, {}, { from: "2025-01-01", to: "2025-01-31", customer: "ACME" });
  assert.equal(jan.rows.length, 1);
  assert.equal(jan.rows[0].delivered, 10000);
  assert.equal(jan.rows[0].custPPM, 500);
  assert.equal(jan.rows[0].intRej, 0);
  assert.equal(jan.rows[0].status, "no-target");
  assert.equal(jan.total.delivered, 10000);
});

test("pareto by quantity: sorted, cumulative share, vital few includes the crossing bar", () => {
  const p = P.pareto(rejections, {}, "qty", 80);
  assert.deepEqual(p.rows.map((r) => r.defect), ["BURR", "OD-OVERSIZE", "DENT", "RUST"]);
  assert.equal(p.total, 132);
  assert.equal(p.rows[0].value, 107);
  assert.equal(p.rows[0].share, 81.1);
  assert.equal(p.rows[0].vital, true);
  assert.equal(p.rows[1].vital, false); // BURR alone already passed 80 %
  assert.equal(p.rows[3].cumShare, 100);
});

test("pareto by cost can reorder defects, and filters by source", () => {
  const p = P.pareto(rejections, {}, "cost", 80);
  assert.equal(p.rows[0].defect, "BURR");
  assert.equal(p.rows[0].value, 225000 + 500000 + 16000);
  assert.equal(p.rows[1].defect, "DENT"); // 50000 > OD-OVERSIZE 25000 though fewer pieces
  const cust = P.pareto(rejections, { source: "customer" }, "qty", 80);
  assert.deepEqual(cust.rows.map((r) => [r.defect, r.qty]), [["BURR", 5], ["DENT", 4], ["RUST", 1]]);
  assert.deepEqual(cust.rows.map((r) => r.vital), [true, true, false]);
  assert.equal(P.pareto([], {}, "qty", 80).rows.length, 0);
});

test("pareto ties break by the other measure then code, cutoff falls back to 80", () => {
  const list = [rej("2025-01-01", "A", "ZED", 5, "internal", "scrap", "1"), rej("2025-01-01", "A", "ALPHA", 5, "internal", "scrap", "1"), rej("2025-01-01", "A", "MID", 5, "internal", "scrap", "2")];
  const p = P.pareto(list, {}, "qty", 0);
  assert.equal(p.cutoff, 80);
  assert.deepEqual(p.rows.map((r) => r.defect), ["MID", "ALPHA", "ZED"]);
});

test("copq splits external/internal and by disposition", () => {
  const c = P.copq(rejections, {});
  assert.equal(c.external, 225000 + 50000 + 1000);
  assert.equal(c.internal, 25000 + 500000 + 16000);
  assert.equal(c.total, c.external + c.internal);
  assert.deepEqual(c.byDisposition.scrap, { qty: 102, cost: 516000 });
  assert.deepEqual(c.byDisposition["use-as-is"], { qty: 4, cost: 50000 });
});

test("monthly trend groups by calendar month", () => {
  const m = P.monthly(shipments, rejections, { customer: "ACME" });
  assert.deepEqual(m.map((r) => [r.month, r.custPPM, r.intPPM]), [["2025-01", 500, 0], ["2025-02", 0, P.ppm(120, 15000)]]);
});

test("CSV: quoted fields, round trip, row-numbered import errors, injection guard", () => {
  assert.deepEqual(P.parseCSV('a,"b,c","d ""q"""\r\n1,2,3\n\n'), [["a", "b,c", 'd "q"'], ["1", "2", "3"]]);
  const back = P.importCSV(P.rejectionsCSV(rejections), "rejections");
  assert.deepEqual(back.errors, []);
  assert.deepEqual(back.entries, rejections);
  const sb = P.importCSV(P.shipmentsCSV(shipments), "shipments");
  assert.deepEqual(sb.entries, shipments);
  const bad = P.importCSV("Date,Customer,Defect Code,Rejected Qty,Found at\n2025-01-01,ACME,BURR,3,customer\n2025-01-02,ACME,BURR,x,customer\n", "rejections");
  assert.equal(bad.entries.length, 1);
  assert.equal(bad.entries[0].source, "customer");
  assert.match(bad.errors[0], /^row 3: rejected qty/);
  assert.match(P.toCSV(["n"], [["=1+1"]]), /'=1\+1/);
});
