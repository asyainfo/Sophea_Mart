import { fmt, fmtKHR, getRuntimeExchangeRate } from "../../../shared/utils/currency.js";
import { escapePrintHtml, printHtmlIsolated } from "../../../shared/utils/thermalPrinter.js";
import { getCategoryLabel } from "../data/categories.js";
import { toCambodiaDateKey } from "./product.js";
import { formatMartKhmerDate } from "./martCreditPrinter.js";

const SHOP_NAME_KM = "សុភា ម៉ាត";
const SHOP_NAME_EN = "SOPHEA MART";
const SHOP_PHONE = "+855 61 470 636";
const SHOP_ADDRESS = "ភ្នំពេញ, កម្ពុជា";

const EXPENSE_CAT_KM = {
  rent: "ថ្លៃជួលហាង",
  utilities: "ភ្លើង និងទឹក",
  salary: "ប្រាក់ខែបុគ្គលិក",
  restock: "ដឹកជញ្ជូន & បន្ថែមស្តុក",
  maintenance: "ជួសជុល & សម្ភារៈ",
  other: "ចំណាយផ្សេងៗ",
};

function fmtSigned(n) {
  const v = Number(n || 0);
  return v < 0 ? `-${fmt(Math.abs(v))}` : fmt(v);
}

function fmtSignedKhr(n, rate) {
  const v = Number(n || 0);
  return v < 0 ? `-${fmtKHR(Math.abs(v), rate)}` : fmtKHR(v, rate);
}

function resolvePeriodDisplay(periodKey) {
  if (periodKey === "today") return "ថ្ងៃនេះ (ភ្នំពេញ)";
  if (periodKey === "this_month") return "ខែនេះ (This Month)";
  if (periodKey === "last_30d") return "៣០ ថ្ងៃចុងក្រោយ (Last 30 Days)";
  if (/^\d{4}-\d{2}$/.test(String(periodKey || ""))) return `ខែ ${periodKey}`;
  return "គ្រប់រយៈពេល (All-Time)";
}

/**
 * Generates an executive A4 Accounting Statement PDF / Print document for Sophea Mart Financial Reports.
 * Uses `@page { size: A4 portrait; margin: 0; }` so zero browser URL/timestamp headers or dark-mode
 * artifacts appear, and works cleanly on desktop & mobile PWAs via `printHtmlIsolated`.
 */
export function printMartFinancialReport({
  report,
  expenses = [],
  period = "all",
  lang = "km",
} = {}) {
  const rate = getRuntimeExchangeRate();
  const todayKey = toCambodiaDateKey(new Date());
  const docCode = `SM-FIN-${todayKey.replace(/-/g, "")}`;
  const periodText = resolvePeriodDisplay(period);
  const generatedStr = formatMartKhmerDate(new Date().toISOString(), true);

  const summary = report?.summary || {};
  const grossBilled = Number(summary.gross_billed || 0);
  const collected = Number(summary.collected || 0);
  const pendingAmount = Number(summary.pending_amount || 0);
  const totalOrders = Number(summary.total_orders || 0);
  const cogs = Number(summary.cogs || 0);
  const expTotal = Number(summary.expenses || 0);
  const totalOutflow = Math.round((cogs + expTotal) * 100) / 100;
  const netProfit = Number(summary.net_profit || 0);
  const collectedPct = grossBilled > 0 ? Math.round((collected / grossBilled) * 100) : 0;
  const marginPct = collected > 0 ? Math.round((netProfit / collected) * 100) : 0;

  const cashRev = Number(summary.cash_revenue || 0);
  const bankRev = Number(summary.bank_revenue || 0);
  const totalPayRev = cashRev + bankRev || 1;
  const bankPct = collected > 0 ? Math.round((bankRev / totalPayRev) * 100) : 0;
  const cashPct = collected > 0 ? Math.round((cashRev / totalPayRev) * 100) : 0;

  const categories = Array.isArray(report?.category_breakdown) ? report.category_breakdown : [];
  const totalCatRev = categories.reduce((s, c) => s + Number(c.revenue || 0), 0) || 1;

  const monthlySeries = Array.isArray(report?.monthly_series) ? report.monthly_series : [];
  const monthlyTotals = monthlySeries.reduce(
    (acc, m) => ({
      orders: acc.orders + Number(m.orders || 0),
      billed: acc.billed + Number(m.billed || 0),
      collected: acc.collected + Number(m.collected || 0),
      cogs: acc.cogs + Number(m.cogs || 0),
      expenses: acc.expenses + Number(m.expenses || 0),
      net_profit: acc.net_profit + Number(m.net_profit || 0),
    }),
    { orders: 0, billed: 0, collected: 0, cogs: 0, expenses: 0, net_profit: 0 },
  );

  const aging = report?.aging_receivables || {};
  const totalUnpaid = Number(aging.total_unpaid || 0);
  const agingRows = [
    { label: "មិនទាន់ដល់ថ្ងៃកំណត់ (Current)", amount: Number(aging.current_total || 0), color: "#b45309" },
    { label: "ហួសកំណត់ ១–៣០ ថ្ងៃ", amount: Number(aging.overdue_1_30_total || 0), color: "#c2410c" },
    { label: "ហួសកំណត់ > ៣០ ថ្ងៃ", amount: Number(aging.overdue_over_30_total || 0), color: "#b91c1c" },
  ];

  const catRowsHtml = categories.length
    ? categories
        .slice(0, 10)
        .map((cat, idx) => {
          const pct = Math.round((Number(cat.revenue || 0) / totalCatRev) * 100);
          return `
            <tr${idx % 2 === 1 ? ' class="zebra"' : ""}>
              <td>${escapePrintHtml(getCategoryLabel(cat.category, lang || "km"))}</td>
              <td class="num">${Number(cat.qty || 0)}</td>
              <td class="num"><strong>${escapePrintHtml(fmt(cat.revenue))}</strong></td>
              <td class="num muted">${pct}%</td>
            </tr>
          `;
        })
        .join("")
    : `<tr><td colspan="4" class="center muted">គ្មានទិន្នន័យលក់ក្នុងរយៈពេលនេះទេ</td></tr>`;

  const monthlyRowsHtml = monthlySeries.length
    ? monthlySeries
        .map((m, idx) => {
          const p = Number(m.net_profit || 0);
          return `
            <tr${idx % 2 === 1 ? ' class="zebra"' : ""}>
              <td class="mono"><strong>${escapePrintHtml(m.period)}</strong></td>
              <td class="num">${Number(m.orders || 0)}</td>
              <td class="num">${escapePrintHtml(fmt(m.billed))}</td>
              <td class="num green">${escapePrintHtml(fmt(m.collected))}</td>
              <td class="num amber">${escapePrintHtml(fmt(m.cogs))}</td>
              <td class="num red">${escapePrintHtml(fmt(m.expenses))}</td>
              <td class="num ${p >= 0 ? "blue" : "red"}"><strong>${escapePrintHtml(fmtSigned(p))}</strong></td>
            </tr>
          `;
        })
        .join("") +
      `
        <tr class="total-row">
          <td>សរុបរួម (Total)</td>
          <td class="num">${monthlyTotals.orders}</td>
          <td class="num">${escapePrintHtml(fmt(monthlyTotals.billed))}</td>
          <td class="num green">${escapePrintHtml(fmt(monthlyTotals.collected))}</td>
          <td class="num amber">${escapePrintHtml(fmt(monthlyTotals.cogs))}</td>
          <td class="num red">${escapePrintHtml(fmt(monthlyTotals.expenses))}</td>
          <td class="num ${monthlyTotals.net_profit >= 0 ? "blue" : "red"}">${escapePrintHtml(fmtSigned(monthlyTotals.net_profit))}</td>
        </tr>
      `
    : `<tr><td colspan="7" class="center muted">មិនទាន់មានទិន្នន័យប្រចាំខែនៅឡើយទេ</td></tr>`;

  const expList = Array.isArray(expenses) ? expenses.slice(0, 20) : [];
  const expenseSectionHtml =
    expList.length > 0
      ? `
      <div class="section">
        <div class="sec-head">
          <span>បញ្ជីចំណាយប្រតិបត្តិការហាង (Operating Expenses)</span>
          <span class="sec-total red">សរុប៖ -${escapePrintHtml(fmt(expList.reduce((s, e) => s + Number(e.amount_usd || 0), 0)))}</span>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width:92px;">កាលបរិច្ឆេទ</th>
              <th>បរិយាយចំណាយ</th>
              <th style="width:130px;">ប្រភេទ</th>
              <th class="num" style="width:96px;">ទឹកប្រាក់</th>
            </tr>
          </thead>
          <tbody>
            ${expList
              .map(
                (ex, idx) => `
              <tr${idx % 2 === 1 ? ' class="zebra"' : ""}>
                <td class="mono">${escapePrintHtml(ex.expense_date || "—")}</td>
                <td>
                  <strong>${escapePrintHtml(ex.title || "")}</strong>
                  ${ex.notes ? `<span class="muted"> • ${escapePrintHtml(ex.notes)}</span>` : ""}
                </td>
                <td>${escapePrintHtml(EXPENSE_CAT_KM[ex.category] || ex.category || "ផ្សេងៗ")}</td>
                <td class="num red"><strong>-${escapePrintHtml(fmt(ex.amount_usd))}</strong></td>
              </tr>
            `,
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `
      : "";

  const html = `
    <div class="doc">
      <!-- Executive Accounting Header -->
      <div class="banner">
        <div>
          <div class="brand">${SHOP_NAME_KM} — ${SHOP_NAME_EN}</div>
          <div class="brand-sub">${SHOP_ADDRESS} • ទូរស័ព្ទ៖ ${SHOP_PHONE}</div>
          <div class="brand-sub">អត្រាប្តូរប្រាក់៖ $1 = ${rate.toLocaleString("en-US")} ៛</div>
        </div>
        <div class="doc-right">
          <div class="doc-title">របាយការណ៍ហិរញ្ញវត្ថុ</div>
          <div class="doc-subtitle">FINANCIAL STATEMENT &amp; PROFIT / LOSS</div>
          <div class="doc-meta">លេខឯកសារ៖ <strong>${escapePrintHtml(docCode)}</strong> • រយៈពេល៖ <strong>${escapePrintHtml(periodText)}</strong></div>
          <div class="doc-meta">បង្កើតនៅ៖ ${escapePrintHtml(generatedStr)}</div>
        </div>
      </div>

      <!-- 4 Executive KPI Cards -->
      <div class="kpi-grid">
        <div class="kpi kpi-slate">
          <div class="kpi-lbl">ការលក់សរុប (វិក្កយបត្រ)</div>
          <div class="kpi-val">${escapePrintHtml(fmt(grossBilled))}</div>
          <div class="kpi-khr">${escapePrintHtml(fmtKHR(grossBilled, rate))}</div>
          <div class="kpi-sub">${totalOrders} វិក្កយបត្រ • ${escapePrintHtml(fmt(pendingAmount))} កំពុងរង់ចាំ</div>
        </div>
        <div class="kpi kpi-green">
          <div class="kpi-lbl">ប្រមូលប្រាក់បានសរុប</div>
          <div class="kpi-val green">${escapePrintHtml(fmt(collected))}</div>
          <div class="kpi-khr">${escapePrintHtml(fmtKHR(collected, rate))}</div>
          <div class="kpi-sub green">${collectedPct}% នៃការលក់សរុប</div>
        </div>
        <div class="kpi kpi-amber">
          <div class="kpi-lbl">ថ្លៃដើមទំនិញ &amp; ចំណាយហាង</div>
          <div class="kpi-val amber">${escapePrintHtml(fmt(totalOutflow))}</div>
          <div class="kpi-khr">${escapePrintHtml(fmtKHR(totalOutflow, rate))}</div>
          <div class="kpi-sub">COGS ${escapePrintHtml(fmt(cogs))} • ចំណាយ ${escapePrintHtml(fmt(expTotal))}</div>
        </div>
        <div class="kpi kpi-blue">
          <div class="kpi-lbl">ប្រាក់ចំណេញសុទ្ធ (Net Profit)</div>
          <div class="kpi-val ${netProfit >= 0 ? "blue" : "red"}">${escapePrintHtml(fmtSigned(netProfit))}</div>
          <div class="kpi-khr">${escapePrintHtml(fmtSignedKhr(netProfit, rate))}</div>
          <div class="kpi-sub ${netProfit >= 0 ? "green" : "red"}">អត្រាចំណេញសុទ្ធ៖ ${marginPct}%</div>
        </div>
      </div>

      <!-- Two-Column Breakdown: Revenue by Category + Payment Methods & Aging Receivables -->
      <div class="two-col">
        <div class="panel">
          <div class="sec-head">
            <span>សមាសភាពចំណូលតាមប្រភេទទំនិញ</span>
            <span class="sec-total">${escapePrintHtml(fmt(collected))}</span>
          </div>
          <table>
            <thead>
              <tr>
                <th>ប្រភេទទំនិញ</th>
                <th class="num" style="width:52px;">ឯកតា</th>
                <th class="num" style="width:78px;">ចំណូល</th>
                <th class="num" style="width:46px;">%</th>
              </tr>
            </thead>
            <tbody>${catRowsHtml}</tbody>
          </table>
        </div>

        <div class="panel-stack">
          <div class="panel">
            <div class="sec-head">
              <span>ការប្រមូលប្រាក់តាមវិធីទូទាត់</span>
              <span class="sec-total green">${escapePrintHtml(fmt(collected))}</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>វិធីទូទាត់</th>
                  <th class="num" style="width:48px;">ដង</th>
                  <th class="num" style="width:78px;">ទឹកប្រាក់</th>
                  <th class="num" style="width:46px;">%</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>ABA KHQR / ធនាគារ</strong></td>
                  <td class="num">${Number(summary.bank_count || 0)}</td>
                  <td class="num blue"><strong>${escapePrintHtml(fmt(bankRev))}</strong></td>
                  <td class="num muted">${bankPct}%</td>
                </tr>
                <tr class="zebra">
                  <td><strong>សាច់ប្រាក់សុទ្ធ (Cash)</strong></td>
                  <td class="num">${Number(summary.cash_count || 0)}</td>
                  <td class="num green"><strong>${escapePrintHtml(fmt(cashRev))}</strong></td>
                  <td class="num muted">${cashPct}%</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="panel">
            <div class="sec-head">
              <span>អាយុកាលបំណុលអតិថិជន (Credits)</span>
              <span class="sec-total red">${escapePrintHtml(fmt(totalUnpaid))}</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>ចំណាត់ថ្នាក់អាយុបំណុល</th>
                  <th class="num" style="width:82px;">នៅជំពាក់</th>
                  <th class="num" style="width:46px;">%</th>
                </tr>
              </thead>
              <tbody>
                ${agingRows
                  .map((r, idx) => {
                    const p = totalUnpaid > 0 ? Math.round((r.amount / totalUnpaid) * 100) : 0;
                    return `
                      <tr${idx % 2 === 1 ? ' class="zebra"' : ""}>
                        <td>${escapePrintHtml(r.label)}</td>
                        <td class="num" style="color:${r.color};font-weight:700;">${escapePrintHtml(fmt(r.amount))}</td>
                        <td class="num muted">${p}%</td>
                      </tr>
                    `;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Monthly Profit & Income Ledger -->
      <div class="section">
        <div class="sec-head">
          <span>តារាងប្រាក់ចំណេញ និងចំណូលប្រចាំខែ (Monthly Profit &amp; Loss)</span>
          <span class="sec-total">${monthlySeries.length} ខែ</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>រយៈពេល</th>
              <th class="num">វិក្កយបត្រ</th>
              <th class="num">លក់សរុប</th>
              <th class="num">ប្រមូលបាន</th>
              <th class="num">ថ្លៃដើម (COGS)</th>
              <th class="num">ចំណាយហាង</th>
              <th class="num">ចំណេញសុទ្ធ</th>
            </tr>
          </thead>
          <tbody>${monthlyRowsHtml}</tbody>
        </table>
      </div>

      ${expenseSectionHtml}

      <!-- Formal Accounting Signatures -->
      <div class="sigs">
        <div>
          <div class="sig-role">រៀបចំដោយ / គណនេយ្យ</div>
          <div class="sig-line">ហត្ថលេខា ឈ្មោះ និងកាលបរិច្ឆេទ</div>
        </div>
        <div>
          <div class="sig-role">ត្រួតពិនិត្យ និងអនុម័ត / ម្ចាស់ហាង</div>
          <div class="sig-line">ហត្ថលេខា ឈ្មោះ និងកាលបរិច្ឆេទ</div>
        </div>
      </div>

      <div class="footer">
        ឯកសារគណនេយ្យផ្លូវការ • ${SHOP_NAME_KM} (${SHOP_NAME_EN}) • ${SHOP_PHONE}
      </div>
    </div>
  `;

  const bodyCss = `
    .doc { width: 100%; max-width: 210mm; margin: 0 auto; padding: 11mm 13mm; color: #0f172a; font-size: 11px; line-height: 1.45; }
    .banner { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; border-bottom: 3px solid #1d4ed8; padding-bottom: 9px; margin-bottom: 12px; }
    .brand { font-size: 17.5px; font-weight: 800; color: #0f172a; }
    .brand-sub { font-size: 10.5px; color: #475569; margin-top: 2px; }
    .doc-right { text-align: right; }
    .doc-title { font-size: 15.5px; font-weight: 800; color: #1d4ed8; }
    .doc-subtitle { font-size: 9.5px; font-weight: 700; letter-spacing: 0.08em; color: #64748b; }
    .doc-meta { font-size: 10px; color: #334155; margin-top: 2px; }

    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 13px; break-inside: avoid; }
    .kpi { border: 1px solid #cbd5e1; border-top-width: 3px; border-radius: 7px; padding: 8px 10px; background: #ffffff; }
    .kpi-slate { border-top-color: #0f172a; }
    .kpi-green { border-top-color: #059669; }
    .kpi-amber { border-top-color: #d97706; }
    .kpi-blue { border-top-color: #2563eb; }
    .kpi-lbl { font-size: 9.5px; font-weight: 700; color: #475569; }
    .kpi-val { font-size: 16.5px; font-weight: 800; color: #0f172a; margin-top: 3px; font-variant-numeric: tabular-nums; }
    .kpi-khr { font-size: 10px; font-weight: 700; color: #64748b; font-variant-numeric: tabular-nums; }
    .kpi-sub { font-size: 9.5px; font-weight: 600; color: #475569; margin-top: 4px; border-top: 1px dashed #e2e8f0; padding-top: 3px; }

    .two-col { display: grid; grid-template-columns: 1.15fr 1fr; gap: 11px; margin-bottom: 13px; break-inside: avoid; }
    .panel-stack { display: flex; flex-direction: column; gap: 11px; }
    .panel, .section { break-inside: avoid; }
    .section { margin-bottom: 13px; }
    .sec-head { display: flex; justify-content: space-between; align-items: baseline; background: #f1f5f9; border: 1px solid #cbd5e1; border-bottom: 0; border-radius: 6px 6px 0 0; padding: 5.5px 9px; font-size: 11px; font-weight: 800; color: #0f172a; }
    .sec-total { font-size: 11px; font-weight: 800; font-variant-numeric: tabular-nums; }

    table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
    th { background: #0f172a; color: #ffffff; font-weight: 700; padding: 5.5px 7px; border: 1px solid #0f172a; text-align: left; }
    td { padding: 5.5px 7px; border: 1px solid #cbd5e1; color: #0f172a; vertical-align: middle; }
    tr.zebra td { background: #f8fafc; }
    tr.total-row td { background: #eff6ff; font-weight: 800; border-top: 2px solid #0f172a; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .center { text-align: center; }
    .mono { font-family: ui-monospace, monospace; font-size: 10px; white-space: nowrap; }
    .muted { color: #64748b; }
    .green { color: #047857; }
    .amber { color: #b45309; }
    .red { color: #b91c1c; }
    .blue { color: #1d4ed8; }

    .sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 50px; margin-top: 20px; text-align: center; break-inside: avoid; }
    .sig-role { font-size: 11px; font-weight: 700; color: #0f172a; }
    .sig-line { margin-top: 36px; border-top: 1px solid #64748b; padding-top: 5px; font-size: 10px; color: #475569; }
    .footer { margin-top: 14px; text-align: center; font-size: 10px; font-weight: 600; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 7px; }
  `;

  printHtmlIsolated({
    docTitle: `របាយការណ៍ហិរញ្ញវត្ថុ - ${SHOP_NAME_KM} (${periodText})`,
    pageCss: "@page { size: A4 portrait; margin: 0; }",
    bodyCss,
    html,
  });
}

/**
 * Generates a crisp 2x Retina Khmer Financial Summary PNG for instant sharing on Telegram/Messenger.
 */
export async function shareOrDownloadMartFinancialReportImage({
  report,
  period = "all",
  lang = "km",
} = {}) {
  if (typeof document === "undefined") return { shared: false, downloaded: false };
  if (document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 450)),
      ]);
    } catch {
      // Proceed cleanly
    }
  }

  const rate = getRuntimeExchangeRate();
  const todayKey = toCambodiaDateKey(new Date());
  const periodText = resolvePeriodDisplay(period);
  const summary = report?.summary || {};
  const grossBilled = Number(summary.gross_billed || 0);
  const collected = Number(summary.collected || 0);
  const cogs = Number(summary.cogs || 0);
  const expTotal = Number(summary.expenses || 0);
  const totalOutflow = Math.round((cogs + expTotal) * 100) / 100;
  const netProfit = Number(summary.net_profit || 0);
  const collectedPct = grossBilled > 0 ? Math.round((collected / grossBilled) * 100) : 0;
  const marginPct = collected > 0 ? Math.round((netProfit / collected) * 100) : 0;
  const bankRev = Number(summary.bank_revenue || 0);
  const cashRev = Number(summary.cash_revenue || 0);
  const categories = (Array.isArray(report?.category_breakdown) ? report.category_breakdown : []).slice(0, 6);
  const totalCatRev = categories.reduce((s, c) => s + Number(c.revenue || 0), 0) || 1;
  const monthly = (Array.isArray(report?.monthly_series) ? report.monthly_series : []).slice(0, 6);

  const W = 800;
  const PAD = 34;
  const catBlockH = 54 + Math.max(1, categories.length) * 34;
  const monthBlockH = 62 + Math.max(1, monthly.length) * 34;
  const H = 124 + 26 + 210 + 22 + catBlockH + 22 + 124 + 22 + monthBlockH + 64;

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Header
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, 118);
  ctx.fillStyle = "#2563eb";
  ctx.fillRect(0, 118, W, 6);

  ctx.fillStyle = "#ffffff";
  ctx.font = '800 23px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`${SHOP_NAME_KM} — ${SHOP_NAME_EN}`, PAD, 46);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = '600 13.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`${SHOP_ADDRESS} • ${SHOP_PHONE}`, PAD, 74);
  ctx.fillText(`អត្រាប្តូរប្រាក់៖ $1 = ${rate.toLocaleString("en-US")} ៛`, PAD, 98);

  ctx.textAlign = "right";
  ctx.fillStyle = "#60a5fa";
  ctx.font = '800 19px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("របាយការណ៍ហិរញ្ញវត្ថុ", W - PAD, 46);
  ctx.fillStyle = "#e2e8f0";
  ctx.font = '700 13.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(periodText, W - PAD, 74);
  ctx.fillStyle = "#94a3b8";
  ctx.font = '500 12.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(formatMartKhmerDate(new Date().toISOString(), true), W - PAD, 98);
  ctx.textAlign = "left";

  // 2x2 KPI Cards
  let y = 148;
  const cardGap = 14;
  const cardW = (W - PAD * 2 - cardGap) / 2;
  const cardH = 98;
  const kpis = [
    {
      label: "ការលក់សរុប (វិក្កយបត្រ)",
      val: fmt(grossBilled),
      khr: fmtKHR(grossBilled, rate),
      sub: `${Number(summary.total_orders || 0)} វិក្កយបត្រ`,
      accent: "#0f172a",
      valColor: "#0f172a",
    },
    {
      label: "ប្រមូលប្រាក់បានសរុប",
      val: fmt(collected),
      khr: fmtKHR(collected, rate),
      sub: `${collectedPct}% ប្រមូលបាន`,
      accent: "#059669",
      valColor: "#047857",
    },
    {
      label: "ថ្លៃដើមទំនិញ & ចំណាយហាង",
      val: fmt(totalOutflow),
      khr: fmtKHR(totalOutflow, rate),
      sub: `COGS ${fmt(cogs)} • ចំណាយ ${fmt(expTotal)}`,
      accent: "#d97706",
      valColor: "#b45309",
    },
    {
      label: "ប្រាក់ចំណេញសុទ្ធ (Net Profit)",
      val: fmtSigned(netProfit),
      khr: fmtSignedKhr(netProfit, rate),
      sub: `អត្រាចំណេញ៖ ${marginPct}%`,
      accent: "#2563eb",
      valColor: netProfit >= 0 ? "#1d4ed8" : "#dc2626",
    },
  ];

  kpis.forEach((k, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = PAD + col * (cardW + cardGap);
    const ky = y + row * (cardH + cardGap);

    ctx.fillStyle = "#f8fafc";
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(x, ky, cardW, cardH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = k.accent;
    ctx.beginPath();
    ctx.roundRect(x, ky, cardW, 5, [12, 12, 0, 0]);
    ctx.fill();

    ctx.fillStyle = "#475569";
    ctx.font = '700 12.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(k.label, x + 16, ky + 26);

    ctx.fillStyle = k.valColor;
    ctx.font = "900 24px system-ui, sans-serif";
    ctx.fillText(k.val, x + 16, ky + 58);

    ctx.fillStyle = "#64748b";
    ctx.font = '600 12px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(`${k.khr}  •  ${k.sub}`, x + 16, ky + 82, cardW - 32);
  });

  // Categories Panel
  y += cardH * 2 + cardGap + 22;
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 36, [10, 10, 0, 0]);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = '700 13.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("សមាសភាពចំណូលតាមប្រភេទទំនិញ", PAD + 14, y + 23);
  ctx.textAlign = "right";
  ctx.fillText(fmt(collected), W - PAD - 14, y + 23);
  ctx.textAlign = "left";
  y += 36;

  if (categories.length === 0) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = '500 13px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("គ្មានទិន្នន័យលក់", PAD + 14, y + 24);
    y += 34;
  } else {
    categories.forEach((cat, idx) => {
      const pct = Math.round((Number(cat.revenue || 0) / totalCatRev) * 100);
      if (idx % 2 === 1) {
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(PAD, y, W - PAD * 2, 34);
      }
      ctx.strokeStyle = "#e2e8f0";
      ctx.beginPath();
      ctx.moveTo(PAD, y + 34);
      ctx.lineTo(W - PAD, y + 34);
      ctx.stroke();

      ctx.fillStyle = "#0f172a";
      ctx.font = '600 13px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(getCategoryLabel(cat.category, lang || "km"), PAD + 14, y + 22, 360);
      ctx.textAlign = "right";
      ctx.fillStyle = "#475569";
      ctx.fillText(`${cat.qty} ឯកតា • ${pct}%`, W - PAD - 120, y + 22);
      ctx.fillStyle = "#0f172a";
      ctx.font = "800 13.5px system-ui, sans-serif";
      ctx.fillText(fmt(cat.revenue), W - PAD - 14, y + 22);
      ctx.textAlign = "left";
      y += 34;
    });
  }

  // Payment Methods Card
  y += 22;
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#cbd5e1";
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 114, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = '800 14px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("ការប្រមូលប្រាក់តាមវិធីទូទាត់", PAD + 16, y + 28);

  const payTotal = cashRev + bankRev || 1;
  const payRows = [
    { label: `ABA KHQR / ធនាគារ (${Number(summary.bank_count || 0)} ប្រតិបត្តិការ)`, val: bankRev, pct: collected > 0 ? Math.round((bankRev / payTotal) * 100) : 0, color: "#1d4ed8" },
    { label: `សាច់ប្រាក់សុទ្ធ (${Number(summary.cash_count || 0)} ប្រតិបត្តិការ)`, val: cashRev, pct: collected > 0 ? Math.round((cashRev / payTotal) * 100) : 0, color: "#047857" },
  ];
  payRows.forEach((pr, idx) => {
    const py = y + 60 + idx * 34;
    ctx.fillStyle = "#334155";
    ctx.font = '600 13px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(pr.label, PAD + 16, py);
    ctx.textAlign = "right";
    ctx.fillStyle = pr.color;
    ctx.font = "800 14.5px system-ui, sans-serif";
    ctx.fillText(`${fmt(pr.val)} (${pr.pct}%)`, W - PAD - 16, py);
    ctx.textAlign = "left";
  });

  // Monthly P&L Summary
  y += 136;
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 36, [10, 10, 0, 0]);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = '700 13px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("ប្រាក់ចំណេញប្រចាំខែ", PAD + 14, y + 23);
  ctx.textAlign = "right";
  ctx.fillText("ប្រមូលបាន", W - PAD - 220, y + 23);
  ctx.fillText("ថ្លៃដើម+ចំណាយ", W - PAD - 110, y + 23);
  ctx.fillText("ចំណេញសុទ្ធ", W - PAD - 14, y + 23);
  ctx.textAlign = "left";
  y += 36;

  if (monthly.length === 0) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = '500 13px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("មិនទាន់មានទិន្នន័យប្រចាំខែ", PAD + 14, y + 24);
  } else {
    monthly.forEach((m, idx) => {
      if (idx % 2 === 1) {
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(PAD, y, W - PAD * 2, 34);
      }
      ctx.strokeStyle = "#e2e8f0";
      ctx.beginPath();
      ctx.moveTo(PAD, y + 34);
      ctx.lineTo(W - PAD, y + 34);
      ctx.stroke();

      ctx.fillStyle = "#0f172a";
      ctx.font = "700 13px ui-monospace, monospace";
      ctx.fillText(`${m.period} (${m.orders})`, PAD + 14, y + 22);
      ctx.textAlign = "right";
      ctx.fillStyle = "#047857";
      ctx.font = "700 13px system-ui, sans-serif";
      ctx.fillText(fmt(m.collected), W - PAD - 220, y + 22);
      ctx.fillStyle = "#b45309";
      ctx.fillText(fmt(Number(m.cogs || 0) + Number(m.expenses || 0)), W - PAD - 110, y + 22);
      ctx.fillStyle = Number(m.net_profit || 0) >= 0 ? "#1d4ed8" : "#dc2626";
      ctx.font = "800 13.5px system-ui, sans-serif";
      ctx.fillText(fmtSigned(m.net_profit), W - PAD - 14, y + 22);
      ctx.textAlign = "left";
      y += 34;
    });
  }

  // Footer
  ctx.textAlign = "center";
  ctx.fillStyle = "#64748b";
  ctx.font = '600 12.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`ឯកសារគណនេយ្យ • ${SHOP_NAME_KM} (${SHOP_NAME_EN}) • ${SHOP_PHONE}`, W / 2, H - 22);
  ctx.textAlign = "left";

  const blob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
  if (!blob) throw new Error("Unable to render financial report PNG");

  const fileName = `sophea-mart-financial-report-${todayKey}.png`;
  try {
    if (
      typeof File !== "undefined" &&
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function"
    ) {
      const file = new File([blob], fileName, { type: "image/png" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `${SHOP_NAME_KM} — របាយការណ៍ហិរញ្ញវត្ថុ (${periodText})`,
          files: [file],
        });
        return { shared: true, downloaded: false, fileName };
      }
    }
  } catch (err) {
    if (err?.name === "AbortError") {
      return { shared: false, downloaded: false, cancelled: true, fileName };
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { shared: false, downloaded: true, fileName };
}
