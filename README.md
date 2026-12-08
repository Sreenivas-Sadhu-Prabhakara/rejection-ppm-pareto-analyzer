# Rejection PPM & Pareto analyzer

A free, browser-only tool for small suppliers: log rejections by **defect code and
quantity**, get the **rejection PPM for each customer** against their quality-agreement
target, a **Pareto of the top defects**, and an estimate of the **cost of poor quality**.
Part of the **Open MSME** family of free tools for micro and small businesses in
**India and the Philippines**.

Live: <https://sreenivas-sadhu-prabhakara.github.io/rejection-ppm-pareto-analyzer/>

## What it does

- **Log dispatches**: date, customer, part, pieces delivered and (optionally) pieces
  produced / inspected in-house.
- **Log rejections**: date, customer, part, defect code, quantity, where it was found
  (customer or in-house), disposition (scrap, rework, use as is / concession, returned /
  replaced), cost per piece and any one-off cost (sorting, debit note, freight), plus a note
  for the lot or NCR / 8D reference. Cost per piece fills in from your last entry for the
  same part and disposition.
- **Customer PPM scorecard**: per customer, pieces delivered, customer-found rejects,
  **customer PPM**, the **target PPM** you type in from their quality agreement, a
  *meets / over target* status, in-house rejects, **in-house PPM** and cost of poor quality,
  with an all-customer total. Export it as CSV or print it.
- **Defect Pareto**: defect codes ranked by rejected pieces *or* by cost, with share,
  cumulative share and the **vital few** marked up to a cutoff you choose (80 % default);
  a bar-and-cumulative-line chart (top 9 + "OTHER"). Filter to customer-found or in-house
  rejects.
- **Cost of poor quality**: external failure (found by the customer) vs internal failure
  (found in-house), and split by disposition.
- **Monthly trend** of customer PPM, in-house PPM and COPQ.
- Filters for period (with this month / last month / year to date / last 12 months
  shortcuts), customer and part apply to every report.
- **CSV import** of your existing rejection or dispatch spreadsheet (bad rows reported by
  row number and skipped), **CSV export**, JSON **backup / restore**, ₹ INR or ₱ PHP display.

## Who it's for

Machine shops, press shops, casting, plastics and other component suppliers whose
customers — OEMs and tier-1s — ask for a monthly rejection-PPM figure that today lives on
scraps of paper, and who want to see which defects actually cost the most.

## Named rules and methods it implements

| Rule / method | What the tool does |
|---|---|
| PPM (parts per million) = rejected ÷ supplied × 1,000,000 | Customer PPM on pieces delivered; in-house PPM on pieces produced (delivered if not given); rounded half up to a whole number using integer arithmetic |
| Customer quality agreements / supplier manuals (each customer's own PPM target and reporting rules) | A target PPM per customer, entered by you, and a meets / over status. The tool has no built-in targets |
| IATF 16949:2016 — monitoring of delivered part quality performance and cost of poor quality as quality metrics | Reports both figures per customer and per month. The standard asks you to monitor them; it does not set targets. Check the clause wording in your copy of the standard |
| Pareto analysis (80/20) | Ranks defect codes by pieces or cost; a code is "vital few" while the cumulative share before it is under the cutoff, so the code that crosses the line is included |
| Cost of poor quality — internal vs external failure cost | Rejected qty × cost per piece + one-off cost, split by where the defect was found and by disposition |
| RFC 4180 (CSV) | Quoted fields on import/export; exported cells starting with `= + - @` are prefixed to stop spreadsheet formula injection |

## Install and run

Static page — no build step, no dependencies, no network calls:

```sh
git clone https://github.com/Sreenivas-Sadhu-Prabhakara/rejection-ppm-pareto-analyzer
cd rejection-ppm-pareto-analyzer
python3 -m http.server 8137
```

Then open <http://localhost:8137/>. Run the tests of the core logic (Node 18+):

```sh
node --test
```

The core calculations are in `assets/ppm.js` (pure functions, no DOM); the UI is
`assets/app.js`.

## Scope and accuracy

- **Data stays in your browser** (localStorage). Nothing is uploaded. Clearing browser data
  deletes it — download a backup regularly.
- PPM is computed by **entry date**: rejects and deliveries logged in the same period are
  compared. Some customers compute PPM on their receipt date, on lots, or exclude
  certain reject types — check your customer's definition.
- Costs are **your inputs**; the tool does not price parts. COPQ here covers **failure costs
  you log** only — not prevention or appraisal costs, warranty or field failures you have
  not entered.
- Defect codes are free text (stored in capitals); there is no defect-code master with
  descriptions — use self-explaining codes.
- One currency per data set; switching ₹/₱ changes display only, nothing is converted.
- Not a full quality system: no NCR / 8D workflow, no customer portal upload, no
  multi-user access.

MIT licensed. Part of Open MSME — <https://sreenivas-sadhu-prabhakara.github.io/openmsme/>.
