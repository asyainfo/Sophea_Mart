// Printable A5/A4 Khmer Construction Depot Documents, Driver Pick-List PNG & Khmer Telegram Formatters
// Reuses printHtmlIsolated so printing works cleanly on Desktop AND Smartphones!
import { fmt, fmtKHR, getRuntimeExchangeRate } from "./currency";
import {
  escapePrintHtml,
  loadPrinterPrefs,
  printHtmlIsolated,
  printReceiptBluetooth,
} from "./thermalPrinter";
import { formatCambodiaDateTime } from "./product";
import {
  computeAccruedCreditInterest,
  extractDepotCreditMeta,
  formatDepotDisplayName,
  formatDepotUnitLabel,
  round2,
} from "./depot";
import {
  getEffectiveDepotKhqrConfig,
  loadLocalDepotSettings,
} from "./depotSettings";
import { buildDynamicKhqr } from "./khqr";

const KM_MONTHS = [
  "មករា",
  "កុម្ភៈ",
  "មីនា",
  "មេសា",
  "ឧសភា",
  "មិថុនា",
  "កក្កដា",
  "សីហា",
  "កញ្ញា",
  "តុលា",
  "វិច្ឆិកា",
  "ធ្នូ",
];

function formatKhmerDateTime(dateInput, includeTime = true) {
  try {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (Number.isNaN(d.getTime())) return "";
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Phnom_Penh",
      day: "2-digit",
      month: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(d);
    const get = (t) => parts.find((p) => p.type === t)?.value || "";
    const day = Number(get("day") || 1);
    const monthName = KM_MONTHS[Math.max(0, Math.min(11, Number(get("month") || 1) - 1))];
    const year = get("year");
    if (!includeTime) return `ថ្ងៃទី ${day} ខែ${monthName} ឆ្នាំ ${year}`;
    return `${day} ${monthName} ${year} • ${get("hour")}:${get("minute")}`;
  } catch {
    return String(dateInput || "").slice(0, 10);
  }
}

function khName(raw) {
  return formatDepotDisplayName(raw, true);
}

function khUnit(raw) {
  return formatDepotUnitLabel(raw, true);
}

function formatKhmerInterestRule(meta = {}) {
  if (meta.interestMode === "fixed_monthly" && Number(meta.interestFixedUsd || 0) > 0) {
    return `${fmt(meta.interestFixedUsd)}/ខែ`;
  }
  if (meta.interestMode === "custom_usd" && Number(meta.interestFixedUsd || 0) > 0) {
    return `ការប្រាក់ថេរ ${fmt(meta.interestFixedUsd)}`;
  }
  if (Number(meta.interestRateMonthly || 0) > 0) {
    return `${meta.interestRateMonthly}%/ខែ`;
  }
  return "";
}

function resolveOrderInterestInfo(order, opts = {}) {
  const balanceUsd = round2(
    Math.max(0, Number(order?.total_usd || 0) - Number(order?.paid_usd || 0)),
  );
  if (Number(opts.accruedInterestUsd || 0) > 0.009) {
    return {
      accruedInterestUsd: round2(Number(opts.accruedInterestUsd)),
      interestRuleLabel: String(opts.interestRuleLabel || ""),
      dueDate: String(opts.dueDate || ""),
    };
  }
  const meta = extractDepotCreditMeta(order);
  const createdMs = Date.parse(order?.created_at || "") || Date.now();
  const daysElapsed = Math.max(0, Math.floor((Date.now() - createdMs) / 86400000));
  const accrued =
    balanceUsd > 0.009
      ? computeAccruedCreditInterest({
          principalUsd: balanceUsd,
          daysElapsed,
          monthlyRatePct: meta.interestRateMonthly,
          interestMode: meta.interestMode,
          interestFixedUsd: meta.interestFixedUsd,
        })
      : 0;
  return {
    accruedInterestUsd: accrued,
    interestRuleLabel: formatKhmerInterestRule(meta),
    dueDate: meta.dueDate || String(opts.dueDate || ""),
  };
}

const escTg = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const BASE_DOC_CSS = `
  .doc { width: 100%; max-width: 196mm; margin: 0 auto; padding: 6mm; color: #0f172a; font-size: 11.5px; line-height: 1.45; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; gap: 12px; }
  .brand { font-size: 17px; font-weight: 800; letter-spacing: 0.02em; }
  .sub { font-size: 10.5px; color: #334155; }
  .doc-title { font-size: 14.5px; font-weight: 800; text-align: right; color: #0f172a; }
  .doc-code { font-family: ui-monospace, monospace; font-size: 11.5px; font-weight: 700; text-align: right; }
  .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 10px; padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 11px; }
  th, td { border: 1px solid #94a3b8; padding: 5.5px 6px; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; font-weight: 700; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .center { text-align: center; }
  .check-box { display: inline-block; width: 13px; height: 13px; border: 1.5px solid #0f172a; border-radius: 2px; vertical-align: middle; }
  .totals { margin-top: 10px; margin-left: auto; width: 250px; max-width: 100%; font-size: 11.5px; }
  .t-row { display: flex; justify-content: space-between; padding: 3px 0; }
  .t-row.bold { font-weight: 800; font-size: 13px; border-top: 1.5px solid #0f172a; padding-top: 5px; margin-top: 3px; }
  .t-row.due { font-weight: 800; color: #b91c1c; border-top: 1px dashed #94a3b8; padding-top: 4px; margin-top: 3px; }
  .note-box { margin-top: 10px; padding: 6px 8px; border: 1px dashed #94a3b8; border-radius: 4px; font-size: 10.5px; color: #334155; }
  .sigs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-top: 24px; text-align: center; font-size: 10.5px; }
  .sig-line { border-top: 1px solid #475569; margin-top: 34px; padding-top: 4px; font-weight: 600; }
  .foot-note { margin-top: 14px; text-align: center; font-size: 10px; color: #475569; }
`;

function getHeaderInfo(overrideSettings) {
  const s = overrideSettings || loadLocalDepotSettings();
  return {
    nameKm: s.depot_name_km || "ដេប៉ូលក់គ្រឿងសំណង់ សុខលាង",
    nameEn: s.depot_name_en || "SOKLEANG DEPOT",
    phone: s.phone || "012 239 140",
    address: s.address || "ខេត្តព្រៃវែង, កម្ពុជា",
    tagline:
      s.tagline ||
      "ស៊ីម៉ង់ត៍ • ដែកសំណង់ • ខ្សាច់ • ថ្ម • ឥដ្ឋ • ស័ង្កសី • ថ្នាំលាប • គ្រឿងសំណង់គ្រប់ប្រភេទ",
    footer: s.receipt_footer || "សូមពិនិត្យទំនិញឱ្យបានត្រឹមត្រូវមុនទទួល — សូមអរគុណ!",
    bankAccountText: String(s.bank_account_text || "").trim(),
  };
}

/**
 * Prints a formal A4/A5 Pure-Khmer Cambodian Construction Materials Depot Invoice or Quotation.
 * Displays authentic Khmer branding, payment status, credit accrued interest (if applicable), and signatures.
 */
export function printDepotOrderDocument(
  order,
  { paper = "A4", depotSettings = null, accruedInterestUsd = 0, interestRuleLabel = "", dueDate = "" } = {},
) {
  if (!order) return;
  const info = getHeaderInfo(depotSettings);
  const isQuote = order.doc_type === "quotation";
  const items = Array.isArray(order.items) ? order.items : [];
  const totalUsd = round2(Number(order.total_usd || 0));
  const paidUsd = round2(Number(order.paid_usd || 0));
  const balanceUsd = round2(Math.max(0, totalUsd - paidUsd));
  const isCreditDoc = !isQuote && balanceUsd > 0.009;
  const rate = getRuntimeExchangeRate();
  const interestInfo = resolveOrderInterestInfo(order, {
    accruedInterestUsd,
    interestRuleLabel,
    dueDate,
  });
  const grandDueUsd = round2(balanceUsd + interestInfo.accruedInterestUsd);
  const payMethodKm =
    order.payment_method === "bank"
      ? "ផ្ទេរប្រាក់ ABA / KHQR"
      : order.payment_method === "credit"
        ? "ទិញជំពាក់"
        : "សាច់ប្រាក់";
  const statusBadgeHtml = isQuote
    ? `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#f1f5f9;color:#334155;font-size:10px;font-weight:700;">សម្រង់តម្លៃ</span>`
    : balanceUsd <= 0.009
      ? `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;font-size:10px;font-weight:800;">បានទូទាត់ពេញ</span>`
      : paidUsd > 0.009
        ? `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#fffbeb;color:#b45309;border:1px solid #fde68a;font-size:10px;font-weight:800;">បង់ខ្លះ • នៅជំពាក់</span>`
        : `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;font-size:10px;font-weight:800;">ជំពាក់ទាំងស្រុង</span>`;

  const rowsHtml = items
    .map((it, i) => {
      const qty = Number(it.qty_ordered || 0);
      return `
        <tr>
          <td class="center">${i + 1}</td>
          <td>
            <strong>${escapePrintHtml(khName(it.name || ""))}</strong>
            ${it.spec ? `<div class="sub">${escapePrintHtml(it.spec)}</div>` : ""}
          </td>
          <td class="center">${escapePrintHtml(khUnit(it.sale_unit || it.base_unit || ""))}</td>
          <td class="num"><strong>${qty}</strong></td>
          <td class="num">${escapePrintHtml(fmt(it.unit_price_usd))}</td>
          <td class="num"><strong>${escapePrintHtml(fmt(it.line_total_usd))}</strong></td>
        </tr>
      `;
    })
    .join("");

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">${escapePrintHtml(info.nameKm)}</div>
          <div class="sub">អាសយដ្ឋាន៖ ${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ <strong>${escapePrintHtml(info.phone)}</strong></div>
          <div class="sub">${escapePrintHtml(info.tagline)}</div>
        </div>
        <div>
          <div class="doc-title">${
            isQuote
              ? "សម្រង់តម្លៃសម្ភារៈសំណង់"
              : isCreditDoc
                ? "វិក្កយបត្រលក់ទំនិញ (ជំពាក់)"
                : "វិក្កយបត្រលក់ទំនិញ"
          }</div>
          <div class="doc-code">លេខ៖ #${escapePrintHtml(order.id)}</div>
          <div class="sub" style="text-align:right;margin-top:2px;">${escapePrintHtml(formatKhmerDateTime(order.created_at || new Date().toISOString()))}</div>
          <div style="text-align:right;margin-top:4px;">${statusBadgeHtml}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div><strong>អតិថិជន / មេជាង៖</strong> ${escapePrintHtml(order.customer_name || "អតិថិជនទូទៅ")}</div>
          ${order.customer_phone ? `<div><strong>លេខទូរស័ព្ទ៖</strong> ${escapePrintHtml(order.customer_phone)}</div>` : ""}
          <div><strong>ទីតាំងដឹកជញ្ជូន / ការដ្ឋាន៖</strong> ${escapePrintHtml(order.site_location || "មកយកនៅដេប៉ូផ្ទាល់")}</div>
        </div>
        <div>
          <div><strong>ប្រភេទតម្លៃ៖</strong> ${order.price_tier === "contractor" ? "តម្លៃមេជាង" : "តម្លៃលក់រាយ"}</div>
          <div><strong>វិធីទូទាត់៖</strong> ${escapePrintHtml(payMethodKm)}</div>
          ${interestInfo.dueDate ? `<div><strong>ថ្ងៃសន្យាទូទាត់៖</strong> ${escapePrintHtml(interestInfo.dueDate)}</div>` : ""}
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="center" style="width:28px;">ល.រ</th>
            <th>បរិយាយមុខទំនិញ</th>
            <th class="center">ឯកតា</th>
            <th class="num">ចំនួន</th>
            <th class="num">តម្លៃរាយ</th>
            <th class="num">សរុប ($)</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div class="totals">
        <div class="t-row"><span>សរុបទំនិញ៖</span><span>${escapePrintHtml(fmt(order.subtotal_usd))}</span></div>
        ${Number(order.discount_usd || 0) > 0 ? `<div class="t-row"><span>បញ្ចុះតម្លៃ៖</span><span>-${escapePrintHtml(fmt(order.discount_usd))}</span></div>` : ""}
        ${Number(order.delivery_fee_usd || 0) > 0 ? `<div class="t-row"><span>ថ្លៃដឹកជញ្ជូន៖</span><span>${escapePrintHtml(fmt(order.delivery_fee_usd))}</span></div>` : ""}
        <div class="t-row bold"><span>សរុបរួមជាដុល្លារ៖</span><span>${escapePrintHtml(fmt(totalUsd))}</span></div>
        <div class="t-row"><span>សរុបជារៀល (1$=${rate.toLocaleString()}៛)៖</span><strong>${escapePrintHtml(fmtKHR(totalUsd, rate))}</strong></div>
        ${
          !isQuote
            ? `
          <div class="t-row" style="color:#047857;"><span>បានទូទាត់ / កក់ប្រាក់៖</span><strong>${escapePrintHtml(fmt(paidUsd))}</strong></div>
          <div class="t-row due"><span>${interestInfo.accruedInterestUsd > 0.009 ? "ប្រាក់ដើមនៅជំពាក់៖" : "សមតុល្យនៅជំពាក់៖"}</span><span>${escapePrintHtml(fmt(balanceUsd))}</span></div>
          ${
            interestInfo.accruedInterestUsd > 0.009
              ? `
            <div class="t-row" style="color:#b45309;font-weight:700;"><span>ការប្រាក់កើតឡើង${interestInfo.interestRuleLabel ? ` (${escapePrintHtml(interestInfo.interestRuleLabel)})` : ""}៖</span><span>+${escapePrintHtml(fmt(interestInfo.accruedInterestUsd))}</span></div>
            <div class="t-row due"><span>សរុបត្រូវសងរួមការប្រាក់៖</span><span>${escapePrintHtml(fmt(grandDueUsd))} (${escapePrintHtml(fmtKHR(grandDueUsd, rate))})</span></div>
          `
              : balanceUsd > 0.009
                ? `<div class="t-row"><span>នៅជំពាក់ជារៀល៖</span><strong>${escapePrintHtml(fmtKHR(balanceUsd, rate))}</strong></div>`
                : ""
          }
        `
            : ""
        }
      </div>

      ${
        info.bankAccountText && (isQuote || balanceUsd > 0.009)
          ? `<div class="note-box" style="border-style:solid;border-color:#cbd5e1;background:#f8fafc;color:#0f172a;"><strong>គណនីធនាគារសម្រាប់ផ្ទេរប្រាក់៖</strong> ${escapePrintHtml(info.bankAccountText)}</div>`
          : ""
      }
      ${order.notes ? `<div class="note-box"><strong>កំណត់ចំណាំ៖</strong> ${escapePrintHtml(order.notes)}</div>` : ""}
      ${isQuote ? `<div class="note-box">តម្លៃសម្ភារៈសំណង់ (ដែក និងស៊ីម៉ង់ត៍) អាចប្រែប្រួលតាមទីផ្សារ។ សម្រង់តម្លៃនេះមានសុពលភាព ៣ ថ្ងៃ។</div>` : ""}

      <div class="sigs">
        <div><div class="sig-line">អ្នកលក់ / ម្ចាស់ដេប៉ូ</div></div>
        <div><div class="sig-line">អ្នកដឹកជញ្ជូន</div></div>
        <div><div class="sig-line">អ្នកទទួលទំនិញ / អតិថិជន</div></div>
      </div>
      <div class="foot-note">${escapePrintHtml(info.footer)}</div>
    </div>
  `;

  printHtmlIsolated({
    docTitle: `${isQuote ? "សម្រង់តម្លៃ" : "វិក្កយបត្រ"} #${order.id} (${paper})`,
    pageCss:
      paper === "A5"
        ? "@page { size: A5 portrait; margin: 6mm; }"
        : "@page { size: A4 portrait; margin: 8mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
  });
}

/**
 * Prints a compact 80mm/58mm Thermal POS Counter Receipt for Sokleang Depot walk-in sales.
 */
export function printDepotPosReceipt(
  order,
  {
    depotSettings = null,
    paperWidthMm = 80,
    changeUsd = 0,
    changeKhr = 0,
  } = {},
) {
  if (!order) return;
  const info = getHeaderInfo(depotSettings);
  const items = Array.isArray(order.items) ? order.items : [];
  const totalUsd = round2(Number(order.total_usd || 0));
  const paidUsd = round2(Number(order.paid_usd || 0));
  const balanceUsd = round2(Math.max(0, totalUsd - paidUsd));
  const rate = getRuntimeExchangeRate();

  const rowsHtml = items
    .map(
      (it) => `
      <div class="it">
        <div class="it-name">${escapePrintHtml(khName(it.name || ""))}</div>
        <div class="it-line">
          <span>${it.qty_ordered} ${escapePrintHtml(khUnit(it.sale_unit || it.base_unit || ""))} × ${escapePrintHtml(fmt(it.unit_price_usd))}</span>
          <strong>${escapePrintHtml(fmt(it.line_total_usd))}</strong>
        </div>
      </div>
    `,
    )
    .join("");

  const receiptCss = `
    .pos-rc { width: ${paperWidthMm === 58 ? "52mm" : "72mm"}; margin: 0 auto; color: #000; font-size: 11px; line-height: 1.4; }
    .c { text-align: center; }
    .brand { font-size: 14px; font-weight: 800; }
    .sub { font-size: 10px; color: #222; }
    .hr { border-top: 1px dashed #000; margin: 6px 0; }
    .it { margin-bottom: 5px; }
    .it-name { font-weight: 700; }
    .it-line { display: flex; justify-content: space-between; font-size: 10.5px; }
    .row { display: flex; justify-content: space-between; margin: 2px 0; }
    .row.big { font-size: 13px; font-weight: 800; margin-top: 4px; }
    .foot { margin-top: 8px; text-align: center; font-size: 10px; }
  `;

  const html = `
    <div class="pos-rc">
      <div class="c">
        <div class="brand">${escapePrintHtml(info.nameKm)}</div>
        <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
      </div>
      <div class="hr"></div>
      <div class="row"><span>លេខ៖ <strong>#${escapePrintHtml(order.id)}</strong></span><span>${escapePrintHtml(formatKhmerDateTime(order.created_at || new Date().toISOString()))}</span></div>
      <div class="row"><span>អតិថិជន៖ ${escapePrintHtml(order.customer_name || "អតិថិជនទូទៅ")}</span></div>
      <div class="hr"></div>
      ${rowsHtml}
      <div class="hr"></div>
      ${Number(order.discount_usd || 0) > 0 ? `<div class="row"><span>បញ្ចុះតម្លៃ</span><span>-${escapePrintHtml(fmt(order.discount_usd))}</span></div>` : ""}
      ${Number(order.delivery_fee_usd || 0) > 0 ? `<div class="row"><span>ថ្លៃដឹកជញ្ជូន</span><span>${escapePrintHtml(fmt(order.delivery_fee_usd))}</span></div>` : ""}
      <div class="row big"><span>សរុបជាដុល្លារ</span><span>${escapePrintHtml(fmt(totalUsd))}</span></div>
      <div class="row"><span>សរុបជារៀល</span><strong>${escapePrintHtml(fmtKHR(totalUsd, rate))}</strong></div>
      <div class="row"><span>បានបង់ (${order.payment_method === "bank" ? "KHQR" : order.payment_method === "credit" ? "ជំពាក់" : "សាច់ប្រាក់"})</span><span>${escapePrintHtml(fmt(paidUsd))}</span></div>
      ${balanceUsd > 0.009 ? `<div class="row"><strong>នៅជំពាក់</strong><strong>${escapePrintHtml(fmt(balanceUsd))} (${escapePrintHtml(fmtKHR(balanceUsd, rate))})</strong></div>` : ""}
      ${changeUsd > 0.004 ? `<div class="row"><span>ប្រាក់អាប់</span><strong>${escapePrintHtml(fmt(changeUsd))} (${Math.round(changeKhr).toLocaleString()}៛)</strong></div>` : ""}
      <div class="hr"></div>
      <div class="foot">${escapePrintHtml(info.footer)}</div>
    </div>
  `;

  printHtmlIsolated({
    docTitle: `បង្កាន់ដៃលក់ #${order.id}`,
    pageCss: `@page { size: ${paperWidthMm}mm auto; margin: 2mm; }`,
    bodyCss: receiptCss,
    html,
  });
}

/**
 * Prints a Sokleang Depot POS receipt directly to a paired Bluetooth / USB ESC/POS
 * thermal printer (58mm or 80mm) at 203 DPI with full Khmer & Riel (៛) support!
 */
export async function printDepotPosReceiptBluetooth(
  order,
  {
    depotSettings = null,
    paperWidth = null,
    changeUsd = 0,
    changeKhr = 0,
  } = {},
) {
  if (!order) return;
  const info = getHeaderInfo(depotSettings);
  const prefs = loadPrinterPrefs();
  const width = paperWidth || prefs.paperWidth || "80mm";
  const rate = getRuntimeExchangeRate();
  const totalUsd = round2(Number(order.total_usd || 0));
  const paidUsd = round2(Number(order.paid_usd || 0));
  const balanceDueUsd = round2(Math.max(0, totalUsd - paidUsd));

  await printReceiptBluetooth(
    {
      id: order.id,
      date: formatCambodiaDateTime(order.created_at || new Date().toISOString(), "en"),
      storeName: info.nameKm,
      storeSub: `${info.nameEn} • ${info.phone}`,
      footerText: info.footer,
      cashier: order.customer_name && order.customer_name !== "អតិថិជនទូទៅ" ? order.customer_name : "",
      paymentMethod: order.payment_method || "cash",
      creditCustomer: order.payment_method === "credit" ? order.customer_name : "",
      subtotalUsd: round2(Number(order.subtotal_usd || totalUsd)),
      discountUsd: round2(Number(order.discount_usd || 0)),
      deliveryFeeUsd: round2(Number(order.delivery_fee_usd || 0)),
      totalUsd,
      totalKhr: Math.round((totalUsd * rate) / 100) * 100,
      balanceDueUsd,
      changeUsd,
      changeKhr,
      items: (order.items || []).map((it) => ({
        name: it.name || "Material",
        qty: Number(it.qty_ordered || 1),
        unit: it.sale_unit || it.base_unit || "",
        price: Number(it.unit_price_usd || 0),
      })),
    },
    width,
  );
}

/**
 * Prints a clean A5 Driver Packing Slip / Pick-List (ប័ណ្ណរៀបទំនិញសម្រាប់អ្នកដឹក)
 * directly from an Invoice so drivers prepare items without phone calls!
 */
export function printDriverPickList(
  order,
  {
    driverName = "",
    vehicleInfo = "",
    hidePrices = true,
    showCod = true,
    driverNote = "",
    depotSettings = null,
  } = {},
) {
  if (!order) return;
  const info = getHeaderInfo(depotSettings);
  const items = Array.isArray(order.items) ? order.items : [];
  const balUsd = round2(
    Math.max(0, Number(order.total_usd || 0) - Number(order.paid_usd || 0)),
  );
  const rate = getRuntimeExchangeRate();

  const rowsHtml = items
    .map(
      (it, i) => `
      <tr>
        <td class="center"><span class="check-box"></span></td>
        <td class="center">${i + 1}</td>
        <td>
          <strong style="font-size:12.5px;">${escapePrintHtml(khName(it.name || ""))}</strong>
          ${it.spec ? `<div class="sub">${escapePrintHtml(it.spec)}</div>` : ""}
        </td>
        <td class="num" style="font-size:13px;"><strong>${it.qty_ordered ?? 0}</strong></td>
        <td class="center"><strong>${escapePrintHtml(khUnit(it.sale_unit || it.base_unit || ""))}</strong></td>
        ${!hidePrices ? `<td class="num">${escapePrintHtml(fmt(it.line_total_usd))}</td>` : ""}
      </tr>
    `,
    )
    .join("");

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">${escapePrintHtml(info.nameKm)}</div>
          <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">ប័ណ្ណរៀបទំនិញដឹកជញ្ជូន</div>
          <div class="doc-code">លេខ៖ #${escapePrintHtml(order.id)}</div>
          <div class="sub" style="text-align:right;">កាលបរិច្ឆេទ៖ ${escapePrintHtml(formatKhmerDateTime(order.created_at || new Date().toISOString()))}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div><strong>អតិថិជន / មេជាង៖</strong> ${escapePrintHtml(order.customer_name || "អតិថិជនទូទៅ")}</div>
          ${order.customer_phone ? `<div><strong>ទូរស័ព្ទអតិថិជន៖</strong> <strong>${escapePrintHtml(order.customer_phone)}</strong></div>` : ""}
          <div><strong>ទីតាំងដឹកជញ្ជូន៖</strong> ${escapePrintHtml(order.site_location || "យកនៅដេប៉ូផ្ទាល់")}</div>
        </div>
        <div>
          <div><strong>អ្នកដឹកជញ្ជូន៖</strong> ${escapePrintHtml(driverName || "—")}</div>
          <div><strong>រថយន្ត / ផ្លាកលេខ៖</strong> ${escapePrintHtml(vehicleInfo || "—")}</div>
          <div><strong>ចំនួនមុខទំនិញ៖</strong> <strong>${items.length} មុខ</strong></div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="center" style="width:28px;">✓</th>
            <th class="center" style="width:28px;">ល.រ</th>
            <th>ឈ្មោះសម្ភារៈត្រូវរៀបឡើងឡាន</th>
            <th class="num" style="width:58px;">ចំនួន</th>
            <th class="center" style="width:76px;">ឯកតា</th>
            ${!hidePrices ? `<th class="num">តម្លៃ</th>` : ""}
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      ${
        showCod && balUsd > 0.009
          ? `<div class="note-box" style="border-color:#b91c1c;background:#fef2f2;color:#991b1b;">
               <strong>ប្រាក់ត្រូវប្រមូលពីអតិថិជន (COD)៖ ${escapePrintHtml(fmt(balUsd))} (${escapePrintHtml(fmtKHR(balUsd, rate))})</strong>
             </div>`
          : showCod
            ? `<div class="note-box" style="border-color:#047857;background:#ecfdf5;color:#065f46;">
                 <strong>អតិថិជនបានទូទាត់ប្រាក់រួចរាល់ — មិនបាច់យកប្រាក់ទេ</strong>
               </div>`
            : ""
      }
      ${
        driverNote || order.notes
          ? `<div class="note-box"><strong>កំណត់ចំណាំ៖</strong> ${escapePrintHtml([driverNote, order.notes].filter(Boolean).join(" • "))}</div>`
          : ""
      }

      <div class="sigs">
        <div><div class="sig-line">អ្នករៀបទំនិញ</div></div>
        <div><div class="sig-line">អ្នកដឹកជញ្ជូន</div></div>
        <div><div class="sig-line">អតិថិជនទទួលទំនិញ</div></div>
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A5 portrait; margin: 6mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
    docTitle: `ប័ណ្ណរៀបទំនិញ-${order.id}`,
  });
}

/**
 * Generates a crisp Khmer Driver Pick-List PNG image and opens the mobile Share Sheet
 * (Telegram / Messenger) or downloads it on desktop so owners never need to phone drivers.
 */
export async function shareOrDownloadDriverPickListImage(
  order,
  {
    driverName = "",
    vehicleInfo = "",
    hidePrices = true,
    showCod = true,
    driverNote = "",
    depotSettings = null,
  } = {},
) {
  if (!order || typeof document === "undefined") return { shared: false, downloaded: false };
  const info = getHeaderInfo(depotSettings);
  const items = Array.isArray(order.items) ? order.items : [];
  const balUsd = round2(
    Math.max(0, Number(order.total_usd || 0) - Number(order.paid_usd || 0)),
  );
  const rate = getRuntimeExchangeRate();

  const W = 760;
  const PAD = 34;
  const lineFont = '600 20px "Noto Sans Khmer", system-ui, -apple-system, sans-serif';
  const boldFont = '700 22px "Noto Sans Khmer", system-ui, -apple-system, sans-serif';
  const subFont = '500 17px "Noto Sans Khmer", system-ui, -apple-system, sans-serif';

  const rowH = 54;
  const noteLines = driverNote || order.notes ? 1 : 0;
  const H = 370 + Math.max(1, items.length) * rowH + (showCod ? 86 : 20) + noteLines * 56 + 70;

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, 114);
  ctx.fillStyle = "#d97706";
  ctx.fillRect(0, 114, W, 5);

  ctx.fillStyle = "#ffffff";
  ctx.font = '800 25px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(info.nameKm, PAD, 48, 430);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = '600 15.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`ប័ណ្ណរៀបទំនិញសម្រាប់អ្នកដឹក • ទូរស័ព្ទ៖ ${info.phone}`, PAD, 82, 430);

  ctx.textAlign = "right";
  ctx.fillStyle = "#fbbf24";
  ctx.font = "800 19px ui-monospace, monospace";
  ctx.fillText(`#${order.id}`, W - PAD, 48);
  ctx.fillStyle = "#94a3b8";
  ctx.font = '600 14.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    formatKhmerDateTime(order.created_at || new Date().toISOString()),
    W - PAD,
    82,
  );
  ctx.textAlign = "left";

  let y = 142;
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 134, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = boldFont;
  ctx.fillText(
    `អតិថិជន៖ ${order.customer_name || "អតិថិជនទូទៅ"}${order.customer_phone ? `  •  ${order.customer_phone}` : ""}`,
    PAD + 18,
    y + 34,
    W - PAD * 2 - 36,
  );

  ctx.fillStyle = "#334155";
  ctx.font = subFont;
  ctx.fillText(
    `ទីតាំងដឹក៖ ${order.site_location || "យកនៅដេប៉ូផ្ទាល់"}`,
    PAD + 18,
    y + 70,
    W - PAD * 2 - 36,
  );
  ctx.fillText(
    `អ្នកដឹក៖ ${driverName || "—"}   |   រថយន្ត៖ ${vehicleInfo || "—"}   |   សរុប ${items.length} មុខ`,
    PAD + 18,
    y + 106,
    W - PAD * 2 - 36,
  );

  y += 156;
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(PAD, y, W - PAD * 2, 42);
  ctx.fillStyle = "#475569";
  ctx.font = '700 16px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("✓   មុខសម្ភារៈត្រូវរៀបឡើងឡាន", PAD + 14, y + 27);
  ctx.textAlign = "right";
  ctx.fillText(hidePrices ? "ចំនួន / ឯកតា" : "ចំនួន • តម្លៃ", W - PAD - 14, y + 27);
  ctx.textAlign = "left";
  y += 42;

  items.forEach((it, idx) => {
    if (idx % 2 === 1) {
      ctx.fillStyle = "#fafafa";
      ctx.fillRect(PAD, y, W - PAD * 2, rowH);
    }
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, y + rowH);
    ctx.lineTo(W - PAD, y + rowH);
    ctx.stroke();

    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2;
    ctx.strokeRect(PAD + 14, y + 17, 18, 18);

    ctx.fillStyle = "#0f172a";
    ctx.font = lineFont;
    const label = `${idx + 1}. ${khName(it.name || "")}${it.spec ? ` (${it.spec})` : ""}`;
    ctx.fillText(label, PAD + 46, y + 34, W - PAD * 2 - 235);

    ctx.textAlign = "right";
    ctx.fillStyle = "#0f172a";
    ctx.font = boldFont;
    const qtyText = `${it.qty_ordered ?? 0} ${khUnit(it.sale_unit || it.base_unit || "")}`;
    ctx.fillText(
      hidePrices ? qtyText : `${qtyText} • ${fmt(it.line_total_usd)}`,
      W - PAD - 14,
      y + 34,
    );
    ctx.textAlign = "left";
    y += rowH;
  });

  y += 18;
  if (showCod) {
    const hasCod = balUsd > 0.009;
    ctx.fillStyle = hasCod ? "#fef2f2" : "#ecfdf5";
    ctx.strokeStyle = hasCod ? "#ef4444" : "#10b981";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(PAD, y, W - PAD * 2, 58, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = hasCod ? "#b91c1c" : "#047857";
    ctx.font = boldFont;
    ctx.fillText(
      hasCod
        ? `ប្រាក់ត្រូវប្រមូល (COD)៖ ${fmt(balUsd)} (${fmtKHR(balUsd, rate)})`
        : "អតិថិជនបានទូទាត់ពេញរួចរាល់ — មិនបាច់យកប្រាក់ទេ",
      PAD + 18,
      y + 37,
      W - PAD * 2 - 36,
    );
    y += 74;
  }

  const fullNote = [driverNote, order.notes].filter(Boolean).join(" • ");
  if (fullNote) {
    ctx.fillStyle = "#475569";
    ctx.font = subFont;
    ctx.fillText(`កំណត់ចំណាំ៖ ${fullNote}`, PAD + 4, y + 22, W - PAD * 2 - 8);
    y += 42;
  }

  ctx.fillStyle = "#94a3b8";
  ctx.font = '600 14px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.fillText(`${info.nameKm} • ${info.address} • ទូរស័ព្ទ៖ ${info.phone}`, W / 2, H - 22);
  ctx.textAlign = "left";

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return { shared: false, downloaded: false };
  const fileName = `driver-picklist-${order.id}.png`;

  try {
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `${info.nameKm} — #${order.id}`,
        text: `ប័ណ្ណរៀបទំនិញ #${order.id} — ${order.customer_name || ""}`,
        files: [file],
      });
      return { shared: true, downloaded: false };
    }
  } catch (err) {
    if (err?.name === "AbortError") return { shared: false, downloaded: false };
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { shared: false, downloaded: true };
}

async function buildQrCanvasForInvoice(khqrCfg, { amountUsd, billNumber, customerName, depotPhone }) {
  if (!khqrCfg) return null;
  // Option 1: Static uploaded bank QR image
  if (khqrCfg.static_qr_image) {
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = khqrCfg.static_qr_image;
      });
      const c = document.createElement("canvas");
      c.width = 240;
      c.height = 240;
      const g = c.getContext("2d");
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, 240, 240);
      const scale = Math.min(224 / img.width, 224 / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      g.drawImage(img, (240 - dw) / 2, (240 - dh) / 2, dw, dh);
      return { canvas: c, mode: "static" };
    } catch {
      // Fall through to dynamic KHQR if static image cannot be read cross-origin
    }
  }

  // Option 2: Dynamic EMVCo Bakong KHQR rendered via lazy-loaded bwip-js
  if (!khqrCfg.bakong_account_id) return null;
  const res = buildDynamicKhqr({
    bakongAccountID: khqrCfg.bakong_account_id,
    accountType: khqrCfg.account_type || "individual",
    merchantName: khqrCfg.merchant_name || "SOKLEANG DEPOT",
    merchantCity: khqrCfg.merchant_city || "Prey Veng",
    merchantID: khqrCfg.merchant_id || "",
    accountInformation: khqrCfg.account_information || "",
    acquiringBank: khqrCfg.acquiring_bank || "",
    amount: amountUsd,
    currency: "USD",
    billNumber: billNumber || "",
    storeLabel: khqrCfg.store_label || "Sokleang Depot",
    mobileNumber: String(depotPhone || "012239140").replace(/\D/g, ""),
    purposeOfTransaction: customerName ? `Depot ${customerName}`.slice(0, 25) : "Sokleang Depot",
  });
  if (!res?.qr) return null;

  try {
    const mod = await import("bwip-js");
    const bwipjs = mod?.default || mod;
    const c = document.createElement("canvas");
    bwipjs.toCanvas(c, {
      bcid: "qrcode",
      text: res.qr,
      eclevel: "M",
      scale: 4,
      paddingwidth: 2,
      paddingheight: 2,
      backgroundcolor: "ffffff",
    });
    return { canvas: c, mode: "dynamic" };
  } catch {
    return null;
  }
}

/**
 * Generates a crisp Customer Invoice or Quotation PNG image (with embedded ABA/Bakong KHQR
 * whenever a balance is due!) and shares via native mobile Share Sheet or downloads on desktop.
 */
export async function shareOrDownloadDepotOrderImage(
  order,
  {
    depotSettings = null,
    accruedInterestUsd = 0,
    interestRuleLabel = "",
    dueDate = "",
  } = {},
) {
  if (!order || typeof document === "undefined") return { shared: false, downloaded: false };
  const info = getHeaderInfo(depotSettings);
  const isQuote = order.doc_type === "quotation";
  const items = Array.isArray(order.items) ? order.items : [];
  const totalUsd = round2(Number(order.total_usd || 0));
  const paidUsd = round2(Number(order.paid_usd || 0));
  const balanceUsd = round2(Math.max(0, totalUsd - paidUsd));
  const isCreditDoc = !isQuote && balanceUsd > 0.009;
  const interestInfo = isCreditDoc
    ? resolveOrderInterestInfo(order, { accruedInterestUsd, interestRuleLabel, dueDate })
    : { accruedInterestUsd: 0, interestRuleLabel: "", dueDate: "" };
  const grandDueUsd = round2(balanceUsd + interestInfo.accruedInterestUsd);
  const hasInterest = interestInfo.accruedInterestUsd > 0.009;
  const rate = getRuntimeExchangeRate();

  const qrAmountUsd = isQuote ? totalUsd : grandDueUsd;
  const khqrCfg = getEffectiveDepotKhqrConfig(depotSettings);
  const qrAsset =
    qrAmountUsd > 0.009
      ? await buildQrCanvasForInvoice(khqrCfg, {
          amountUsd: qrAmountUsd,
          billNumber: order.id,
          customerName: order.customer_name || "",
          depotPhone: info.phone,
        })
      : null;

  const docHeaderTitle = isQuote
    ? "សម្រង់តម្លៃសម្ភារៈ"
    : isCreditDoc
      ? "វិក្កយបត្រលក់ជំពាក់"
      : "វិក្កយបត្រលក់ទំនិញ";
  const statusLabel = isQuote
    ? "សម្រង់តម្លៃ"
    : balanceUsd <= 0.009
      ? "បានទូទាត់ពេញ ១០០%"
      : paidUsd > 0.009
        ? "បានកក់ / បង់ខ្លះ"
        : "ទិញជំពាក់";

  const W = 780;
  const PAD = 34;
  const rowH = 50;
  const hasNote = Boolean(order.notes);
  const showBankLine = Boolean(info.bankAccountText && (isQuote || balanceUsd > 0.009));
  const extraInterestH = hasInterest ? 78 : 0;
  const bottomBlockH = Math.max(qrAsset ? 248 : 196, 198 + extraInterestH);
  const H =
    372 +
    Math.max(1, items.length) * rowH +
    bottomBlockH +
    (showBankLine ? 46 : 0) +
    (hasNote ? 44 : 0) +
    60;

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Executive Dark Slate Header + Warm Gold Accent Bar
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, 122);
  ctx.fillStyle = "#d97706";
  ctx.fillRect(0, 122, W, 5);

  ctx.fillStyle = "#ffffff";
  ctx.font = '800 24px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(info.nameKm, PAD, 46, 445);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = '600 14.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`អាសយដ្ឋាន៖ ${info.address}`, PAD, 76, 445);
  ctx.fillText(`ទូរស័ព្ទ៖ ${info.phone}`, PAD, 102, 445);

  ctx.textAlign = "right";
  ctx.fillStyle = "#fbbf24";
  ctx.font = '800 20px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(docHeaderTitle, W - PAD, 46);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 16px ui-monospace, monospace";
  ctx.fillText(`លេខ #${order.id}`, W - PAD, 75);
  ctx.fillStyle = "#94a3b8";
  ctx.font = '500 13.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    formatKhmerDateTime(order.created_at || new Date().toISOString()),
    W - PAD,
    102,
  );
  ctx.textAlign = "left";

  // Customer & Site Info Box (Cambodian Depot Standard)
  let y = 148;
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 114, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = '700 18.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `អតិថិជន៖ ${order.customer_name || "អតិថិជនទូទៅ"}${order.customer_phone ? `  •  ${order.customer_phone}` : ""}`,
    PAD + 18,
    y + 34,
    W - PAD * 2 - 36,
  );
  ctx.fillStyle = "#475569";
  ctx.font = '500 15.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `ទីតាំង / ការដ្ឋាន៖ ${order.site_location || "យកនៅដេប៉ូផ្ទាល់"}`,
    PAD + 18,
    y + 66,
    W - PAD * 2 - 36,
  );
  ctx.fillStyle = "#64748b";
  ctx.font = '600 13.5px "Noto Sans Khmer", system-ui, sans-serif';
  const metaParts = [
    `ស្ថានភាព៖ ${statusLabel}`,
    `កម្រិតតម្លៃ៖ ${order.price_tier === "contractor" ? "តម្លៃមេជាង" : "តម្លៃលក់រាយ"}`,
    interestInfo.dueDate ? `ថ្ងៃសន្យាសង៖ ${interestInfo.dueDate}` : null,
    `អត្រា 1$ = ${rate.toLocaleString()}៛`,
  ].filter(Boolean);
  ctx.fillText(metaParts.join("  •  "), PAD + 18, y + 96, W - PAD * 2 - 36);

  // Table Header
  y += 136;
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(PAD, y, W - PAD * 2, 40);
  ctx.fillStyle = "#475569";
  ctx.font = '700 15px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("ល.រ   បរិយាយមុខសម្ភារៈ", PAD + 14, y + 26);
  ctx.textAlign = "right";
  ctx.fillText("ចំនួន", W - PAD - 210, y + 26);
  ctx.fillText("តម្លៃរាយ", W - PAD - 112, y + 26);
  ctx.fillText("សរុប", W - PAD - 14, y + 26);
  ctx.textAlign = "left";
  y += 40;

  // Items Rows (Pure Khmer names & units)
  items.forEach((it, idx) => {
    if (idx % 2 === 1) {
      ctx.fillStyle = "#fafafa";
      ctx.fillRect(PAD, y, W - PAD * 2, rowH);
    }
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, y + rowH);
    ctx.lineTo(W - PAD, y + rowH);
    ctx.stroke();

    ctx.fillStyle = "#0f172a";
    ctx.font = '600 16.5px "Noto Sans Khmer", system-ui, sans-serif';
    const itemTitle = `${idx + 1}. ${khName(it.name || "")}${it.spec ? ` (${it.spec})` : ""}`;
    ctx.fillText(itemTitle, PAD + 14, y + 31, W - PAD * 2 - 305);

    ctx.textAlign = "right";
    ctx.fillStyle = "#334155";
    ctx.font = '600 15.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      `${it.qty_ordered ?? 0} ${khUnit(it.sale_unit || it.base_unit || "")}`,
      W - PAD - 210,
      y + 31,
    );
    ctx.fillText(fmt(it.unit_price_usd), W - PAD - 112, y + 31);
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 16.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(fmt(it.line_total_usd), W - PAD - 14, y + 31);
    ctx.textAlign = "left";
    y += rowH;
  });

  // Bottom Split: Left = KHQR Card (or Paid Stamp), Right = Financial Totals + Accrued Interest
  y += 22;
  const leftW = 248;
  if (qrAsset) {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(PAD, y, leftW, 226, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#E1232E";
    ctx.beginPath();
    ctx.roundRect(PAD, y, leftW, 34, [14, 14, 0, 0]);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 14.5px system-ui, sans-serif";
    ctx.fillText("KHQR • ABA / Bakong", PAD + 14, y + 23);

    ctx.drawImage(qrAsset.canvas, PAD + (leftW - 146) / 2, y + 42, 146, 146);

    ctx.textAlign = "center";
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 14px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      `ស្កេនបង់៖ ${fmt(qrAmountUsd)}`,
      PAD + leftW / 2,
      y + 210,
    );
    ctx.textAlign = "left";
  } else if (!isQuote && balanceUsd <= 0.009) {
    ctx.fillStyle = "#ecfdf5";
    ctx.strokeStyle = "#10b981";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(PAD, y, leftW, 96, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#047857";
    ctx.font = '800 18px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("បានទូទាត់ពេញ ១០០%", PAD + 18, y + 42);
    ctx.font = '600 14px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("សូមអរគុណសម្រាប់ការគាំទ្រ!", PAD + 18, y + 70);
  }

  // Right Totals Column (Pure Khmer)
  const totX = PAD + leftW + 24;
  const totW = W - PAD - totX;
  let ty = y + 24;
  const drawTotalRow = (label, val, opts = {}) => {
    ctx.fillStyle = opts.labelColor || "#475569";
    ctx.font = opts.bold
      ? '800 18px "Noto Sans Khmer", system-ui, sans-serif'
      : '600 15px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(label, totX, ty, totW - 115);
    ctx.textAlign = "right";
    ctx.fillStyle = opts.valColor || "#0f172a";
    ctx.font = opts.bold
      ? '800 20px "Noto Sans Khmer", system-ui, sans-serif'
      : '700 16px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(val, totX + totW, ty);
    ctx.textAlign = "left";
    ty += opts.gap || 28;
  };

  drawTotalRow("សរុបទំនិញ", fmt(order.subtotal_usd));
  if (Number(order.discount_usd || 0) > 0) {
    drawTotalRow("បញ្ចុះតម្លៃ", `-${fmt(order.discount_usd)}`);
  }
  if (Number(order.delivery_fee_usd || 0) > 0) {
    drawTotalRow("ថ្លៃដឹកជញ្ជូន", fmt(order.delivery_fee_usd));
  }

  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(totX, ty - 13);
  ctx.lineTo(totX + totW, ty - 13);
  ctx.stroke();
  ty += 10;

  drawTotalRow("សរុបទឹកប្រាក់", fmt(totalUsd), { bold: true, gap: 26 });
  drawTotalRow("គិតជារៀល", fmtKHR(totalUsd, rate), {
    labelColor: "#64748b",
    valColor: "#334155",
    gap: 28,
  });

  if (!isQuote) {
    drawTotalRow("បានបង់ / កក់", fmt(paidUsd), {
      valColor: "#047857",
      gap: 26,
    });
    if (balanceUsd > 0.009) {
      drawTotalRow(
        hasInterest ? "បំណុលប្រាក់ដើមនៅខ្វះ" : "នៅខ្វះសរុប",
        fmt(balanceUsd),
        {
          bold: !hasInterest,
          labelColor: hasInterest ? "#475569" : "#b91c1c",
          valColor: "#b91c1c",
          gap: 26,
        },
      );
      if (hasInterest) {
        drawTotalRow(
          `ការប្រាក់កើតឡើង${interestInfo.interestRuleLabel ? ` (${interestInfo.interestRuleLabel})` : ""}`,
          `+${fmt(interestInfo.accruedInterestUsd)}`,
          {
            labelColor: "#b45309",
            valColor: "#b45309",
            gap: 26,
          },
        );
        ctx.strokeStyle = "#fca5a5";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(totX, ty - 13);
        ctx.lineTo(totX + totW, ty - 13);
        ctx.stroke();
        ty += 8;
        drawTotalRow("សរុបត្រូវសង (រួមការប្រាក់)", fmt(grandDueUsd), {
          bold: true,
          labelColor: "#b91c1c",
          valColor: "#b91c1c",
          gap: 24,
        });
        drawTotalRow("គិតជារៀលសរុប", fmtKHR(grandDueUsd, rate), {
          labelColor: "#64748b",
          valColor: "#334155",
          gap: 22,
        });
      }
    }
  }

  y += bottomBlockH;
  if (showBankLine) {
    ctx.fillStyle = "#f8fafc";
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(PAD, y - 16, W - PAD * 2, 38, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 14px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      `គណនីធនាគារ៖ ${info.bankAccountText}`,
      PAD + 14,
      y + 8,
      W - PAD * 2 - 28,
    );
    y += 42;
  }
  if (hasNote) {
    ctx.fillStyle = "#475569";
    ctx.font = '500 14.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(`កំណត់ចំណាំ៖ ${order.notes}`, PAD, y, W - PAD * 2);
  }

  // Footer
  ctx.fillStyle = "#94a3b8";
  ctx.font = '600 13.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.fillText(`${info.nameKm} • ទូរស័ព្ទ៖ ${info.phone} • ${info.footer}`, W / 2, H - 22, W - PAD * 2);
  ctx.textAlign = "left";

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return { shared: false, downloaded: false };
  const fileName = `${isQuote ? "quotation" : "invoice"}-${order.id}.png`;

  try {
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `${info.nameKm} — #${order.id}`,
        text: `${docHeaderTitle} #${order.id} • ${fmt(hasInterest ? grandDueUsd : totalUsd)}`,
        files: [file],
      });
      return { shared: true, downloaded: false };
    }
  } catch (err) {
    if (err?.name === "AbortError") return { shared: false, downloaded: false };
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { shared: false, downloaded: true };
}

/**
 * Legacy delivery note helper kept for backward compatibility.
 */
export function printDepotDeliverySlip(delivery, order, { hidePrices = true } = {}) {
  if (!delivery) return;
  printDriverPickList(
    {
      ...(order || {}),
      id: delivery.order_id || delivery.delivery_code,
      site_location: delivery.site_location || order?.site_location || "",
      items: (delivery.items || []).map((it) => ({
        ...it,
        qty_ordered: it.qty_sent ?? it.qty_ordered ?? 0,
      })),
    },
    {
      driverName: delivery.driver_name || "",
      vehicleInfo: delivery.vehicle_info || "",
      hidePrices,
      showCod: Number(delivery.cod_amount_usd || 0) > 0,
      driverNote: delivery.notes || "",
    },
  );
}

/**
 * Prints a Contractor Account Statement (តារាងសរុបបំណុលតាមការដ្ឋាន).
 */
export function printContractorStatement(customer, orders = [], summary = {}, depotSettings = null) {
  if (!customer) return;
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const cid = String(customer.id ?? "");
  const activeOrders = (orders || []).filter(
    (o) =>
      o.doc_type === "invoice" &&
      o.status !== "voided" &&
      (!cid || String(o.customer_id ?? "") === cid),
  );
  const balanceUsd = round2(Number(summary.balanceDueUsd || 0));
  const accruedInterestUsd = round2(Number(summary.accruedInterestUsd || 0));
  const totalPayableUsd = round2(
    Number(summary.totalPayableWithInterestUsd ?? balanceUsd + accruedInterestUsd),
  );
  const hasInterest = accruedInterestUsd > 0.009;

  const rowsHtml = activeOrders
    .map((o, idx) => {
      const bal = round2(Math.max(0, Number(o.total_usd || 0) - Number(o.paid_usd || 0)));
      const itemBrief = (Array.isArray(o.items) ? o.items : [])
        .map((it) => khName(it.name || ""))
        .filter(Boolean)
        .slice(0, 2)
        .join(", ");
      return `
        <tr>
          <td class="center">${idx + 1}</td>
          <td style="font-family:monospace;">${escapePrintHtml(o.id)}</td>
          <td>${escapePrintHtml(formatKhmerDateTime(o.created_at, false))}</td>
          <td>
            ${itemBrief ? `<div><strong>${escapePrintHtml(itemBrief.slice(0, 68))}</strong></div>` : ""}
            ${o.site_location ? `<div class="sub">${escapePrintHtml(o.site_location)}</div>` : ""}
          </td>
          <td class="num">${escapePrintHtml(fmt(o.total_usd))}</td>
          <td class="num">${escapePrintHtml(fmt(o.paid_usd))}</td>
          <td class="num"><strong>${escapePrintHtml(fmt(bal))}</strong></td>
        </tr>
      `;
    })
    .join("");

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">${escapePrintHtml(info.nameKm)}</div>
          <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">តារាងសង្ខេបបំណុលអតិថិជន</div>
          <div class="sub" style="text-align:right;">កាលបរិច្ឆេទ៖ ${escapePrintHtml(formatKhmerDateTime(new Date().toISOString()))}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div><strong>អតិថិជន / មេជាង៖</strong> ${escapePrintHtml(customer.name)}</div>
          ${customer.phone ? `<div><strong>ទូរស័ព្ទ៖</strong> ${escapePrintHtml(customer.phone)}</div>` : ""}
          ${summary.guarantorName ? `<div><strong>អ្នកធានា៖</strong> ${escapePrintHtml(summary.guarantorName)}</div>` : ""}
        </div>
        <div>
          <div><strong>អាសយដ្ឋាន / ការដ្ឋាន៖</strong> ${escapePrintHtml(customer.site_location || "—")}</div>
          <div><strong>ចំនួនវិក្កយបត្រ៖</strong> ${activeOrders.length} ប័ណ្ណ</div>
          ${summary.nextDueDate ? `<div><strong>ថ្ងៃសន្យាសង៖</strong> ${escapePrintHtml(summary.nextDueDate)}</div>` : ""}
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="center" style="width:28px;">ល.រ</th>
            <th>លេខកូដ</th>
            <th>កាលបរិច្ឆេទ</th>
            <th>បរិយាយសម្ភារៈ / ទីតាំង</th>
            <th class="num">សរុប</th>
            <th class="num">បានបង់</th>
            <th class="num">នៅជំពាក់</th>
          </tr>
        </thead>
        <tbody>${rowsHtml || `<tr><td colspan="7" class="center">គ្មានវិក្កយបត្រ</td></tr>`}</tbody>
      </table>

      <div class="totals">
        <div class="t-row"><span>សរុបទិញជំពាក់ទាំងអស់៖</span><span>${escapePrintHtml(fmt(summary.totalBilledUsd || 0))}</span></div>
        <div class="t-row"><span>បានទូទាត់សរុប៖</span><span>${escapePrintHtml(fmt(summary.totalPaidUsd || 0))}</span></div>
        <div class="t-row ${hasInterest ? "" : "due"}"><span>${hasInterest ? "បំណុលប្រាក់ដើមនៅសល់៖" : "នៅជំពាក់សរុប៖"}</span><span>${escapePrintHtml(fmt(balanceUsd))}</span></div>
        ${
          hasInterest
            ? `<div class="t-row" style="color:#b45309;font-weight:700;"><span>ការប្រាក់កើតឡើង${summary.interestRuleLabel ? ` (${escapePrintHtml(summary.interestRuleLabel)})` : ""}៖</span><span>+${escapePrintHtml(fmt(accruedInterestUsd))}</span></div>
               <div class="t-row due"><span>សរុបត្រូវសង (ដើម + ការប្រាក់)៖</span><span>${escapePrintHtml(fmt(totalPayableUsd))}</span></div>`
            : ""
        }
        <div class="t-row"><span>គិតជារៀល៖</span><strong>${escapePrintHtml(fmtKHR(totalPayableUsd, rate))}</strong></div>
      </div>

      ${
        info.bankAccountText && totalPayableUsd > 0.009
          ? `<div class="note-box" style="border-style:solid;border-color:#cbd5e1;background:#f8fafc;color:#0f172a;"><strong>គណនីធនាគារសម្រាប់ផ្ទេរប្រាក់៖</strong> ${escapePrintHtml(info.bankAccountText)}</div>`
          : ""
      }

      <div class="sigs">
        <div><div class="sig-line">គណនេយ្យដេប៉ូ</div></div>
        <div></div>
        <div><div class="sig-line">អ្នកបញ្ជាក់ / អតិថិជន</div></div>
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 8mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
    docTitle: `តារាងបំណុល-${customer.name || ""}`,
  });
}

// ============================================================================
// KHMER TELEGRAM FORMATTERS FOR SOKLEANG DEPOT
// ============================================================================

export function formatDepotOrderTelegram(order, depotSettings = null) {
  if (!order) return "";
  const info = getHeaderInfo(depotSettings);
  const isQuote = order.doc_type === "quotation";
  const items = Array.isArray(order.items) ? order.items : [];
  const totalUsd = round2(Number(order.total_usd || 0));
  const paidUsd = round2(Number(order.paid_usd || 0));
  const balUsd = round2(Math.max(0, totalUsd - paidUsd));

  const lines = [
    isQuote
      ? `📋 <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — សម្រង់តម្លៃ (${escTg(order.id)})</b>`
      : `🏗️ <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — វិក្កយបត្រលក់ (${escTg(order.id)})</b>`,
    `📞 ទូរស័ព្ទដេប៉ូ៖ ${escTg(info.phone)}`,
    `----------------------------------------`,
    `👤 អតិថិជន / មេជាង៖ <b>${escTg(order.customer_name || "អតិថិជនទូទៅ")}</b>`,
  ];
  if (order.customer_phone) lines.push(`📞 ទូរស័ព្ទ៖ ${escTg(order.customer_phone)}`);
  if (order.site_location) lines.push(`📍 ការដ្ឋាន៖ ${escTg(order.site_location)}`);

  lines.push("");
  items.slice(0, 25).forEach((it) => {
    lines.push(
      `  • ${escTg(khName(it.name))} × <b>${it.qty_ordered} ${escTg(khUnit(it.sale_unit || it.base_unit || ""))}</b> (${fmt(it.line_total_usd)})`,
    );
  });
  if (items.length > 25) lines.push(`  • ...និង ${items.length - 25} មុខទៀត`);

  lines.push(`----------------------------------------`);
  if (Number(order.delivery_fee_usd || 0) > 0) {
    lines.push(`🚚 ថ្លៃដឹកជញ្ជូន៖ ${fmt(order.delivery_fee_usd)}`);
  }
  lines.push(`💵 សរុបរួម៖ <b>${fmt(totalUsd)}</b> (${fmtKHR(totalUsd)})`);
  if (!isQuote) {
    lines.push(`✅ បានបង់ / កក់៖ ${fmt(paidUsd)}`);
    if (balUsd > 0) {
      lines.push(`💳 នៅខ្វះ៖ <b>${fmt(balUsd)}</b> (${fmtKHR(balUsd)})`);
    }
  }
  return lines.join("\n");
}

/**
 * Formats a clean pure-Khmer itemized Invoice / Quotation / Credit summary text
 * ready for 1-tap copy into Messenger, Telegram, or SMS (great on slow mobile data!).
 */
export function formatDepotOrderPlainText(
  order,
  { depotSettings = null, accruedInterestUsd = 0, interestRuleLabel = "", dueDate = "" } = {},
) {
  if (!order) return "";
  const info = getHeaderInfo(depotSettings);
  const isQuote = order.doc_type === "quotation";
  const items = Array.isArray(order.items) ? order.items : [];
  const totalUsd = round2(Number(order.total_usd || 0));
  const paidUsd = round2(Number(order.paid_usd || 0));
  const balUsd = round2(Math.max(0, totalUsd - paidUsd));
  const isCreditDoc = !isQuote && balUsd > 0.009;
  const interestInfo = isCreditDoc
    ? resolveOrderInterestInfo(order, { accruedInterestUsd, interestRuleLabel, dueDate })
    : { accruedInterestUsd: 0, interestRuleLabel: "", dueDate: "" };
  const grandDueUsd = round2(balUsd + interestInfo.accruedInterestUsd);
  const rate = getRuntimeExchangeRate();

  const headerTitle = isQuote
    ? "សម្រង់តម្លៃសម្ភារៈសំណង់"
    : isCreditDoc
      ? "វិក្កយបត្រលក់ជំពាក់"
      : "វិក្កយបត្រលក់ទំនិញ";

  const lines = [
    `${info.nameKm}`,
    `${headerTitle} • លេខ #${order.id}`,
    `កាលបរិច្ឆេទ៖ ${formatKhmerDateTime(order.created_at || new Date().toISOString())}`,
    `ទូរស័ព្ទដេប៉ូ៖ ${info.phone}`,
    `--------------------------------`,
    `អតិថិជន៖ ${order.customer_name || "អតិថិជនទូទៅ"}${order.customer_phone ? ` (${order.customer_phone})` : ""}`,
  ];
  if (order.site_location) lines.push(`ទីតាំង៖ ${order.site_location}`);
  lines.push(`--------------------------------`);

  items.forEach((it, idx) => {
    const qty = it.qty_ordered ?? 0;
    const unit = khUnit(it.sale_unit || it.base_unit || "");
    lines.push(
      `${idx + 1}. ${khName(it.name || "")} × ${qty} ${unit} = ${fmt(it.line_total_usd)}`,
    );
  });

  lines.push(`--------------------------------`);
  if (Number(order.discount_usd || 0) > 0) {
    lines.push(`បញ្ចុះតម្លៃ៖ -${fmt(order.discount_usd)}`);
  }
  if (Number(order.delivery_fee_usd || 0) > 0) {
    lines.push(`ថ្លៃដឹកជញ្ជូន៖ ${fmt(order.delivery_fee_usd)}`);
  }
  lines.push(`សរុបទឹកប្រាក់៖ ${fmt(totalUsd)} (${fmtKHR(totalUsd, rate)})`);

  if (!isQuote) {
    lines.push(`បានបង់ / កក់៖ ${fmt(paidUsd)}`);
    if (balUsd > 0.009) {
      lines.push(
        `${interestInfo.accruedInterestUsd > 0.009 ? "បំណុលប្រាក់ដើមនៅខ្វះ" : "នៅខ្វះសរុប"}៖ ${fmt(balUsd)} (${fmtKHR(balUsd, rate)})`,
      );
      if (interestInfo.accruedInterestUsd > 0.009) {
        lines.push(
          `ការប្រាក់កើតឡើង${interestInfo.interestRuleLabel ? ` (${interestInfo.interestRuleLabel})` : ""}៖ +${fmt(interestInfo.accruedInterestUsd)}`,
        );
        lines.push(`សរុបត្រូវសង (ដើម + ការប្រាក់)៖ ${fmt(grandDueUsd)} (${fmtKHR(grandDueUsd, rate)})`);
      }
      if (interestInfo.dueDate) {
        lines.push(`ថ្ងៃសន្យាសង៖ ${interestInfo.dueDate}`);
      }
    } else {
      lines.push(`ស្ថានភាព៖ បានទូទាត់ពេញ ១០០%`);
    }
  }

  if (info.bankAccountText && (isQuote || balUsd > 0.009)) {
    lines.push(`គណនីធនាគារ៖ ${info.bankAccountText}`);
  }
  lines.push(`${info.footer}`);
  return lines.join("\n");
}

/**
 * Formats a clean Khmer Driver Pick-List message for Telegram (Bot or Direct Share)
 * so the driver immediately prepares & delivers every item without needing a phone call!
 */
export function formatDriverPickListTelegram(
  order,
  {
    driverName = "",
    vehicleInfo = "",
    hidePrices = true,
    showCod = true,
    driverNote = "",
    depotSettings = null,
  } = {},
) {
  if (!order) return "";
  const info = getHeaderInfo(depotSettings);
  const items = Array.isArray(order.items) ? order.items : [];
  const balUsd = round2(
    Math.max(0, Number(order.total_usd || 0) - Number(order.paid_usd || 0)),
  );

  const lines = [
    `🚚 <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — ប័ណ្ណរៀបទំនិញសម្រាប់អ្នកដឹក</b>`,
    `🧾 វិក្កយបត្រ៖ <b>#${escTg(order.id)}</b>`,
    `👤 អតិថិជន៖ <b>${escTg(order.customer_name || "អតិថិជនទូទៅ")}</b>`,
  ];
  if (order.customer_phone) lines.push(`📞 ទូរស័ព្ទអតិថិជន៖ <b>${escTg(order.customer_phone)}</b>`);
  if (order.site_location) lines.push(`📍 ទីតាំងដឹក៖ <b>${escTg(order.site_location)}</b>`);
  if (driverName || vehicleInfo) {
    lines.push(`🚛 អ្នកដឹក / ឡាន៖ ${escTg([driverName, vehicleInfo].filter(Boolean).join(" • "))}`);
  }
  lines.push(`----------------------------------------`);
  lines.push(`📦 <b>បញ្ជីទំនិញត្រូវរៀបឡើងឡាន (${items.length} មុខ)៖</b>`);
  items.forEach((it, idx) => {
    const specTxt = it.spec ? ` (${escTg(it.spec)})` : "";
    const priceTxt = !hidePrices ? ` — ${fmt(it.line_total_usd)}` : "";
    lines.push(
      `  ☐ ${idx + 1}. ${escTg(it.name)}${specTxt} ➝ <b>${it.qty_ordered} ${escTg(it.sale_unit || it.base_unit || "")}</b>${priceTxt}`,
    );
  });

  if (showCod) {
    lines.push(`----------------------------------------`);
    if (balUsd > 0.009) {
      lines.push(`💵 ប្រាក់ត្រូវប្រមូល (COD)៖ <b>${fmt(balUsd)}</b> (${fmtKHR(balUsd)})`);
    } else {
      lines.push(`✅ អតិថិជនបានទូទាត់ពេញរួចហើយ (មិនបាច់យកប្រាក់)`);
    }
  }

  const fullNote = [driverNote, order.notes].filter(Boolean).join(" • ");
  if (fullNote) {
    lines.push(`📝 ចំណាំ៖ ${escTg(fullNote)}`);
  }
  lines.push(`📞 ទូរស័ព្ទដេប៉ូ៖ ${escTg(info.phone)}`);
  return lines.join("\n");
}

export function formatDriverPickListPlainText(order, options = {}) {
  return formatDriverPickListTelegram(order, options).replace(/<[^>]*>/g, "");
}

export function formatDepotDeliveryTelegram(delivery, order) {
  if (!delivery) return "";
  return formatDriverPickListTelegram(
    {
      ...(order || {}),
      id: delivery.order_id || delivery.delivery_code,
      site_location: delivery.site_location || order?.site_location || "",
      items: (delivery.items || []).map((it) => ({
        ...it,
        qty_ordered: it.qty_sent ?? it.qty_ordered ?? 0,
      })),
    },
    {
      driverName: delivery.driver_name || "",
      vehicleInfo: delivery.vehicle_info || "",
      hidePrices: true,
      showCod: Number(delivery.cod_amount_usd || 0) > 0,
      driverNote: delivery.notes || "",
    },
  );
}

export function formatDepotDailyClosingTelegram({ dateKey, stats, depotSettings = null }) {
  const info = getHeaderInfo(depotSettings);
  const lines = [
    `🏗️ <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — របាយការណ៍បិទបញ្ជីប្រចាំថ្ងៃ</b>`,
    `📅 កាលបរិច្ឆេទ៖ <b>${escTg(dateKey)}</b> (ភ្នំពេញ)`,
    `📞 ទូរស័ព្ទ៖ ${escTg(info.phone)}`,
    `----------------------------------------`,
    `💵 ការលក់ថ្ងៃនេះ៖ <b>${fmt(stats.todaySalesUsd)}</b> (${fmtKHR(stats.todaySalesUsd)})`,
    `🧾 វិក្កយបត្រថ្មីថ្ងៃនេះ៖ <b>${stats.todayOrdersCount}</b>`,
    `💰 ប្រមូលប្រាក់បានថ្ងៃនេះ៖ <b>${fmt(stats.todayCollectedUsd)}</b>`,
    `  • សាច់ប្រាក់៖ ${fmt(stats.todayCashUsd)}`,
    `  • ធនាគារ / KHQR៖ ${fmt(stats.todayBankUsd)}`,
    Number(stats.todayExpensesUsd || 0) > 0
      ? `⛽ ចំណាយដេប៉ូថ្ងៃនេះ៖ <b>-${fmt(stats.todayExpensesUsd)}</b>`
      : null,
    `----------------------------------------`,
    `💳 បំណុលមេជាងមិនទាន់សងសរុប៖ <b>${fmt(stats.totalReceivablesUsd)}</b>`,
    `🚚 វិក្កយបត្រកំពុងរង់ចាំដឹក៖ <b>${stats.pendingDeliveriesCount}</b>`,
    `⚠️ សម្ភារៈស្តុកទាប / អស់ស្តុក៖ <b>${stats.lowOrOutCount} មុខ</b>`,
  ].filter(Boolean);
  return lines.join("\n");
}

/**
 * Generates a crisp high-DPI Khmer Contractor Credit Statement PNG (with embedded ABA/Bakong KHQR
 * for the total balance due!) so the depot owner can send it to a contractor via Telegram/Messenger.
 */
export async function shareOrDownloadContractorStatementImage(
  customer,
  orders = [],
  summary = {},
  depotSettings = null,
) {
  if (!customer || typeof document === "undefined") {
    return { shared: false, downloaded: false };
  }
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const cid = String(customer.id ?? "");
  const custOrders = (orders || [])
    .filter(
      (o) =>
        o.doc_type === "invoice" &&
        o.status !== "voided" &&
        (!cid || String(o.customer_id ?? "") === cid),
    )
    .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

  const visibleOrders = custOrders.slice(0, 14);
  const balanceUsd = round2(Number(summary.balanceDueUsd || 0));
  const accruedInterestUsd = round2(Number(summary.accruedInterestUsd || 0));
  const hasInterest = accruedInterestUsd > 0.009;
  const grandPayableUsd = round2(
    Number(summary.totalPayableWithInterestUsd ?? balanceUsd + accruedInterestUsd),
  );
  const khqrCfg = getEffectiveDepotKhqrConfig(depotSettings);
  const qrAsset =
    grandPayableUsd > 0.009
      ? await buildQrCanvasForInvoice(khqrCfg, {
          amountUsd: grandPayableUsd,
          billNumber: `STMT-${String(customer.id || "DEBT").slice(0, 14)}`,
          customerName: customer.name || "",
          depotPhone: info.phone,
        })
      : null;

  const W = 780;
  const PAD = 34;
  const rowH = 54;
  const showBankLine = Boolean(info.bankAccountText && grandPayableUsd > 0.009);
  const summaryBoxH = hasInterest ? Math.max(qrAsset ? 236 : 228, 228) : qrAsset ? 210 : 156;
  const bottomBlockH = summaryBoxH + 26 + (showBankLine ? 48 : 0);
  const H = 362 + Math.max(1, visibleOrders.length) * rowH + bottomBlockH + 62;

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  // Clean White Paper
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Executive Dark Slate Header + Warm Gold Stripe
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, 118);
  ctx.fillStyle = "#d97706";
  ctx.fillRect(0, 118, W, 5);

  ctx.fillStyle = "#ffffff";
  ctx.font = '800 24px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(info.nameKm, PAD, 46, 445);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = '600 14.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`អាសយដ្ឋាន៖ ${info.address}`, PAD, 75, 445);
  ctx.fillText(`ទូរស័ព្ទ៖ ${info.phone}`, PAD, 100, 445);

  ctx.textAlign = "right";
  ctx.fillStyle = "#fbbf24";
  ctx.font = '800 19px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("តារាងសង្ខេបបំណុលអតិថិជន", W - PAD, 46);
  ctx.fillStyle = "#e2e8f0";
  ctx.font = '600 13.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("សៀវភៅជំពាក់គ្រឿងសំណង់", W - PAD, 74);
  ctx.fillStyle = "#94a3b8";
  ctx.font = '500 13px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(formatKhmerDateTime(new Date().toISOString()), W - PAD, 100);
  ctx.textAlign = "left";

  // Debtor / Contractor Info Card
  let y = 144;
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 110, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = '800 19px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `អតិថិជន / កូនបំណុល៖ ${customer.name || ""}${customer.phone ? `  •  ${customer.phone}` : ""}`,
    PAD + 18,
    y + 34,
    W - PAD * 2 - 36,
  );
  ctx.fillStyle = "#475569";
  ctx.font = '500 15px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `អាសយដ្ឋាន / ការដ្ឋាន៖ ${customer.site_location || "—"}`,
    PAD + 18,
    y + 66,
    W - PAD * 2 - 36,
  );
  const subParts = [
    `ប័ណ្ណសរុប៖ ${summary.ordersCount || custOrders.length}`,
    `នៅជំពាក់៖ ${summary.unpaidCount || 0} ប័ណ្ណ`,
    summary.nextDueDate ? `ថ្ងៃសន្យាសង៖ ${summary.nextDueDate}` : null,
    summary.guarantorName ? `អ្នកធានា៖ ${summary.guarantorName}` : null,
  ].filter(Boolean);
  ctx.fillStyle = "#64748b";
  ctx.font = '600 13.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(subParts.join("  •  "), PAD + 18, y + 94, W - PAD * 2 - 36);

  // Table Header
  y += 132;
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(PAD, y, W - PAD * 2, 40);
  ctx.fillStyle = "#475569";
  ctx.font = '700 14.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("លេខកូដ / បរិយាយ & កាលបរិច្ឆេទ", PAD + 14, y + 26);
  ctx.textAlign = "right";
  ctx.fillText("សរុប", W - PAD - 220, y + 26);
  ctx.fillText("បានបង់", W - PAD - 115, y + 26);
  ctx.fillText("នៅខ្វះ", W - PAD - 14, y + 26);
  ctx.textAlign = "left";
  y += 40;

  if (visibleOrders.length === 0) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = '500 15px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("មិនទាន់មានកំណត់ត្រាវិក្កយបត្រទេ", PAD + 14, y + 32);
    y += rowH;
  } else {
    visibleOrders.forEach((o, idx) => {
      if (idx % 2 === 1) {
        ctx.fillStyle = "#fafafa";
        ctx.fillRect(PAD, y, W - PAD * 2, rowH);
      }
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD, y + rowH);
      ctx.lineTo(W - PAD, y + rowH);
      ctx.stroke();

      const t = round2(Number(o.total_usd || 0));
      const p = round2(Number(o.paid_usd || 0));
      const bal = round2(Math.max(0, t - p));
      const firstItem = (Array.isArray(o.items) ? o.items : [])
        .map((it) => khName(it.name || ""))
        .filter(Boolean)
        .slice(0, 2)
        .join(", ");

      ctx.fillStyle = "#0f172a";
      ctx.font = '700 13.5px "Noto Sans Khmer", ui-monospace, monospace';
      ctx.fillText(
        `${o.id || ""}${firstItem ? ` • ${firstItem}` : ""}`,
        PAD + 14,
        y + 22,
        W - PAD * 2 - 315,
      );
      ctx.fillStyle = "#64748b";
      ctx.font = '500 12.5px "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(
        formatKhmerDateTime(o.created_at || "", false),
        PAD + 14,
        y + 42,
        W - PAD * 2 - 315,
      );

      ctx.textAlign = "right";
      ctx.fillStyle = "#0f172a";
      ctx.font = "700 14.5px system-ui, sans-serif";
      ctx.fillText(fmt(t), W - PAD - 220, y + 32);
      ctx.fillStyle = "#059669";
      ctx.fillText(fmt(p), W - PAD - 115, y + 32);
      ctx.fillStyle = bal > 0.009 ? "#dc2626" : "#64748b";
      ctx.fillText(fmt(bal), W - PAD - 14, y + 32);
      ctx.textAlign = "left";
      y += rowH;
    });
  }

  // Bottom Totals + Accrued Interest + Embedded KHQR
  y += 22;
  const qrSize = qrAsset ? 190 : 0;
  const summaryRightW = qrAsset ? W - PAD * 2 - qrSize - 22 : W - PAD * 2;
  const summaryX = PAD;

  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = grandPayableUsd > 0.009 ? "#fecdd3" : "#bbf7d0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(summaryX, y, summaryRightW, summaryBoxH, 14);
  ctx.fill();
  ctx.stroke();

  const drawRow = (label, val, rowY, color = "#0f172a", bold = false, lblColor = "#475569") => {
    ctx.fillStyle = lblColor;
    ctx.font = `${bold ? "800 16.5px" : "600 14.5px"} "Noto Sans Khmer", system-ui, sans-serif`;
    ctx.fillText(label, summaryX + 18, rowY, summaryRightW - 145);
    ctx.textAlign = "right";
    ctx.fillStyle = color;
    ctx.font = `${bold ? "800 19.5px" : "700 15.5px"} system-ui, sans-serif`;
    ctx.fillText(val, summaryX + summaryRightW - 18, rowY);
    ctx.textAlign = "left";
  };

  let ry = y + 34;
  drawRow("ឥណពន្ធសរុប (ទិញជំពាក់)", fmt(summary.totalBilledUsd || 0), ry);
  ry += 30;
  drawRow("បានទូទាត់សរុប", fmt(summary.totalPaidUsd || 0), ry, "#059669");
  ry += 30;

  if (hasInterest) {
    drawRow("បំណុលប្រាក់ដើមនៅសល់", fmt(balanceUsd), ry, "#0f172a");
    ry += 30;
    drawRow(
      `ការប្រាក់កើតឡើង${summary.interestRuleLabel ? ` (${summary.interestRuleLabel})` : ""}`,
      `+${fmt(accruedInterestUsd)}`,
      ry,
      "#b45309",
      false,
      "#b45309",
    );
    ry += 16;
  } else {
    ry -= 12;
  }

  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(summaryX + 18, ry);
  ctx.lineTo(summaryX + summaryRightW - 18, ry);
  ctx.stroke();
  ry += 32;

  drawRow(
    grandPayableUsd > 0.009
      ? hasInterest
        ? "សរុបត្រូវសង (ដើម + ការប្រាក់)"
        : "នៅជំពាក់សរុប"
      : "ស្ថានភាពគណនី",
    grandPayableUsd > 0.009 ? fmt(grandPayableUsd) : "ទូទាត់រួច ១០០%",
    ry,
    grandPayableUsd > 0.009 ? "#dc2626" : "#059669",
    true,
    grandPayableUsd > 0.009 ? "#991b1b" : "#065f46",
  );
  if (grandPayableUsd > 0.009) {
    ctx.textAlign = "right";
    ctx.fillStyle = "#64748b";
    ctx.font = '600 13.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(`ស្មើនឹង ${fmtKHR(grandPayableUsd, rate)}`, summaryX + summaryRightW - 18, ry + 24);
    ctx.textAlign = "left";
  }

  if (qrAsset) {
    const qrX = W - PAD - qrSize;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(qrX, y, qrSize, summaryBoxH, 14);
    ctx.fill();
    ctx.stroke();
    const imgSide = qrSize - 24;
    const imgTop = y + Math.max(10, Math.floor((summaryBoxH - imgSide - 34) / 2));
    ctx.drawImage(qrAsset.canvas, qrX + 12, imgTop, imgSide, imgSide);
    ctx.textAlign = "center";
    ctx.fillStyle = "#0f172a";
    ctx.font = '800 13px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("ស្កេន KHQR ដើម្បីទូទាត់", qrX + qrSize / 2, y + summaryBoxH - 16);
    ctx.textAlign = "left";
  }

  if (showBankLine) {
    const by = y + summaryBoxH + 14;
    ctx.fillStyle = "#f8fafc";
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(PAD, by, W - PAD * 2, 38, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 14px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(`គណនីធនាគារ៖ ${info.bankAccountText}`, PAD + 14, by + 24, W - PAD * 2 - 28);
  }

  // Footer
  ctx.fillStyle = "#94a3b8";
  ctx.font = '600 13.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.fillText(`${info.nameKm} • ទូរស័ព្ទ៖ ${info.phone} • ${info.footer}`, W / 2, H - 22);
  ctx.textAlign = "left";

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return { shared: false, downloaded: false };
  const safeName = String(customer.name || "customer")
    .replace(/[^a-zA-Z0-9\u1780-\u17FF_-]+/g, "-")
    .slice(0, 32);
  const fileName = `statement-${safeName}.png`;

  try {
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `${info.nameKm} — តារាងបំណុល (${customer.name})`,
        text: `តារាងសង្ខេបបំណុល ${customer.name} — សរុបត្រូវសង ${fmt(grandPayableUsd)}`,
        files: [file],
      });
      return { shared: true, downloaded: false };
    }
  } catch (err) {
    if (err?.name === "AbortError") return { shared: false, downloaded: false };
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { shared: false, downloaded: true };
}

/**
 * Prints an Executive A4 Financial Profit & Loss Report for Sokleang Depot.
 */
export function printDepotFinancialReport({
  periodLabel = "",
  analytics = {},
  stockStats = {},
  depotSettings = null,
} = {}) {
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const fmtSigned = (v) => {
    const n = Number(v || 0);
    return n < 0 ? `-${fmt(Math.abs(n))}` : fmt(n);
  };

  const topMatRows = (analytics.topMaterials || [])
    .map(
      (m, i) => `
      <tr>
        <td class="center">${i + 1}</td>
        <td><strong>${escapePrintHtml(m.name)}</strong></td>
        <td class="num">${round2(m.baseQty ?? m.qty ?? 0)} ${escapePrintHtml(m.baseUnit || m.unit || "")}</td>
        <td class="num"><strong>${fmt(m.revenueUsd)}</strong></td>
        <td class="num" style="color:${Number(m.profitUsd || 0) < 0 ? "#b91c1c" : "#047857"}">${fmtSigned(m.profitUsd || 0)}</td>
      </tr>`,
    )
    .join("");

  const topCustRows = (analytics.topCustomers || [])
    .map(
      (c, i) => `
      <tr>
        <td class="center">${i + 1}</td>
        <td><strong>${escapePrintHtml(c.name)}</strong>${c.phone ? ` <span class="sub">(${escapePrintHtml(c.phone)})</span>` : ""}</td>
        <td class="center">${c.ordersCount ?? c.orders ?? 0}</td>
        <td class="num"><strong>${fmt(c.billedUsd ?? c.salesUsd ?? 0)}</strong></td>
        <td class="num" style="color:${Number(c.unpaidUsd ?? c.dueUsd ?? 0) > 0 ? "#b91c1c" : "#047857"}">${fmt(c.unpaidUsd ?? c.dueUsd ?? 0)}</td>
      </tr>`,
    )
    .join("");

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">${escapePrintHtml(info.nameKm)}</div>
          <div class="sub">${escapePrintHtml(info.nameEn)} • ${escapePrintHtml(info.address)}</div>
          <div class="sub">📞 ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">របាយការណ៍ហិរញ្ញវត្ថុ & ចំណេញ-ខាត (P&amp;L)</div>
          <div class="doc-code">${escapePrintHtml(periodLabel || "All Time")}</div>
          <div class="sub" style="text-align:right">${escapePrintHtml(formatCambodiaDateTime(new Date().toISOString(), "en"))}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div><strong>វិក្កយបត្រលក់៖</strong> ${analytics.invoicesCount || 0} វិក្កយបត្រ</div>
          <div><strong>ប្រាក់ប្រមូលបានសរុប៖</strong> ${fmt(analytics.collectedUsd || 0)} (សាច់ប្រាក់ ${fmt(analytics.cashUsd || 0)} • ធនាគារ ${fmt(analytics.bankUsd || 0)})</div>
        </div>
        <div>
          <div><strong>តម្លៃស្តុកក្នុងដេប៉ូ (ថ្លៃដើម)៖</strong> ${fmt(stockStats.stockCostValue || 0)} (${stockStats.materialsCount || 0} មុខ)</div>
          <div><strong>បំណុលមេជាងមិនទាន់សង៖</strong> ${fmt(stockStats.totalReceivablesUsd || 0)} • <strong>ជំពាក់រោងចក្រ៖</strong> ${fmt(stockStats.totalSupplierPayable || 0)}</div>
        </div>
      </div>

      <h3 style="margin:12px 0 4px;font-size:12.5px">១. តារាងចំណេញ-ខាត (Profit &amp; Loss Statement)</h3>
      <table>
        <thead>
          <tr>
            <th>បរិយាយ (Line Item)</th>
            <th class="num">ទឹកប្រាក់ ($ USD)</th>
            <th class="num">គិតជារៀល (KHR)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>ការលក់សរុប (Total Sales Revenue)</strong></td>
            <td class="num"><strong>${fmt(analytics.salesUsd || 0)}</strong></td>
            <td class="num">${fmtKHR(analytics.salesUsd || 0, rate)}</td>
          </tr>
          <tr>
            <td>ដក៖ ថ្លៃដើមទំនិញលក់ (Cost of Goods Sold)</td>
            <td class="num">-${fmt(analytics.costUsd || 0)}</td>
            <td class="num">-${fmtKHR(analytics.costUsd || 0, rate)}</td>
          </tr>
          <tr style="background:#f8fafc">
            <td><strong>ចំណេញដុល (Gross Profit • Margin ${analytics.grossMarginPct || 0}%)</strong></td>
            <td class="num" style="font-weight:800;color:${(analytics.grossProfitUsd || 0) < 0 ? "#b91c1c" : "#047857"}">${fmtSigned(analytics.grossProfitUsd || 0)}</td>
            <td class="num">${fmtKHR(Math.abs(analytics.grossProfitUsd || 0), rate)}</td>
          </tr>
          <tr>
            <td>ដក៖ ចំណាយប្រតិបត្តិការដេប៉ូ (Operating Expenses: Fuel, Labor, Truck)</td>
            <td class="num" style="color:#b91c1c">-${fmt(analytics.expensesUsd || 0)}</td>
            <td class="num">-${fmtKHR(analytics.expensesUsd || 0, rate)}</td>
          </tr>
          <tr style="background:#f1f5f9">
            <td><strong>ចំណេញសុទ្ធ (NET PROFIT)</strong></td>
            <td class="num" style="font-size:13px;font-weight:800;color:${(analytics.netProfitUsd || 0) < 0 ? "#b91c1c" : "#047857"}">${fmtSigned(analytics.netProfitUsd || 0)}</td>
            <td class="num" style="font-weight:700">${(analytics.netProfitUsd || 0) < 0 ? "-" : ""}${fmtKHR(Math.abs(analytics.netProfitUsd || 0), rate)}</td>
          </tr>
        </tbody>
      </table>

      ${
        topMatRows
          ? `<h3 style="margin:14px 0 4px;font-size:12.5px">២. សម្ភារៈលក់ដាច់ជាងគេ (Top Selling Materials)</h3>
             <table>
               <thead><tr><th class="center" style="width:28px">#</th><th>ឈ្មោះសម្ភារៈ</th><th class="num">បរិមាណ</th><th class="num">ចំណូលលក់</th><th class="num">ចំណេញដុល</th></tr></thead>
               <tbody>${topMatRows}</tbody>
             </table>`
          : ""
      }

      ${
        topCustRows
          ? `<h3 style="margin:14px 0 4px;font-size:12.5px">៣. មេជាង / អតិថិជនទិញច្រើនជាងគេ (Top Contractors)</h3>
             <table>
               <thead><tr><th class="center" style="width:28px">#</th><th>ឈ្មោះមេជាង / អតិថិជន</th><th class="center">វិក្កយបត្រ</th><th class="num">ទិញសរុប</th><th class="num">នៅជំពាក់</th></tr></thead>
               <tbody>${topCustRows}</tbody>
             </table>`
          : ""
      }

      <div class="sigs">
        <div><div class="sig-line">អ្នករៀបចំរបាយការណ៍</div></div>
        <div><div class="sig-line">គណនេយ្យ</div></div>
        <div><div class="sig-line">ម្ចាស់ដេប៉ូ (${escapePrintHtml(info.nameEn)})</div></div>
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 8mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
    docTitle: `របាយការណ៍ហិរញ្ញវត្ថុ-${periodLabel || "ដេប៉ូ"}`,
  });
}

/**
 * Prints an A5 Khmer Material Return / Credit Note Slip for Sokleang Depot.
 */
export function printDepotReturnSlip({
  order,
  plan,
  refundMethod = "cash",
  reason = "",
  depotSettings = null,
} = {}) {
  if (!order || !plan?.returnedLines?.length) return;
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();

  const rowsHtml = plan.returnedLines
    .map(
      (l, i) => `
      <tr>
        <td class="center">${i + 1}</td>
        <td>
          <strong>${escapePrintHtml(khName(l.name))}</strong>
          ${l.spec ? `<div class="sub">${escapePrintHtml(l.spec)}</div>` : ""}
        </td>
        <td class="num"><strong>${l.qty_returned} ${escapePrintHtml(khUnit(l.sale_unit))}</strong></td>
        <td class="num">${fmt(l.unit_price_usd)}</td>
        <td class="num"><strong>-${fmt(l.credit_usd)}</strong></td>
      </tr>`,
    )
    .join("");

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">${escapePrintHtml(info.nameKm)}</div>
          <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">ប័ណ្ណសងទំនិញចូលឃ្លាំង</div>
          <div class="doc-code">យោងវិក្កយបត្រ៖ #${escapePrintHtml(order.id)}</div>
          <div class="sub" style="text-align:right">កាលបរិច្ឆេទ៖ ${escapePrintHtml(formatKhmerDateTime(new Date().toISOString()))}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div><strong>អតិថិជន / មេជាង៖</strong> ${escapePrintHtml(order.customer_name || "អតិថិជនទូទៅ")}</div>
          ${order.customer_phone ? `<div><strong>ទូរស័ព្ទ៖</strong> ${escapePrintHtml(order.customer_phone)}</div>` : ""}
        </div>
        <div>
          ${order.site_location ? `<div><strong>ទីតាំង / ការដ្ឋាន៖</strong> ${escapePrintHtml(order.site_location)}</div>` : ""}
          ${reason ? `<div><strong>មូលហេតុ៖</strong> ${escapePrintHtml(reason)}</div>` : ""}
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="center" style="width:28px">ល.រ</th>
            <th>ឈ្មោះសម្ភារៈសងចូលឃ្លាំង</th>
            <th class="num">ចំនួនសង</th>
            <th class="num">តម្លៃរាយ</th>
            <th class="num">ទឹកប្រាក់កាត់ / សង</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div class="totals">
        <div class="t-row bold">
          <span>តម្លៃទំនិញសងសរុប</span>
          <span>-${fmt(plan.totalCreditUsd)}</span>
        </div>
        <div class="t-row">
          <span>គិតជារៀល</span>
          <span>-${fmtKHR(plan.totalCreditUsd, rate)}</span>
        </div>
        ${
          plan.debtReducedUsd > 0.009
            ? `<div class="t-row"><span>កាត់បំណុលវិក្កយបត្រ</span><span>-${fmt(plan.debtReducedUsd)}</span></div>`
            : ""
        }
        ${
          plan.cashRefundUsd > 0.009
            ? `<div class="t-row" style="color:#047857;font-weight:700"><span>សងប្រាក់វិញ (${refundMethod === "bank" ? "ABA / KHQR" : "សាច់ប្រាក់"})</span><span>${fmt(plan.cashRefundUsd)}</span></div>`
            : ""
        }
        <div class="t-row due">
          <span>បំណុលវិក្កយបត្រនៅសល់</span>
          <span>${fmt(plan.nextBalanceDueUsd)}</span>
        </div>
      </div>

      <div class="sigs">
        <div><div class="sig-line">អ្នកទទួលទំនិញចូលឃ្លាំង</div></div>
        <div><div class="sig-line">អ្នកត្រួតពិនិត្យ</div></div>
        <div><div class="sig-line">អតិថិជន / មេជាង</div></div>
      </div>
      <div class="foot-note">${escapePrintHtml(info.footer)}</div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A5 portrait; margin: 6mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
    docTitle: `ប័ណ្ណសងទំនិញ-${order.id}`,
  });
}

function getTierPrice(mat, tier = "retail") {
  if (tier === "contractor") {
    return Number(mat.contractor_price_usd ?? mat.retail_price_usd ?? 0);
  }
  return Number(mat.retail_price_usd ?? 0);
}

function formatSectionsBrief(mat, tier = "retail") {
  const secs = Array.isArray(mat.price_sections) ? mat.price_sections : [];
  if (!secs.length) {
    if (mat.bulk_unit && Number(mat.bulk_price_usd || 0) > 0) {
      return `1 ${mat.bulk_unit}: ${fmt(mat.bulk_price_usd)}`;
    }
    return "";
  }
  return secs
    .slice(0, 4)
    .map((s) => {
      const p = tier === "contractor" ? Number(s.contractor_usd ?? s.retail_usd ?? 0) : Number(s.retail_usd ?? 0);
      return `${s.label}: ${fmt(p)}`;
    })
    .join("  •  ");
}

/**
 * Formats a clean Khmer text Daily Price List for Sokleang Depot to copy/paste into Telegram or Messenger.
 */
export function formatDepotPriceListText({
  materials = [],
  tier = "retail",
  showSections = true,
  depotSettings = null,
} = {}) {
  const info = getHeaderInfo(depotSettings);
  const tierLabel = tier === "contractor" ? "តម្លៃមេជាង (Contractor)" : "តម្លៃលក់រាយ (Retail)";
  const dateStr = formatCambodiaDateTime(new Date().toISOString(), "en");
  const grouped = new Map();
  for (const m of materials) {
    const cat = m.category || "ទូទៅ";
    if (!grouped.has(cat)) grouped.set(cat, []);
    grouped.get(cat).push(m);
  }

  const lines = [
    `🏗️ ${info.nameKm} (${info.nameEn})`,
    `📋 តារាងតម្លៃសម្ភារៈសំណង់ — ${tierLabel}`,
    `📅 ${dateStr} • 📞 ${info.phone}`,
    `----------------------------------------`,
  ];

  for (const [cat, list] of grouped.entries()) {
    lines.push(`\n▸ ${cat}`);
    list.forEach((m) => {
      const price = getTierPrice(m, tier);
      const specTxt = m.spec ? ` (${m.spec})` : "";
      lines.push(`• ${m.name}${specTxt}: ${fmt(price)} / ${m.base_unit} (${fmtKHR(price)})`);
      if (showSections) {
        const secTxt = formatSectionsBrief(m, tier);
        if (secTxt) lines.push(`   ↳ ${secTxt}`);
      }
    });
  }

  lines.push(`\n📞 ទំនាក់ទំនងកម្ម៉ង់៖ ${info.phone} (${info.address})`);
  return lines.join("\n");
}

/**
 * Prints an Executive A4 Daily Price List Sheet for Sokleang Depot (Retail or Contractor tier).
 */
export function printDepotPriceList({
  materials = [],
  tier = "retail",
  showSections = true,
  showStock = false,
  depotSettings = null,
} = {}) {
  if (!materials.length) return;
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const tierTitle =
    tier === "contractor"
      ? "តារាងតម្លៃសម្ភារៈសំណង់ (តម្លៃមេជាង)"
      : "តារាងតម្លៃសម្ភារៈសំណង់ (តម្លៃលក់រាយ)";

  const grouped = new Map();
  for (const m of materials) {
    const cat = m.category || "ទូទៅ";
    if (!grouped.has(cat)) grouped.set(cat, []);
    grouped.get(cat).push(m);
  }

  let sectionsHtml = "";
  for (const [cat, list] of grouped.entries()) {
    const rows = list
      .map((m, idx) => {
        const price = getTierPrice(m, tier);
        const secBrief = showSections ? formatSectionsBrief(m, tier) : "";
        return `
          <tr>
            <td class="center" style="width:26px">${idx + 1}</td>
            <td>
              <strong>${escapePrintHtml(khName(m.name))}</strong>
              ${m.spec || m.brand ? `<span class="sub"> (${escapePrintHtml([m.spec, m.brand].filter(Boolean).join(" • "))})</span>` : ""}
              ${secBrief ? `<div class="sub" style="margin-top:2px">${escapePrintHtml(secBrief)}</div>` : ""}
            </td>
            <td class="center">${escapePrintHtml(khUnit(m.base_unit || ""))}</td>
            <td class="num"><strong>${fmt(price)}</strong></td>
            <td class="num">${fmtKHR(price, rate)}</td>
            ${showStock ? `<td class="num">${m.stock_qty ?? 0} ${escapePrintHtml(khUnit(m.base_unit || ""))}</td>` : ""}
          </tr>`;
      })
      .join("");

    sectionsHtml += `
      <h3 style="margin:11px 0 4px;font-size:12px;color:#0f172a;border-left:3px solid #d97706;padding-left:6px">
        ${escapePrintHtml(cat)} (${list.length} មុខ)
      </h3>
      <table>
        <thead>
          <tr>
            <th class="center">ល.រ</th>
            <th>ឈ្មោះសម្ភារៈ & ខ្នាត</th>
            <th class="center">ឯកតា</th>
            <th class="num">តម្លៃ (USD)</th>
            <th class="num">តម្លៃ (រៀល)</th>
            ${showStock ? `<th class="num">ស្តុក</th>` : ""}
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">${escapePrintHtml(info.nameKm)}</div>
          <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">${tierTitle}</div>
          <div class="sub" style="text-align:right">កាលបរិច្ឆេទ៖ ${escapePrintHtml(formatKhmerDateTime(new Date().toISOString()))}</div>
          <div class="sub" style="text-align:right">សម្ភារៈសរុប ${materials.length} មុខ</div>
        </div>
      </div>
      ${sectionsHtml}
      <div class="foot-note">តម្លៃអាចប្រែប្រួលតាមទីផ្សារ • សូមទំនាក់ទំនង ${escapePrintHtml(info.phone)} មុនកម្ម៉ង់ឡានធំ — ${escapePrintHtml(info.nameKm)}</div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 8mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
    docTitle: `តារាងតម្លៃ-${tier === "contractor" ? "មេជាង" : "លក់រាយ"}`,
  });
}

/**
 * Generates a crisp high-DPI Khmer Daily Price List PNG image for Sokleang Depot
 * and shares via mobile Share Sheet or downloads on desktop.
 */
export async function shareOrDownloadDepotPriceListImage({
  materials = [],
  tier = "retail",
  showSections = true,
  depotSettings = null,
} = {}) {
  if (!materials.length || typeof document === "undefined") {
    return { shared: false, downloaded: false };
  }
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const visible = materials.slice(0, 32);
  const tierLabel = tier === "contractor" ? "តម្លៃមេជាង" : "តម្លៃលក់រាយ";

  const W = 820;
  const PAD = 32;
  const rowHeights = visible.map((m) => (showSections && formatSectionsBrief(m, tier) ? 62 : 44));
  const bodyH = rowHeights.reduce((a, b) => a + b, 0);
  const H = 190 + bodyH + 74;

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, 114);
  ctx.fillStyle = "#d97706";
  ctx.fillRect(0, 114, W, 5);

  ctx.fillStyle = "#ffffff";
  ctx.font = '800 24px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(info.nameKm, PAD, 46, 460);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = '600 14px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`អាសយដ្ឋាន៖ ${info.address}`, PAD, 74, 460);
  ctx.fillText(`ទូរស័ព្ទ៖ ${info.phone}`, PAD, 98, 460);

  ctx.textAlign = "right";
  ctx.fillStyle = "#fbbf24";
  ctx.font = '800 18px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("តារាងតម្លៃសម្ភារៈសំណង់", W - PAD, 46);
  ctx.fillStyle = "#ffffff";
  ctx.font = '700 14px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(tierLabel, W - PAD, 74);
  ctx.fillStyle = "#94a3b8";
  ctx.font = '500 13px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(formatKhmerDateTime(new Date().toISOString()), W - PAD, 98);
  ctx.textAlign = "left";

  // Table Header
  let y = 136;
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(PAD, y, W - PAD * 2, 40);
  ctx.fillStyle = "#475569";
  ctx.font = '700 14px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("ឈ្មោះសម្ភារៈ & លក្ខណៈ", PAD + 14, y + 26);
  ctx.textAlign = "right";
  ctx.fillText("ឯកតា", W - PAD - 205, y + 26);
  ctx.fillText("តម្លៃ USD", W - PAD - 108, y + 26);
  ctx.fillText("គិតជារៀល", W - PAD - 14, y + 26);
  ctx.textAlign = "left";
  y += 40;

  visible.forEach((m, idx) => {
    const rH = rowHeights[idx];
    if (idx % 2 === 1) {
      ctx.fillStyle = "#fafafa";
      ctx.fillRect(PAD, y, W - PAD * 2, rH);
    }
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, y + rH);
    ctx.lineTo(W - PAD, y + rH);
    ctx.stroke();

    const price = getTierPrice(m, tier);
    const secBrief = showSections ? formatSectionsBrief(m, tier) : "";
    const title = `${idx + 1}. ${khName(m.name)}${m.spec ? ` (${m.spec})` : ""}`;

    ctx.fillStyle = "#0f172a";
    ctx.font = '700 15px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(title, PAD + 14, y + 26, W - PAD * 2 - 275);

    if (secBrief) {
      ctx.fillStyle = "#64748b";
      ctx.font = '500 12px "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(secBrief, PAD + 14, y + 48, W - PAD * 2 - 275);
    }

    ctx.textAlign = "right";
    ctx.fillStyle = "#475569";
    ctx.font = '600 13.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(khUnit(m.base_unit || ""), W - PAD - 205, y + 27);

    ctx.fillStyle = "#0f172a";
    ctx.font = "800 15.5px system-ui, sans-serif";
    ctx.fillText(fmt(price), W - PAD - 108, y + 27);

    ctx.fillStyle = "#64748b";
    ctx.font = '600 13px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(fmtKHR(price, rate), W - PAD - 14, y + 27);
    ctx.textAlign = "left";
    y += rH;
  });

  ctx.fillStyle = "#64748b";
  ctx.font = '600 13px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.textAlign = "center";
  const moreTxt =
    materials.length > visible.length
      ? ` (បង្ហាញ ${visible.length}/${materials.length} មុខ — ប្រើបោះពុម្ព A4 សម្រាប់បញ្ជីពេញ)`
      : "";
  ctx.fillText(
    `${info.nameKm} • ទូរស័ព្ទ៖ ${info.phone}${moreTxt}`,
    W / 2,
    H - 26,
  );
  ctx.textAlign = "left";

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return { shared: false, downloaded: false };
  const fileName = `sokleang-depot-pricelist-${tier}-${new Date().toISOString().slice(0, 10)}.png`;

  try {
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `${info.nameEn} — Price List`,
        text: `តារាងតម្លៃសម្ភារៈ ${info.nameKm} (${tierLabel})`,
        files: [file],
      });
      return { shared: true, downloaded: false };
    }
  } catch (err) {
    if (err?.name === "AbortError") return { shared: false, downloaded: false };
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { shared: false, downloaded: true };
}


/**
 * Polite Khmer Debt Reminder Message ready to copy/paste into Messenger, Telegram, or SMS.
 */
export function formatKhmerCreditReminderText(account, depotSettings = null) {
  if (!account) return "";
  const info = getHeaderInfo(depotSettings);
  const bal = round2(Number(account.balanceDueUsd || 0));
  const rate = getRuntimeExchangeRate();
  const lines = [
    `ជម្រាបសួរ បង/ពូ ${account.name} 🙏`,
    `នេះគឺជាសារជូនដំណឹងតារាងសមតុល្យបំណុលពី ${info.nameKm} (${info.phone})៖`,
    `• ទិញជំពាក់សរុប (Debit)៖ ${fmt(account.totalDebitUsd)}`,
    `• បានទូទាត់សរុប (Credit)៖ ${fmt(account.totalCreditPaidUsd)}`,
    `• នៅជំពាក់សរុប (Balance)៖ ${fmt(bal)} (${fmtKHR(bal, rate)})`,
    account.accruedInterestUsd > 0.009
      ? `• ការប្រាក់តាមកិច្ចព្រមព្រៀង៖ ${fmt(account.accruedInterestUsd)} (សរុបរួម៖ ${fmt(account.totalPayableWithInterestUsd)})`
      : null,
    account.nextDueDate ? `• ថ្ងៃសន្យាទូទាត់៖ ${account.nextDueDate}` : null,
    info.bankAccountText ? `• គណនីធនាគារ៖ ${info.bankAccountText}` : null,
    `សូមអរគុណច្រើនសម្រាប់ការគាំទ្រដេប៉ូយើងខ្ញុំ! អាចវេរតាម ABA/KHQR ឬមកទូទាត់ផ្ទាល់នៅដេប៉ូបាន។`,
  ].filter(Boolean);
  return lines.join("\n");
}

/**
 * Prints an Official A4 Cambodian Running Debit / Credit Statement (តារាង ឥណពន្ធ-ឥណទាន និងសមតុល្យ)
 * showing every credit purchase (+Debit), every payment (-Credit), and exact running balance across 1–5+ years.
 */
export function printDepotRunningCreditLedger(account, depotSettings = null) {
  if (!account) return;
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const accruedInterestUsd = round2(Number(account.accruedInterestUsd || 0));
  const hasInterest = accruedInterestUsd > 0.009;
  const totalPayable = round2(
    Number(account.totalPayableWithInterestUsd ?? Number(account.balanceDueUsd || 0) + accruedInterestUsd),
  );
  const intRule = formatKhmerInterestRule(account);

  const rowsHtml = (account.ledgerEntries || [])
    .map(
      (ev, i) => `
      <tr>
        <td class="center">${i + 1}</td>
        <td style="white-space:nowrap">${escapePrintHtml(formatKhmerDateTime(ev.at, false) || String(ev.at || "").slice(0, 10))}</td>
        <td style="font-family:ui-monospace,monospace;font-size:10px">${escapePrintHtml(ev.refCode || "")}</td>
        <td>${escapePrintHtml(khName(ev.description || ""))}</td>
        <td class="num" style="color:${ev.debitUsd > 0 ? "#0f172a" : "#94a3b8"}">${ev.debitUsd > 0 ? fmt(ev.debitUsd) : "—"}</td>
        <td class="num" style="color:${ev.creditUsd > 0 ? "#047857" : "#94a3b8"}">${ev.creditUsd > 0 ? fmt(ev.creditUsd) : "—"}</td>
        <td class="num"><strong>${fmt(ev.runningBalanceUsd)}</strong></td>
      </tr>`,
    )
    .join("");

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">${escapePrintHtml(info.nameKm)}</div>
          <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">តារាងសៀវភៅបំណុល (ឥណពន្ធ / ឥណទាន)</div>
          <div class="sub" style="text-align:right">កាលបរិច្ឆេទ៖ ${escapePrintHtml(formatKhmerDateTime(new Date().toISOString()))}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div><strong>អតិថិជន / កូនបំណុល៖</strong> ${escapePrintHtml(account.name)}</div>
          ${account.phone ? `<div><strong>ទូរស័ព្ទ៖</strong> ${escapePrintHtml(account.phone)}</div>` : ""}
          ${account.siteLocation ? `<div><strong>អាសយដ្ឋាន / ការដ្ឋាន៖</strong> ${escapePrintHtml(account.siteLocation)}</div>` : ""}
        </div>
        <div>
          ${account.guarantorName ? `<div><strong>អ្នកធានា៖</strong> ${escapePrintHtml(account.guarantorName)} ${account.guarantorPhone ? `(${escapePrintHtml(account.guarantorPhone)})` : ""}</div>` : ""}
          ${account.nextDueDate ? `<div><strong>ថ្ងៃសន្យាទូទាត់៖</strong> ${escapePrintHtml(account.nextDueDate)}</div>` : ""}
          ${account.oldestUnpaidDate ? `<div><strong>បំណុលចាស់បំផុតតាំងពី៖</strong> ${escapePrintHtml(account.oldestUnpaidDate)}</div>` : ""}
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="center" style="width:24px">ល.រ</th>
            <th>កាលបរិច្ឆេទ</th>
            <th>លេខកូដ</th>
            <th>បរិយាយ (ទំនិញ / ការសងប្រាក់)</th>
            <th class="num">ឥណពន្ធ (ទិញ +)</th>
            <th class="num">ឥណទាន (សង −)</th>
            <th class="num">សមតុល្យនៅសល់</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || `<tr><td colspan="7" class="center">មិនទាន់មានប្រតិបត្តិការទេ</td></tr>`}
        </tbody>
      </table>

      <div class="totals">
        <div class="t-row"><span>ឥណពន្ធសរុប (ទិញជំពាក់)</span><span>${fmt(account.totalDebitUsd)}</span></div>
        <div class="t-row" style="color:#047857"><span>ឥណទានសរុប (បានទូទាត់)</span><span>-${fmt(account.totalCreditPaidUsd)}</span></div>
        <div class="t-row"><span>បំណុលប្រាក់ដើមនៅសល់</span><span>${fmt(account.balanceDueUsd)}</span></div>
        ${
          hasInterest
            ? `<div class="t-row" style="color:#b45309;font-weight:700"><span>ការប្រាក់កើតឡើង${intRule ? ` (${escapePrintHtml(intRule)})` : ""}</span><span>+${fmt(accruedInterestUsd)}</span></div>`
            : ""
        }
        <div class="t-row due">
          <span>${hasInterest ? "សរុបត្រូវសង (ដើម + ការប្រាក់)" : "សមតុល្យនៅជំពាក់សរុប"}</span>
          <span>${fmt(totalPayable)}</span>
        </div>
        <div class="t-row">
          <span>គិតជារៀល</span>
          <strong>${fmtKHR(totalPayable, rate)}</strong>
        </div>
      </div>

      <div class="sigs">
        <div><div class="sig-line">ស្នាមមេដៃ / ហត្ថលេខា កូនបំណុល</div></div>
        <div><div class="sig-line">អ្នកធានា / សាក្សី</div></div>
        <div><div class="sig-line">ម្ចាស់ដេប៉ូ (${escapePrintHtml(info.nameKm)})</div></div>
      </div>
      <div class="foot-note">${escapePrintHtml(info.footer)}</div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 8mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
    docTitle: `សៀវភៅបំណុល-${account.name || ""}`,
  });
}

/**
 * Prints a Formal Cambodian Debt Acknowledgment / Repayment Agreement (លិខិតទទួលស្គាល់បំណុល)
 * tailored for long-term 1–5 year construction material credits, with thumbprint boxes & accrued interest.
 */
export function printDepotDebtAgreement(account, depotSettings = null) {
  if (!account) return;
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const principalUsd = round2(Number(account.balanceDueUsd || 0));
  const accruedInterestUsd = round2(Number(account.accruedInterestUsd || 0));
  const hasInterest = accruedInterestUsd > 0.009;
  const bal = round2(Number(account.totalPayableWithInterestUsd ?? principalUsd + accruedInterestUsd));
  const intRule = formatKhmerInterestRule(account);
  const todayKh = formatKhmerDateTime(new Date().toISOString(), false);

  const unpaidRows = (account.unpaidOrders || [])
    .map(
      (o, i) => `
      <tr>
        <td class="center">${i + 1}</td>
        <td>${escapePrintHtml(formatKhmerDateTime(o.created_at, false) || String(o.created_at || "").slice(0, 10))}</td>
        <td style="font-family:ui-monospace,monospace">${escapePrintHtml(o.id)}</td>
        <td>${escapePrintHtml((o.items || []).map((it) => khName(it.name)).filter(Boolean).join(", ").slice(0, 90))}</td>
        <td class="num"><strong>${fmt(Math.max(0, Number(o.total_usd || 0) - Number(o.paid_usd || 0)))}</strong></td>
      </tr>`,
    )
    .join("");

  const html = `
    <div class="doc">
      <div style="text-align:center;margin-bottom:12px">
        <div style="font-size:13.5px;font-weight:800">ព្រះរាជាណាចក្រកម្ពុជា</div>
        <div style="font-size:11.5px;font-weight:700;margin-bottom:8px">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
        <div style="font-size:16px;font-weight:800;border-top:2px solid #0f172a;border-bottom:2px solid #0f172a;padding:6px 0;margin:4px 0">
          លិខិតទទួលស្គាល់បំណុលទិញគ្រឿងសំណង់
        </div>
        <div class="sub">${escapePrintHtml(info.nameKm)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
      </div>

      <div style="font-size:11.5px;line-height:1.75;margin-bottom:10px">
        <p style="margin:4px 0">
          ខ្ញុំបាទ / នាងខ្ញុំ ឈ្មោះ <strong>${escapePrintHtml(account.name)}</strong>
          លេខទូរស័ព្ទ <strong>${escapePrintHtml(account.phone || "................................")}</strong>
          អាសយដ្ឋាន <strong>${escapePrintHtml(account.siteLocation || "................................................................")}</strong>
        </p>
        <p style="margin:4px 0">
          សូមទទួលស្គាល់ដោយស្ម័គ្រចិត្តថា ពិតជាបានទិញជំពាក់សម្ភារៈសំណង់ពី <strong>${escapePrintHtml(info.nameKm)}</strong>
          (${escapePrintHtml(info.address)} • ទូរស័ព្ទ ${escapePrintHtml(info.phone)}) នូវទឹកប្រាក់នៅជំពាក់សរុបចំនួន៖
        </p>
        <div style="margin:8px 0;padding:10px 12px;border:1.5px solid #0f172a;border-radius:6px;background:#f8fafc;text-align:center">
          <div style="font-size:15px;font-weight:800;color:#b91c1c">${fmt(bal)}  (ស្មើនឹង ${fmtKHR(bal, rate)})</div>
          ${
            hasInterest
              ? `<div style="font-size:10.5px;color:#475569;margin-top:3px">
                   រួមមាន៖ ប្រាក់ដើមនៅជំពាក់ <strong>${fmt(principalUsd)}</strong> + ការប្រាក់កើតឡើង${intRule ? ` (${escapePrintHtml(intRule)})` : ""} <strong>+${fmt(accruedInterestUsd)}</strong>
                 </div>`
              : ""
          }
        </div>
        <p style="margin:4px 0">
          ខ្ញុំបាទ / នាងខ្ញុំ សូមសន្យាថានឹងទូទាត់ប្រាក់ជំពាក់ខាងលើជូនម្ចាស់ដេប៉ូគ្រប់ចំនួនវិញត្រឹមថ្ងៃទី
          <strong>${escapePrintHtml(account.nextDueDate || "........ / ........ / 20........")}</strong>
          ${account.repaymentNote ? ` (${escapePrintHtml(account.repaymentNote)})` : ""}។
          ${
            account.guarantorName
              ? ` ដោយមានអ្នកធានាឈ្មោះ <strong>${escapePrintHtml(account.guarantorName)}</strong> (${escapePrintHtml(account.guarantorPhone || "—")}) ទទួលខុសត្រូវរួមគ្នា។`
              : ""
          }
          ដើម្បីជាសក្ខីភាព ខ្ញុំបាទ/នាងខ្ញុំ សូមផ្តិតស្នាមមេដៃស្តាំខាងក្រោមទុកជាភស្តុតាងចំពោះមុខច្បាប់។
        </p>
      </div>

      ${
        unpaidRows
          ? `<div style="font-size:11px;font-weight:800;margin-bottom:4px">បញ្ជីវិក្កយបត្រ / បំណុលដែលនៅជំពាក់៖</div>
             <table>
               <thead><tr><th class="center">ល.រ</th><th>កាលបរិច្ឆេទ</th><th>លេខកូដ</th><th>បរិយាយសម្ភារៈ</th><th class="num">នៅខ្វះ</th></tr></thead>
               <tbody>${unpaidRows}</tbody>
             </table>`
          : ""
      }

      <div style="text-align:right;margin-top:12px;font-size:11px">
        ធ្វើនៅខេត្តព្រៃវែង ${escapePrintHtml(todayKh)}
      </div>

      <div class="sigs" style="margin-top:14px">
        <div>
          <div style="font-weight:700;margin-bottom:4px">ស្នាមមេដៃស្តាំ កូនបំណុល</div>
          <div style="width:70px;height:78px;border:1px dashed #64748b;margin:0 auto 6px;border-radius:6px"></div>
          <div>${escapePrintHtml(account.name)}</div>
        </div>
        <div>
          <div style="font-weight:700;margin-bottom:4px">ស្នាមមេដៃស្តាំ អ្នកធានា / សាក្សី</div>
          <div style="width:70px;height:78px;border:1px dashed #64748b;margin:0 auto 6px;border-radius:6px"></div>
          <div>${escapePrintHtml(account.guarantorName || "........................")}</div>
        </div>
        <div>
          <div style="font-weight:700;margin-bottom:4px">ម្ចាស់ដេប៉ូ (ម្ចាស់បំណុល)</div>
          <div style="width:70px;height:78px;border:1px dashed #64748b;margin:0 auto 6px;border-radius:6px"></div>
          <div>${escapePrintHtml(info.nameKm)}</div>
        </div>
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 10mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
    docTitle: `លិខិតទទួលស្គាល់បំណុល-${account.name || ""}`,
  });
}

/**
 * Generates a crisp high-DPI Pure-Khmer Cambodian Thumbprint Debt Agreement PNG
 * so smartphone / iOS PWA users can 1-tap share, save, or print the official agreement cleanly!
 */
export async function shareOrDownloadDebtAgreementImage(account, depotSettings = null) {
  if (!account || typeof document === "undefined") {
    return { shared: false, downloaded: false };
  }
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const principalUsd = round2(Number(account.balanceDueUsd || 0));
  const accruedInterestUsd = round2(Number(account.accruedInterestUsd || 0));
  const hasInterest = accruedInterestUsd > 0.009;
  const totalPayable = round2(
    Number(account.totalPayableWithInterestUsd ?? principalUsd + accruedInterestUsd),
  );
  const intRule = formatKhmerInterestRule(account);
  const unpaidOrders = (account.unpaidOrders || []).slice(0, 8);
  const todayKh = formatKhmerDateTime(new Date().toISOString(), false);

  const W = 800;
  const PAD = 40;
  const rowH = 42;
  const tableH = unpaidOrders.length > 0 ? 74 + unpaidOrders.length * rowH : 0;
  const H = 740 + tableH + (hasInterest ? 34 : 0);

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  // Clean Official Paper Canvas
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, W - 32, H - 32);

  // Kingdom of Cambodia Official Header
  let y = 58;
  ctx.textAlign = "center";
  ctx.fillStyle = "#0f172a";
  ctx.font = '800 21px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("ព្រះរាជាណាចក្រកម្ពុជា", W / 2, y);
  y += 28;
  ctx.font = '700 17px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("ជាតិ  សាសនា  ព្រះមហាក្សត្រ", W / 2, y);
  y += 22;

  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();

  y += 34;
  ctx.font = '800 23px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("លិខិតទទួលស្គាល់បំណុលទិញគ្រឿងសំណង់", W / 2, y);
  y += 26;
  ctx.fillStyle = "#475569";
  ctx.font = '600 14.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`${info.nameKm} • ${info.address} • ទូរស័ព្ទ៖ ${info.phone}`, W / 2, y);
  y += 16;

  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();
  ctx.textAlign = "left";

  // Debtor Information Block
  y += 30;
  ctx.fillStyle = "#0f172a";
  ctx.font = '600 16.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `ខ្ញុំបាទ / នាងខ្ញុំ ឈ្មោះ៖ ${account.name || "—"}   •   ទូរស័ព្ទ៖ ${account.phone || ".................."}`,
    PAD,
    y,
    W - PAD * 2,
  );
  y += 30;
  ctx.fillStyle = "#334155";
  ctx.font = '500 15.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `អាសយដ្ឋាន៖ ${account.siteLocation || "................................................................"}`,
    PAD,
    y,
    W - PAD * 2,
  );
  y += 30;
  ctx.fillText(
    `សូមទទួលស្គាល់ដោយស្ម័គ្រចិត្តថា ពិតជាបានទិញជំពាក់គ្រឿងសំណង់ពី ${info.nameKm} សរុបចំនួន៖`,
    PAD,
    y,
    W - PAD * 2,
  );

  // Highlighted Debt Total Box (Principal + Accrued Interest)
  y += 20;
  const boxH = hasInterest ? 104 : 74;
  ctx.fillStyle = "#fef2f2";
  ctx.strokeStyle = "#b91c1c";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, boxH, 12);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#b91c1c";
  ctx.font = '900 24px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `${fmt(totalPayable)}  (ស្មើនឹង ${fmtKHR(totalPayable, rate)})`,
    W / 2,
    y + 42,
    W - PAD * 2 - 24,
  );
  if (hasInterest) {
    ctx.fillStyle = "#92400e";
    ctx.font = '700 15px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      `ប្រាក់ដើមនៅជំពាក់៖ ${fmt(principalUsd)}   +   ការប្រាក់កើតឡើង${intRule ? ` (${intRule})` : ""}៖ +${fmt(accruedInterestUsd)}`,
      W / 2,
      y + 78,
      W - PAD * 2 - 24,
    );
  }
  ctx.textAlign = "left";
  y += boxH + 28;

  // Promise & Guarantor Terms
  ctx.fillStyle = "#0f172a";
  ctx.font = '500 15.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `ថ្ងៃសន្យាសងប្រាក់៖ ${account.nextDueDate || "........ / ........ / 20........"}${account.repaymentNote ? `   •   លក្ខខណ្ឌ៖ ${account.repaymentNote}` : ""}`,
    PAD,
    y,
    W - PAD * 2,
  );
  y += 28;
  ctx.fillText(
    account.guarantorName
      ? `អ្នកធានាទទួលខុសត្រូវរួមគ្នា៖ ${account.guarantorName}${account.guarantorPhone ? ` (${account.guarantorPhone})` : ""}`
      : "ដើម្បីជាសក្ខីភាព ខ្ញុំបាទ/នាងខ្ញុំ សូមផ្តិតស្នាមមេដៃស្តាំខាងក្រោមទុកជាភស្តុតាងចំពោះមុខច្បាប់។",
    PAD,
    y,
    W - PAD * 2,
  );
  y += 26;

  // Unpaid Entries Table
  if (unpaidOrders.length > 0) {
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 15px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("បញ្ជីវិក្កយបត្រ / បំណុលដែលនៅជំពាក់៖", PAD, y + 12);
    y += 24;

    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(PAD, y, W - PAD * 2, 36);
    ctx.fillStyle = "#475569";
    ctx.font = '700 14px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("ល.រ   លេខកូដ / បរិយាយសម្ភារៈ", PAD + 10, y + 23);
    ctx.textAlign = "right";
    ctx.fillText("កាលបរិច្ឆេទ", W - PAD - 125, y + 23);
    ctx.fillText("នៅខ្វះ", W - PAD - 10, y + 23);
    ctx.textAlign = "left";
    y += 36;

    unpaidOrders.forEach((o, idx) => {
      const rem = round2(Math.max(0, Number(o.total_usd || 0) - Number(o.paid_usd || 0)));
      const desc = (o.items || []).map((it) => khName(it.name)).filter(Boolean).join(", ");
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD, y + rowH);
      ctx.lineTo(W - PAD, y + rowH);
      ctx.stroke();

      ctx.fillStyle = "#0f172a";
      ctx.font = '600 14px "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(
        `${idx + 1}. ${o.id}${desc ? ` • ${desc}` : ""}`,
        PAD + 10,
        y + 26,
        W - PAD * 2 - 260,
      );
      ctx.textAlign = "right";
      ctx.fillStyle = "#64748b";
      ctx.font = '500 13px "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(
        formatKhmerDateTime(o.created_at, false) || String(o.created_at || "").slice(0, 10),
        W - PAD - 125,
        y + 26,
      );
      ctx.fillStyle = "#b91c1c";
      ctx.font = "800 14.5px system-ui, sans-serif";
      ctx.fillText(fmt(rem), W - PAD - 10, y + 26);
      ctx.textAlign = "left";
      y += rowH;
    });
  }

  // Date & 3 Official Thumbprint Boxes
  y += 34;
  ctx.textAlign = "right";
  ctx.fillStyle = "#334155";
  ctx.font = '600 14.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`ធ្វើនៅខេត្តព្រៃវែង ${todayKh}`, W - PAD, y);
  ctx.textAlign = "left";

  y += 28;
  const colW = (W - PAD * 2) / 3;
  const cols = [
    { title: "ស្នាមមេដៃស្តាំ កូនបំណុល", sub: account.name || "—" },
    { title: "ស្នាមមេដៃស្តាំ អ្នកធានា / សាក្សី", sub: account.guarantorName || "........................" },
    { title: "ម្ចាស់ដេប៉ូ (ម្ចាស់បំណុល)", sub: info.nameKm },
  ];
  cols.forEach((col, i) => {
    const cx = PAD + colW * i + colW / 2;
    ctx.textAlign = "center";
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 14.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(col.title, cx, y);

    ctx.strokeStyle = "#64748b";
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx - 44, y + 14, 88, 96);
    ctx.setLineDash([]);

    ctx.fillStyle = "#334155";
    ctx.font = '600 14px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(col.sub, cx, y + 132, colW - 16);
  });
  ctx.textAlign = "left";

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return { shared: false, downloaded: false };
  const safeName = String(account.name || "debtor")
    .replace(/[^a-zA-Z0-9\u1780-\u17FF_-]+/g, "-")
    .slice(0, 32);
  const fileName = `debt-agreement-${safeName}.png`;

  try {
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `លិខិតទទួលស្គាល់បំណុល — ${account.name}`,
        text: `លិខិតទទួលស្គាល់បំណុល ${account.name} • ${fmt(totalPayable)}`,
        files: [file],
      });
      return { shared: true, downloaded: false };
    }
  } catch (err) {
    if (err?.name === "AbortError") return { shared: false, downloaded: false };
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { shared: false, downloaded: true };
}


// ============================================================================
// INSTALLMENT PAYMENT RECEIPT (80mm THERMAL / BLUETOOTH / A5 / PNG) &
// MONTHLY CREDIT BOOK SUMMARY REPORT FOR TELEGRAM
// ============================================================================

/**
 * Prints an Official Cambodian Debt Installment Payment Receipt (បង្កាន់ដៃទទួលប្រាក់សងបំណុល)
 * showing Previous Balance -> Paid Today -> Remaining Balance on 80mm thermal or A5 paper.
 */
export function printDepotCreditPaymentReceipt(
  receipt,
  { paper = "80mm", depotSettings = null } = {},
) {
  if (!receipt) return;
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const prevBal = round2(Number(receipt.previousBalanceUsd || 0));
  const paidUsd = round2(Number(receipt.paidUsd || 0));
  const remBal = round2(Math.max(0, Number(receipt.remainingBalanceUsd ?? prevBal - paidUsd)));
  const isSettled = remBal <= 0.009;
  const receiptId = receipt.receiptId || `PAY-${Date.now().toString().slice(-6)}`;
  const dateLabel = formatKhmerDateTime(receipt.paidAt || new Date().toISOString());
  const methodLabel =
    receipt.paymentMethod === "bank" ? "ABA / Bakong KHQR" : "សាច់ប្រាក់";
  const allocs = Array.isArray(receipt.allocations) ? receipt.allocations : [];

  if (paper === "A5") {
    const allocRows = allocs
      .map(
        (al, i) => `
        <tr>
          <td class="center">${i + 1}</td>
          <td style="font-family:ui-monospace,monospace">${escapePrintHtml(al.orderId)}</td>
          <td class="num"><strong>${fmt(al.applyUsd)}</strong></td>
          <td class="num">${al.willSettle ? "សងដាច់ ✓" : fmt(al.remainingAfterUsd)}</td>
        </tr>`,
      )
      .join("");

    const html = `
      <div class="doc">
        <div class="head">
          <div>
            <div class="brand">${escapePrintHtml(info.nameKm)}</div>
            <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
          </div>
          <div>
            <div class="doc-title">បង្កាន់ដៃទទួលប្រាក់សងបំណុល</div>
            <div class="doc-code">លេខ៖ #${escapePrintHtml(receiptId)}</div>
            <div class="sub" style="text-align:right">កាលបរិច្ឆេទ៖ ${escapePrintHtml(dateLabel)}</div>
          </div>
        </div>

        <div class="meta-grid">
          <div>
            <div><strong>អតិថិជន / កូនបំណុល៖</strong> ${escapePrintHtml(receipt.customerName || "")}</div>
            ${receipt.customerPhone ? `<div><strong>ទូរស័ព្ទ៖</strong> ${escapePrintHtml(receipt.customerPhone)}</div>` : ""}
            ${receipt.siteLocation ? `<div><strong>ទីតាំង៖</strong> ${escapePrintHtml(receipt.siteLocation)}</div>` : ""}
          </div>
          <div>
            <div><strong>វិធីទូទាត់៖</strong> ${escapePrintHtml(methodLabel)}</div>
            ${receipt.note ? `<div><strong>ចំណាំ៖</strong> ${escapePrintHtml(receipt.note)}</div>` : ""}
          </div>
        </div>

        ${
          allocRows
            ? `<table>
                <thead>
                  <tr>
                    <th class="center" style="width:28px">ល.រ</th>
                    <th>លេខកូដបំណុល / វិក្កយបត្រ</th>
                    <th class="num">ទឹកប្រាក់កាត់សង</th>
                    <th class="num">នៅសល់ក្រោយបង់</th>
                  </tr>
                </thead>
                <tbody>${allocRows}</tbody>
              </table>`
            : ""
        }

        <div class="totals">
          <div class="t-row"><span>សមតុល្យជំពាក់មុនបង់</span><span>${fmt(prevBal)}</span></div>
          <div class="t-row bold" style="color:#047857"><span>ប្រាក់បានបង់លើកនេះ</span><span>-${fmt(paidUsd)}</span></div>
          <div class="t-row"><span>គិតជារៀល</span><span>${fmtKHR(paidUsd, rate)}</span></div>
          <div class="t-row ${isSettled ? "bold" : "due"}" style="${isSettled ? "color:#047857" : ""}">
            <span>${isSettled ? "ស្ថានភាពបំណុល" : "សមតុល្យនៅជំពាក់ថ្មី"}</span>
            <span>${isSettled ? "សងដាច់ ១០០% ✓" : fmt(remBal)}</span>
          </div>
          ${!isSettled ? `<div class="t-row"><span>នៅខ្វះជារៀល</span><span>${fmtKHR(remBal, rate)}</span></div>` : ""}
        </div>

        <div class="sigs">
          <div><div class="sig-line">អ្នកប្រគល់ប្រាក់ (អតិថិជន)</div></div>
          <div></div>
          <div><div class="sig-line">អ្នកទទួលប្រាក់ (${escapePrintHtml(info.nameKm)})</div></div>
        </div>
        <div class="foot-note">${escapePrintHtml(info.footer)}</div>
      </div>
    `;

    printHtmlIsolated({
      pageCss: "@page { size: A5 landscape; margin: 7mm; }",
      bodyCss: BASE_DOC_CSS,
      html,
      docTitle: `បង្កាន់ដៃសងបំណុល-${receiptId}`,
    });
    return;
  }

  // 80mm / 58mm Thermal Payment Receipt
  const prefs = loadPrinterPrefs();
  const widthMm = prefs.paperWidth === "58mm" ? "58mm" : "80mm";
  const receiptCss = `
    .rcpt { width: ${widthMm === "58mm" ? "52mm" : "72mm"}; margin: 0 auto; color: #000; font-size: 11px; line-height: 1.4; }
    .c { text-align: center; }
    .b { font-weight: 800; }
    .hr { border-top: 1px dashed #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; gap: 6px; padding: 2px 0; }
    .big { font-size: 13.5px; font-weight: 800; }
  `;

  const allocHtml = allocs
    .map(
      (al) =>
        `<div class="row" style="font-size:10px"><span>${escapePrintHtml(al.orderId)}</span><span>-${fmt(al.applyUsd)}</span></div>`,
    )
    .join("");

  const html = `
    <div class="rcpt">
      <div class="c b" style="font-size:14px">${escapePrintHtml(info.nameKm)}</div>
      <div class="c" style="font-size:10px">ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
      <div class="hr"></div>
      <div class="c b" style="font-size:12.5px">បង្កាន់ដៃទទួលប្រាក់សងបំណុល</div>
      <div class="c" style="font-size:10px">លេខ៖ #${escapePrintHtml(receiptId)}</div>
      <div class="hr"></div>
      <div class="row"><span>កាលបរិច្ឆេទ៖</span><span>${escapePrintHtml(dateLabel)}</span></div>
      <div class="row"><span>អតិថិជន៖</span><span class="b">${escapePrintHtml(receipt.customerName || "")}</span></div>
      ${receipt.customerPhone ? `<div class="row"><span>ទូរស័ព្ទ៖</span><span>${escapePrintHtml(receipt.customerPhone)}</span></div>` : ""}
      <div class="row"><span>វិធីបង់៖</span><span>${escapePrintHtml(methodLabel)}</span></div>
      ${receipt.note ? `<div class="row"><span>ចំណាំ៖</span><span>${escapePrintHtml(receipt.note)}</span></div>` : ""}
      ${allocHtml ? `<div class="hr"></div><div class="b" style="font-size:10px;margin-bottom:2px">បំណុលបានកាត់៖</div>${allocHtml}` : ""}
      <div class="hr"></div>
      <div class="row"><span>ជំពាក់មុនបង់៖</span><span>${fmt(prevBal)}</span></div>
      <div class="row big"><span>បានបង់លើកនេះ៖</span><span>${fmt(paidUsd)}</span></div>
      <div class="row" style="font-size:10.5px"><span>គិតជារៀល៖</span><span>${fmtKHR(paidUsd, rate)}</span></div>
      <div class="hr"></div>
      <div class="row big">
        <span>${isSettled ? "ស្ថានភាព៖" : "នៅជំពាក់ថ្មី៖"}</span>
        <span>${isSettled ? "សងដាច់ ១០០%" : fmt(remBal)}</span>
      </div>
      ${!isSettled ? `<div class="row" style="font-size:10.5px"><span>នៅខ្វះជារៀល៖</span><span>${fmtKHR(remBal, rate)}</span></div>` : ""}
      <div class="hr"></div>
      <div style="display:flex;justify-content:space-between;margin-top:20px;font-size:9.5px">
        <span>អ្នកបង់ប្រាក់: ________</span>
        <span>អ្នកទទួល: ________</span>
      </div>
      <div class="c" style="margin-top:10px;font-size:10px">${escapePrintHtml(info.footer)}</div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: `@page { size: ${widthMm} auto; margin: 2mm; }`,
    bodyCss: receiptCss,
    html,
    docTitle: `បង្កាន់ដៃសងបំណុល-${receiptId}`,
  });
}

/**
 * Prints an Installment Payment Receipt directly via Wireless Bluetooth ESC/POS Thermal Printer.
 */
export async function printDepotCreditPaymentReceiptBluetooth(
  receipt,
  { depotSettings = null, paperWidth = null } = {},
) {
  if (!receipt) return;
  const info = getHeaderInfo(depotSettings);
  const prefs = loadPrinterPrefs();
  const width = paperWidth || prefs.paperWidth || "80mm";
  const rate = getRuntimeExchangeRate();
  const prevBal = round2(Number(receipt.previousBalanceUsd || 0));
  const paidUsd = round2(Number(receipt.paidUsd || 0));
  const remBal = round2(Math.max(0, Number(receipt.remainingBalanceUsd ?? prevBal - paidUsd)));
  const allocs = Array.isArray(receipt.allocations) ? receipt.allocations : [];

  await printReceiptBluetooth(
    {
      id: receipt.receiptId || `PAY-${Date.now().toString().slice(-6)}`,
      date: formatCambodiaDateTime(receipt.paidAt || new Date().toISOString(), "en"),
      storeName: info.nameKm,
      storeSub: `បង្កាន់ដៃសងបំណុល • ${info.phone}`,
      footerText:
        remBal <= 0.009
          ? "✅ សងដាច់ 100% • សូមអរគុណ!"
          : `នៅជំពាក់ថ្មី៖ ${fmt(remBal)} (${fmtKHR(remBal, rate)})`,
      cashier: receipt.customerName || "",
      paymentMethod: receipt.paymentMethod === "bank" ? "bank" : "cash",
      subtotalUsd: prevBal,
      discountUsd: 0,
      deliveryFeeUsd: 0,
      totalUsd: paidUsd,
      totalKhr: Math.round((paidUsd * rate) / 100) * 100,
      balanceDueUsd: remBal,
      items:
        allocs.length > 0
          ? allocs.map((al) => ({
              name: `សង ${al.orderId}`,
              qty: 1,
              unit: "",
              price: Number(al.applyUsd || 0),
            }))
          : [
              {
                name: receipt.note || "បង់សងបំណុល (Installment)",
                qty: 1,
                unit: "",
                price: paidUsd,
              },
            ],
    },
    width,
  );
}

/**
 * Generates a crisp high-DPI Khmer Debt Installment Receipt PNG (with embedded KHQR if
 * remaining balance > 0) ready for 1-tap Messenger / Telegram sharing to prevent disputes.
 */
export async function shareOrDownloadCreditPaymentReceiptImage(
  receipt,
  depotSettings = null,
) {
  if (!receipt || typeof document === "undefined") {
    return { shared: false, downloaded: false };
  }
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const prevBal = round2(Number(receipt.previousBalanceUsd || 0));
  const paidUsd = round2(Number(receipt.paidUsd || 0));
  const remBal = round2(Math.max(0, Number(receipt.remainingBalanceUsd ?? prevBal - paidUsd)));
  const isSettled = remBal <= 0.009;
  const receiptId = receipt.receiptId || `PAY-${Date.now().toString().slice(-6)}`;
  const allocs = Array.isArray(receipt.allocations) ? receipt.allocations.slice(0, 6) : [];
  const khqrCfg = getEffectiveDepotKhqrConfig(depotSettings);
  const qrAsset = !isSettled
    ? await buildQrCanvasForInvoice(khqrCfg, {
        amountUsd: remBal,
        billNumber: receiptId,
        customerName: receipt.customerName || "",
        depotPhone: info.phone,
      })
    : null;

  const W = 760;
  const PAD = 34;
  const allocH = allocs.length > 0 ? 44 + allocs.length * 34 : 0;
  const H = 560 + allocH + (qrAsset ? 120 : 0);

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Monochrome Slate Header + Warm Amber Stripe
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, 112);
  ctx.fillStyle = "#d97706";
  ctx.fillRect(0, 112, W, 5);

  ctx.fillStyle = "#ffffff";
  ctx.font = '800 23px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(info.nameKm, PAD, 46, 440);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = '600 14px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`អាសយដ្ឋាន៖ ${info.address}`, PAD, 74, 440);
  ctx.fillText(`ទូរស័ព្ទ៖ ${info.phone}`, PAD, 98, 440);

  ctx.textAlign = "right";
  ctx.fillStyle = "#34d399";
  ctx.font = '800 19px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("បង្កាន់ដៃទទួលប្រាក់សងបំណុល", W - PAD, 46);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 15px ui-monospace, monospace";
  ctx.fillText(`លេខ #${receiptId}`, W - PAD, 74);
  ctx.fillStyle = "#94a3b8";
  ctx.font = '500 13px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    formatKhmerDateTime(receipt.paidAt || new Date().toISOString()),
    W - PAD,
    98,
  );
  ctx.textAlign = "left";

  // Customer Info Box
  let y = 138;
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 96, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = '800 18.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `អតិថិជន / កូនបំណុល៖ ${receipt.customerName || ""}${receipt.customerPhone ? `  •  ${receipt.customerPhone}` : ""}`,
    PAD + 18,
    y + 34,
    W - PAD * 2 - 36,
  );
  ctx.fillStyle = "#475569";
  ctx.font = '500 14.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `ទីតាំង៖ ${receipt.siteLocation || "—"}   |   វិធីបង់៖ ${receipt.paymentMethod === "bank" ? "ABA / KHQR" : "សាច់ប្រាក់"}`,
    PAD + 18,
    y + 64,
    W - PAD * 2 - 36,
  );
  if (receipt.note) {
    ctx.fillStyle = "#64748b";
    ctx.font = '500 13.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(`កំណត់ចំណាំ៖ ${receipt.note}`, PAD + 18, y + 86, W - PAD * 2 - 36);
  }

  // Highlighted Paid Today Box
  y += 116;
  ctx.fillStyle = "#ecfdf5";
  ctx.strokeStyle = "#10b981";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 92, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#065f46";
  ctx.font = '700 15px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("បានទទួលប្រាក់សងបំណុលលើកនេះ", PAD + 20, y + 32);
  ctx.fillStyle = "#047857";
  ctx.font = "900 32px system-ui, sans-serif";
  ctx.fillText(fmt(paidUsd), PAD + 20, y + 74);
  ctx.textAlign = "right";
  ctx.fillStyle = "#065f46";
  ctx.font = '700 18px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`≈ ${fmtKHR(paidUsd, rate)}`, W - PAD - 20, y + 66);
  ctx.textAlign = "left";

  // Before -> Paid -> After Balance Card + Optional KHQR
  y += 112;
  const qrSize = qrAsset ? 176 : 0;
  const leftW = qrAsset ? W - PAD * 2 - qrSize - 20 : W - PAD * 2;
  const boxH = qrAsset ? 202 : 148;

  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = isSettled ? "#bbf7d0" : "#fecdd3";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(PAD, y, leftW, boxH, 14);
  ctx.fill();
  ctx.stroke();

  const drawBalRow = (lbl, val, ry, color = "#0f172a", bold = false) => {
    ctx.fillStyle = "#475569";
    ctx.font = `${bold ? "800 17px" : "600 15px"} "Noto Sans Khmer", system-ui, sans-serif`;
    ctx.fillText(lbl, PAD + 18, ry);
    ctx.textAlign = "right";
    ctx.fillStyle = color;
    ctx.font = `${bold ? "800 20px" : "700 16px"} system-ui, sans-serif`;
    ctx.fillText(val, PAD + leftW - 18, ry);
    ctx.textAlign = "left";
  };

  drawBalRow("សមតុល្យជំពាក់មុនបង់", fmt(prevBal), y + 38);
  drawBalRow("ប្រាក់បានបង់លើកនេះ", `-${fmt(paidUsd)}`, y + 72, "#059669");
  ctx.strokeStyle = "#cbd5e1";
  ctx.beginPath();
  ctx.moveTo(PAD + 18, y + 90);
  ctx.lineTo(PAD + leftW - 18, y + 90);
  ctx.stroke();
  drawBalRow(
    isSettled ? "ស្ថានភាពបំណុល" : "សមតុល្យនៅជំពាក់ថ្មី",
    isSettled ? "សងដាច់ 100% ✓" : fmt(remBal),
    y + 124,
    isSettled ? "#059669" : "#dc2626",
    true,
  );
  if (!isSettled) {
    ctx.textAlign = "right";
    ctx.fillStyle = "#64748b";
    ctx.font = '600 13.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(`≈ ${fmtKHR(remBal, rate)}`, PAD + leftW - 18, y + 148);
    ctx.textAlign = "left";
  }

  if (qrAsset) {
    const qx = W - PAD - qrSize;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(qx, y, qrSize, boxH, 14);
    ctx.fill();
    ctx.stroke();
    ctx.drawImage(qrAsset.canvas, qx + 12, y + 10, qrSize - 24, qrSize - 24);
    ctx.textAlign = "center";
    ctx.fillStyle = "#0f172a";
    ctx.font = '800 12.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("ស្កេនបង់នៅសល់ KHQR", qx + qrSize / 2, y + 190);
    ctx.textAlign = "left";
  }

  y += boxH + 18;
  if (allocs.length > 0) {
    ctx.fillStyle = "#475569";
    ctx.font = '700 13.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("បំណុលដែលបានកាត់សង (FIFO)៖", PAD, y + 16);
    y += 28;
    allocs.forEach((al) => {
      ctx.fillStyle = "#0f172a";
      ctx.font = "700 13px ui-monospace, monospace";
      ctx.fillText(`• ${al.orderId}`, PAD + 8, y + 16);
      ctx.textAlign = "right";
      ctx.fillStyle = "#059669";
      ctx.font = '700 13.5px "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(
        `-${fmt(al.applyUsd)} (${al.willSettle ? "សងដាច់ ✓" : `សល់ ${fmt(al.remainingAfterUsd)}`})`,
        W - PAD - 8,
        y + 16,
      );
      ctx.textAlign = "left";
      y += 32;
    });
  }

  // Footer
  ctx.fillStyle = "#94a3b8";
  ctx.font = '600 13px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.fillText(`${info.nameKm} • 📞 ${info.phone} • ${info.footer}`, W / 2, H - 22);
  ctx.textAlign = "left";

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return { shared: false, downloaded: false };
  const fileName = `credit-receipt-${receiptId}.png`;

  try {
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `${info.nameEn} — Payment Receipt #${receiptId}`,
        text: `បង្កាន់ដៃទទួលប្រាក់សងបំណុល ${receipt.customerName} • បានបង់ ${fmt(paidUsd)} • នៅជំពាក់ ${fmt(remBal)}`,
        files: [file],
      });
      return { shared: true, downloaded: false };
    }
  } catch (err) {
    if (err?.name === "AbortError") return { shared: false, downloaded: false };
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { shared: false, downloaded: true };
}

/**
 * Formats a clean Khmer Monthly Credit Book Executive Summary for Telegram
 * covering total receivables, 1–5yr+ aging buckets, monthly collections & top overdue debtors.
 */
export function formatDepotCreditBookSummaryTelegram({
  creditBook,
  monthlyCollections = null,
  monthKey = "",
  depotSettings = null,
} = {}) {
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const s = creditBook?.summary || {};
  const accounts = creditBook?.accounts || [];
  const buckets = s.buckets || {};
  const targetMonth = monthKey || monthlyCollections?.monthKey || new Date().toISOString().slice(0, 7);

  const lines = [
    `📒 <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — របាយការណ៍បញ្ជីជំពាក់ប្រចាំខែ (${escTg(targetMonth)})</b>`,
    `📞 ទូរស័ព្ទដេប៉ូ៖ ${escTg(info.phone)}`,
    `----------------------------------------`,
    `💳 បំណុលសរុបមិនទាន់សង៖ <b>${fmt(s.totalReceivablesUsd || 0)}</b> (${fmtKHR(s.totalReceivablesUsd || 0, rate)})`,
    `👥 គណនីកំពុងជំពាក់៖ <b>${s.unpaidAccountsCount || 0} គណនី</b>`,
    `⏳ បំណុលរយៈពេលវែង (១–៥ ឆ្នាំ+)៖ <b>${fmt(s.longTerm1YrPlusUsd || 0)}</b> (${s.longTerm1YrPlusCount || 0} គណនី)`,
    `🚨 ហួសថ្ងៃសន្យាសង (ត្រូវតាមទារ)៖ <b>${s.overduePromiseCount || 0} គណនី</b>`,
  ];

  if (Number(s.totalInterestUsd || 0) > 0.009) {
    lines.push(`📈 ការប្រាក់តាមកិច្ចព្រមព្រៀង៖ <b>${fmt(s.totalInterestUsd)}</b>`);
  }

  lines.push(`----------------------------------------`);
  lines.push(`📊 <b>ចំណាត់ថ្នាក់អាយុបំណុល (Aging)៖</b>`);
  const bucketOrder = [
    ["0_30", "0–30 ថ្ងៃ"],
    ["31_90", "1–3 ខែ"],
    ["3_12m", "3–12 ខែ"],
    ["1_2y", "1–2 ឆ្នាំ"],
    ["2_5y", "2–5 ឆ្នាំ+"],
  ];
  for (const [id, label] of bucketOrder) {
    const b = buckets[id] || { count: 0, totalUsd: 0 };
    if (b.count > 0 || id === "1_2y" || id === "2_5y") {
      lines.push(`  • ${label}៖ <b>${fmt(b.totalUsd || 0)}</b> (${b.count || 0} គណនី)`);
    }
  }

  if (monthlyCollections) {
    lines.push(`----------------------------------------`);
    lines.push(
      `💰 ប្រមូលបំណុលបានក្នុងខែ ${escTg(targetMonth)}៖ <b>${fmt(monthlyCollections.totalUsd || 0)}</b> (${monthlyCollections.count || 0} ដង)`,
    );
    lines.push(
      `  • សាច់ប្រាក់៖ ${fmt(monthlyCollections.cashUsd || 0)} | ABA/KHQR៖ ${fmt(monthlyCollections.bankUsd || 0)}`,
    );
  }

  const topUnpaid = accounts
    .filter((a) => Number(a.balanceDueUsd || 0) > 0.009)
    .sort((a, b) => {
      if (a.isPromiseOverdue !== b.isPromiseOverdue) return a.isPromiseOverdue ? -1 : 1;
      return b.balanceDueUsd - a.balanceDueUsd;
    })
    .slice(0, 8);

  if (topUnpaid.length > 0) {
    lines.push(`----------------------------------------`);
    lines.push(`📌 <b>បញ្ជីកូនបំណុលអាទិភាព (Top ${topUnpaid.length})៖</b>`);
    topUnpaid.forEach((a, idx) => {
      const flag = a.isPromiseOverdue ? "🔴 " : a.oldestUnpaidDays > 365 ? "🟠 " : "";
      const phoneStr = a.phone ? ` (${escTg(a.phone)})` : "";
      const ageStr = a.oldestUnpaidDays > 365 ? `${Math.floor(a.oldestUnpaidDays / 365)}ឆ្នាំ+` : `${a.oldestUnpaidDays}ថ្ងៃ`;
      lines.push(
        `  ${idx + 1}. ${flag}<b>${escTg(a.name)}</b>${phoneStr} — <b>${fmt(a.balanceDueUsd)}</b> [${ageStr}]`,
      );
    });
  }

  return lines.join("\n");
}

// ============================================================================
// SUPPLIER PAYABLES, MONTHLY CONTRACTOR PACK & DRIVER COD PRINT / TELEGRAM
// ============================================================================

/**
 * Prints an A4 Supplier Payable Statement (តារាងបំណុលជំពាក់រោងចក្រ / អ្នកផ្គត់ផ្គង់).
 */
export function printSupplierPayableStatement(supplier, depotSettings = null) {
  if (!supplier) return;
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const rowsHtml = (supplier.receipts || [])
    .map((r, idx) => {
      const rem = round2(Math.max(0, Number(r.total_cost_usd || 0) - Number(r.paid_usd || 0)));
      return `
        <tr>
          <td class="center">${idx + 1}</td>
          <td style="font-family:monospace;">${escapePrintHtml(r.receipt_code || `#${r.id}`)}</td>
          <td>${escapePrintHtml(String(r.created_at || "").slice(0, 10))}</td>
          <td>
            <strong>${escapePrintHtml(r.material_name || "-")}</strong>
            <div style="font-size:10px;color:#64748b;">+${escapePrintHtml(String(r.qty_received || 1))} ${escapePrintHtml(r.unit_label || "")}${r.due_date ? ` • ថ្ងៃសង៖ ${escapePrintHtml(r.due_date)}` : ""}</div>
          </td>
          <td class="num">${escapePrintHtml(fmt(r.total_cost_usd || 0))}</td>
          <td class="num">${escapePrintHtml(fmt(r.paid_usd || 0))}</td>
          <td class="num"><strong>${escapePrintHtml(fmt(rem))}</strong></td>
        </tr>
      `;
    })
    .join("");

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">${escapePrintHtml(info.nameKm)} (${escapePrintHtml(info.nameEn)})</div>
          <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">តារាងបំណុលអ្នកផ្គត់ផ្គង់ / SUPPLIER PAYABLE</div>
          <div class="sub" style="text-align:right;">${escapePrintHtml(formatCambodiaDateTime(new Date().toISOString(), "en"))}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div><strong>ក្រុមហ៊ុន / អ្នកផ្គត់ផ្គង់៖</strong> ${escapePrintHtml(supplier.supplierName)}</div>
          <div><strong>ចំនួនប័ណ្ណទទួលស្តុក៖</strong> ${(supplier.receipts || []).length} (មិនទាន់សង ${(supplier.unpaidReceipts || []).length})</div>
        </div>
        <div>
          ${supplier.nextDueDate ? `<div><strong>ថ្ងៃកំណត់សងជិតបំផុត៖</strong> ${escapePrintHtml(supplier.nextDueDate)}</div>` : ""}
          <div><strong>នៅជំពាក់សរុប៖</strong> ${escapePrintHtml(fmt(supplier.balancePayableUsd || 0))}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="center" style="width:28px;">ល.រ</th>
            <th>លេខកូដ</th>
            <th>កាលបរិច្ឆេទ</th>
            <th>សម្ភារៈ / ឡានទំនិញ</th>
            <th class="num">សរុប ($)</th>
            <th class="num">បានសង ($)</th>
            <th class="num">នៅជំពាក់ ($)</th>
          </tr>
        </thead>
        <tbody>${rowsHtml || `<tr><td colspan="7" class="center">គ្មានកំណត់ត្រា</td></tr>`}</tbody>
      </table>

      <div class="totals">
        <div class="t-row"><span>សរុបទិញចូលទាំងអស់៖</span><span>${escapePrintHtml(fmt(supplier.totalPurchasedUsd || 0))}</span></div>
        <div class="t-row"><span>បានសងសរុប៖</span><span>${escapePrintHtml(fmt(supplier.totalPaidUsd || 0))}</span></div>
        <div class="t-row due"><span>នៅជំពាក់រោងចក្រ (USD)៖</span><span>${escapePrintHtml(fmt(supplier.balancePayableUsd || 0))}</span></div>
        <div class="t-row"><span>សរុបជារៀល៖</span><strong>${escapePrintHtml(fmtKHR(supplier.balancePayableUsd || 0, rate))}</strong></div>
      </div>

      <div class="sigs">
        <div><div class="sig-line">ម្ចាស់ដេប៉ូ / គណនេយ្យ</div></div>
        <div></div>
        <div><div class="sig-line">អ្នកតំណាងក្រុមហ៊ុនផ្គត់ផ្គង់</div></div>
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 8mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
    docTitle: `បំណុលអ្នកផ្គត់ផ្គង់-${supplier.supplierName || ""}`,
  });
}

export function formatSupplierPayablesTelegram(payablesBook, depotSettings = null) {
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const s = payablesBook?.summary || {};
  const unpaid = (payablesBook?.suppliers || [])
    .filter((sup) => Number(sup.balancePayableUsd || 0) > 0.009)
    .slice(0, 10);

  const lines = [
    `🏭 <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — បញ្ជីជំពាក់ក្រុមហ៊ុនផ្គត់ផ្គង់</b>`,
    `📞 ទូរស័ព្ទដេប៉ូ៖ ${escTg(info.phone)}`,
    `----------------------------------------`,
    `💸 ជំពាក់រោងចក្រសរុប៖ <b>${fmt(s.totalPayableUsd || 0)}</b> (${fmtKHR(s.totalPayableUsd || 0, rate)})`,
    `🏢 ចំនួនអ្នកផ្គត់ផ្គង់៖ <b>${s.unpaidSuppliersCount || 0} ក្រុមហ៊ុន</b>`,
    s.overdueSuppliersCount > 0
      ? `🚨 ហួសថ្ងៃកំណត់សង៖ <b>${fmt(s.overduePayableUsd || 0)}</b> (${s.overdueSuppliersCount} ក្រុមហ៊ុន)`
      : `✅ មិនមានបំណុលរោងចក្រហួសថ្ងៃកំណត់ទេ`,
  ];

  if (unpaid.length > 0) {
    lines.push(`----------------------------------------`);
    unpaid.forEach((sup, idx) => {
      const flag = sup.isOverdue ? "🔴 " : sup.isDueSoon ? "🟠 " : "";
      const dueStr = sup.nextDueDate ? ` • ថ្ងៃសង ${escTg(sup.nextDueDate)}` : "";
      lines.push(
        `  ${idx + 1}. ${flag}<b>${escTg(sup.supplierName)}</b> — <b>${fmt(sup.balancePayableUsd)}</b>${dueStr}`,
      );
    });
  }
  return lines.join("\n");
}

/**
 * Prints a 1-Tap Combined A4 Contractor Monthly Statement Pack:
 * Page 1 Cover Summary Table + Individual Contractor Statements with clean page breaks.
 */
export function printContractorMonthlyStatementPack(
  selectedRows = [],
  orders = [],
  { monthLabel = "", depotSettings = null } = {},
) {
  if (!selectedRows?.length) return;
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const grandTotalDue = round2(
    selectedRows.reduce((s, r) => s + Number(r.summary?.balanceDueUsd || 0), 0),
  );
  const grandTotalBilled = round2(
    selectedRows.reduce((s, r) => s + Number(r.summary?.totalBilledUsd || 0), 0),
  );
  const grandTotalPaid = round2(
    selectedRows.reduce((s, r) => s + Number(r.summary?.totalPaidUsd || 0), 0),
  );

  const summaryRowsHtml = selectedRows
    .map(
      ({ customer, summary }, idx) => `
      <tr>
        <td class="center">${idx + 1}</td>
        <td><strong>${escapePrintHtml(customer.name)}</strong>${customer.phone ? `<div style="font-size:10px;color:#64748b;">${escapePrintHtml(customer.phone)}</div>` : ""}</td>
        <td>${escapePrintHtml(customer.site_location || "-")}</td>
        <td class="center">${summary.unpaidCount || 0}</td>
        <td class="num">${escapePrintHtml(fmt(summary.totalBilledUsd || 0))}</td>
        <td class="num">${escapePrintHtml(fmt(summary.totalPaidUsd || 0))}</td>
        <td class="num"><strong>${escapePrintHtml(fmt(summary.balanceDueUsd || 0))}</strong></td>
      </tr>`,
    )
    .join("");

  const detailPagesHtml = selectedRows
    .map(({ customer, summary }) => {
      const custOrders = (orders || []).filter(
        (o) =>
          o.doc_type === "invoice" &&
          o.status !== "voided" &&
          String(o.customer_id ?? "") === String(customer.id ?? "") &&
          Number(o.total_usd || 0) - Number(o.paid_usd || 0) > 0.009,
      );
      const itemRows = custOrders
        .map((o, i) => {
          const bal = round2(Math.max(0, Number(o.total_usd || 0) - Number(o.paid_usd || 0)));
          return `
            <tr>
              <td class="center">${i + 1}</td>
              <td style="font-family:monospace;">${escapePrintHtml(o.id)}</td>
              <td>${escapePrintHtml(String(o.created_at || "").slice(0, 10))}</td>
              <td>${escapePrintHtml(o.site_location || customer.site_location || "-")}</td>
              <td class="num">${escapePrintHtml(fmt(o.total_usd || 0))}</td>
              <td class="num">${escapePrintHtml(fmt(o.paid_usd || 0))}</td>
              <td class="num"><strong>${escapePrintHtml(fmt(bal))}</strong></td>
            </tr>
          `;
        })
        .join("");

      return `
        <div class="doc" style="page-break-before: always;">
          <div class="head">
            <div>
              <div class="brand">${escapePrintHtml(info.nameKm)}</div>
              <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
            </div>
            <div>
              <div class="doc-title">តារាងបិទបញ្ជីមេជាងប្រចាំខែ</div>
              <div class="sub" style="text-align:right;">${escapePrintHtml(monthLabel || formatCambodiaDateTime(new Date().toISOString(), "en"))}</div>
            </div>
          </div>
          <div class="meta-grid">
            <div>
              <div><strong>មេជាង / អតិថិជន៖</strong> ${escapePrintHtml(customer.name)}</div>
              ${customer.phone ? `<div><strong>ទូរស័ព្ទ៖</strong> ${escapePrintHtml(customer.phone)}</div>` : ""}
            </div>
            <div>
              <div><strong>ការដ្ឋាន៖</strong> ${escapePrintHtml(customer.site_location || "-")}</div>
              <div><strong>វិក្កយបត្រមិនទាន់សង៖</strong> ${custOrders.length}</div>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th class="center" style="width:28px;">ល.រ</th>
                <th>លេខវិក្កយបត្រ</th>
                <th>ថ្ងៃខែឆ្នាំ</th>
                <th>ការដ្ឋាន</th>
                <th class="num">សរុប ($)</th>
                <th class="num">បានបង់ ($)</th>
                <th class="num">នៅជំពាក់ ($)</th>
              </tr>
            </thead>
            <tbody>${itemRows || `<tr><td colspan="7" class="center">គ្មានវិក្កយបត្រជំពាក់</td></tr>`}</tbody>
          </table>
          <div class="totals">
            <div class="t-row due"><span>សរុបនៅជំពាក់ (USD)៖</span><span>${escapePrintHtml(fmt(summary.balanceDueUsd || 0))}</span></div>
            <div class="t-row"><span>សរុបជារៀល៖</span><strong>${escapePrintHtml(fmtKHR(summary.balanceDueUsd || 0, rate))}</strong></div>
          </div>
          <div class="sigs">
            <div><div class="sig-line">គណនេយ្យដេប៉ូ</div></div>
            <div></div>
            <div><div class="sig-line">មេជាង / អ្នកទទួលស្គាល់</div></div>
          </div>
        </div>
      `;
    })
    .join("");

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">${escapePrintHtml(info.nameKm)} (${escapePrintHtml(info.nameEn)})</div>
          <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">បញ្ជីសរុបបិទខែមេជាង / MONTHLY PACK</div>
          <div class="sub" style="text-align:right;">${escapePrintHtml(monthLabel || formatCambodiaDateTime(new Date().toISOString(), "en"))}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="center" style="width:28px;">ល.រ</th>
            <th>ឈ្មោះមេជាង / អតិថិជន</th>
            <th>ការដ្ឋាន</th>
            <th class="center">វិក្កយបត្រ</th>
            <th class="num">ទិញសរុប</th>
            <th class="num">បានបង់</th>
            <th class="num">នៅជំពាក់</th>
          </tr>
        </thead>
        <tbody>${summaryRowsHtml}</tbody>
      </table>

      <div class="totals">
        <div class="t-row"><span>មេជាងសរុបក្នុងបញ្ជី៖</span><span>${selectedRows.length} នាក់</span></div>
        <div class="t-row"><span>ទិញសរុប / បានបង់៖</span><span>${escapePrintHtml(fmt(grandTotalBilled))} / ${escapePrintHtml(fmt(grandTotalPaid))}</span></div>
        <div class="t-row due"><span>នៅជំពាក់សរុប (USD)៖</span><span>${escapePrintHtml(fmt(grandTotalDue))}</span></div>
        <div class="t-row"><span>សរុបជារៀល៖</span><strong>${escapePrintHtml(fmtKHR(grandTotalDue, rate))}</strong></div>
      </div>
    </div>
    ${detailPagesHtml}
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 8mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
    docTitle: `បញ្ជីបិទខែមេជាង-${monthLabel || "ប្រចាំខែ"}`,
  });
}

export function formatContractorMonthlyPackTelegram(
  selectedRows = [],
  { monthLabel = "", depotSettings = null } = {},
) {
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const totalDue = round2(
    (selectedRows || []).reduce((s, r) => s + Number(r.summary?.balanceDueUsd || 0), 0),
  );
  const lines = [
    `📋 <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — បញ្ជីបិទខែមេជាង (${escTg(monthLabel || new Date().toISOString().slice(0, 7))})</b>`,
    `📞 ទូរស័ព្ទដេប៉ូ៖ ${escTg(info.phone)}`,
    `----------------------------------------`,
    `👷 មេជាងនៅជំពាក់សរុប៖ <b>${selectedRows.length} នាក់</b>`,
    `🚨 ទឹកប្រាក់ត្រូវប្រមូលសរុប៖ <b>${fmt(totalDue)}</b> (${fmtKHR(totalDue, rate)})`,
    `----------------------------------------`,
  ];
  (selectedRows || []).slice(0, 15).forEach(({ customer, summary }, idx) => {
    const flag = summary.isOverLimit ? "🔴 " : summary.oldestUnpaidDays >= 30 ? "🟠 " : "";
    const phone = customer.phone ? ` (${escTg(customer.phone)})` : "";
    lines.push(
      `  ${idx + 1}. ${flag}<b>${escTg(customer.name)}</b>${phone} — <b>${fmt(summary.balanceDueUsd)}</b> (${summary.unpaidCount} វិក្កយបត្រ)`,
    );
  });
  if ((selectedRows || []).length > 15) {
    lines.push(`  ...និង ${selectedRows.length - 15} នាក់ទៀត`);
  }
  return lines.join("\n");
}

/**
 * Prints an A4 Driver Cash-on-Delivery (COD) Handover & Reconciliation Sheet.
 */
export function printDriverCodClosingSheet(
  codSummary,
  { dateLabel = "", depotSettings = null } = {},
) {
  if (!codSummary) return;
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const s = codSummary.summary || {};

  const rowsHtml = (codSummary.allTrips || [])
    .map(
      (t, idx) => `
      <tr>
        <td class="center">${idx + 1}</td>
        <td><strong>${escapePrintHtml(t.driverName)}</strong>${t.vehicleInfo ? `<div style="font-size:10px;color:#64748b;">${escapePrintHtml(t.vehicleInfo)}</div>` : ""}</td>
        <td style="font-family:monospace;">${escapePrintHtml(t.orderId)}</td>
        <td><strong>${escapePrintHtml(t.customerName)}</strong><div style="font-size:10px;color:#64748b;">${escapePrintHtml(t.siteLocation || "-")}</div></td>
        <td class="num">${escapePrintHtml(fmt(t.expectedCodUsd))}</td>
        <td class="num">${escapePrintHtml(fmt(t.collectedCodUsd))}</td>
        <td class="center"><strong>${t.isDelivered ? "✓ បានប្រគល់" : "កំពុងដឹក"}</strong></td>
      </tr>`,
    )
    .join("");

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">${escapePrintHtml(info.nameKm)} (${escapePrintHtml(info.nameEn)})</div>
          <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">បញ្ជីផ្ទៀងផ្ទាត់ប្រាក់អ្នកដឹក (COD)</div>
          <div class="sub" style="text-align:right;">${escapePrintHtml(dateLabel || formatCambodiaDateTime(new Date().toISOString(), "en"))}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="center" style="width:28px;">ល.រ</th>
            <th>អ្នកដឹក / ឡាន</th>
            <th>វិក្កយបត្រ</th>
            <th>អតិថិជន & ទីតាំង</th>
            <th class="num">COD ត្រូវប្រមូល</th>
            <th class="num">បានប្រគល់ដេប៉ូ</th>
            <th class="center">ស្ថានភាព</th>
          </tr>
        </thead>
        <tbody>${rowsHtml || `<tr><td colspan="7" class="center">គ្មានជើងដឹកជញ្ជូន</td></tr>`}</tbody>
      </table>

      <div class="totals">
        <div class="t-row"><span>ជើងដឹកសរុប / ដឹករួច៖</span><span>${s.totalTrips || 0} ជើង (${s.deliveredTrips || 0} រួច)</span></div>
        <div class="t-row"><span>COD ត្រូវប្រមូលសរុប៖</span><span>${escapePrintHtml(fmt(s.totalExpectedCodUsd || 0))}</span></div>
        <div class="t-row"><span>បានប្រគល់ជូនម្ចាស់ដេប៉ូ៖</span><span>${escapePrintHtml(fmt(s.totalCollectedCodUsd || 0))}</span></div>
        <div class="t-row due"><span>នៅជាប់នឹងអ្នកដឹក (Pending COD)៖</span><span>${escapePrintHtml(fmt(s.totalPendingCodUsd || 0))} (${escapePrintHtml(fmtKHR(s.totalPendingCodUsd || 0, rate))})</span></div>
      </div>

      <div class="sigs">
        <div><div class="sig-line">អ្នកដឹកជញ្ជូន (Driver)</div></div>
        <div></div>
        <div><div class="sig-line">អ្នកទទួលប្រាក់ / ម្ចាស់ដេប៉ូ</div></div>
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 8mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
    docTitle: `ផ្ទៀងផ្ទាត់ប្រាក់អ្នកដឹក-COD-${dateLabel || ""}`,
  });
}

export function formatDriverCodClosingTelegram(
  codSummary,
  { dateLabel = "", depotSettings = null } = {},
) {
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const s = codSummary?.summary || {};
  const drivers = codSummary?.drivers || [];

  const lines = [
    `🚚 <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — បូកសរុបប្រាក់អ្នកដឹក COD (${escTg(dateLabel)})</b>`,
    `📞 ទូរស័ព្ទដេប៉ូ៖ ${escTg(info.phone)}`,
    `----------------------------------------`,
    `📦 ជើងដឹកសរុប៖ <b>${s.totalTrips || 0} ជើង</b> (រួច ${s.deliveredTrips || 0} • កំពុងដឹក ${s.pendingTrips || 0})`,
    `💵 COD ត្រូវប្រមូលសរុប៖ <b>${fmt(s.totalExpectedCodUsd || 0)}</b>`,
    `✅ បានប្រគល់ជូនដេប៉ូ៖ <b>${fmt(s.totalCollectedCodUsd || 0)}</b>`,
    `🚨 នៅជាប់នឹងអ្នកដឹក៖ <b>${fmt(s.totalPendingCodUsd || 0)}</b> (${fmtKHR(s.totalPendingCodUsd || 0, rate)})`,
  ];

  if (drivers.length > 0) {
    lines.push(`----------------------------------------`);
    drivers.forEach((d, idx) => {
      lines.push(
        `  ${idx + 1}. <b>${escTg(d.driverName)}</b> (${d.tripsCount} ជើង) — ប្រគល់ ${fmt(d.collectedCodUsd)} | នៅជាប់ <b>${fmt(d.pendingCodUsd)}</b>`,
      );
    });
  }
  return lines.join("\n");
}

// ============================================================================
// DEPOT SHIFT DRAWER HANDOVER & OWNER COMBINED (MART + DEPOT) BRIEF
// ============================================================================

export function printDepotShiftHandoverSlip(shiftRecord, depotSettings = null) {
  if (!shiftRecord) return;
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const variance = round2(Number(shiftRecord.variance_usd || 0));
  const varianceLabel =
    Math.abs(variance) < 0.01
      ? "ត្រូវគ្នា ($0.00)"
      : `${variance > 0 ? "+" : "-"}${fmt(Math.abs(variance))} (${variance > 0 ? "លើស" : "ខ្វះ"})`;

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">${escapePrintHtml(info.nameKm)}</div>
          <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">បង្កាន់ដៃបិទវេនថតលុយ / SHIFT CLOSE</div>
          <div class="sub" style="text-align:right;">#${escapePrintHtml(shiftRecord.id || "")}</div>
        </div>
      </div>
      <div class="meta-grid">
        <div>
          <div><strong>បុគ្គលិក៖</strong> ${escapePrintHtml(shiftRecord.cashier_name || "-")}</div>
          <div><strong>ម៉ោងបើកវេន៖</strong> ${escapePrintHtml(formatCambodiaDateTime(shiftRecord.opened_at, "en"))}</div>
        </div>
        <div>
          <div><strong>ម៉ោងបិទវេន៖</strong> ${escapePrintHtml(formatCambodiaDateTime(shiftRecord.closed_at || new Date().toISOString(), "en"))}</div>
          <div><strong>វិក្កយបត្រក្នុងវេន៖</strong> ${Number(shiftRecord.orders_count || 0)}</div>
        </div>
      </div>
      <table>
        <tbody>
          <tr><td>ប្រាក់បម្រុងបើកថត (Opening Float)</td><td class="num"><strong>${escapePrintHtml(fmt(shiftRecord.opening_float_usd || 0))}</strong></td></tr>
          <tr><td>សាច់ប្រាក់ប្រមូលបាន (Cash In)</td><td class="num"><strong>+${escapePrintHtml(fmt(shiftRecord.cash_collected_usd || 0))}</strong></td></tr>
          <tr><td>ចំណាយសាច់ប្រាក់ក្នុងវេន (Cash Expenses)</td><td class="num"><strong>-${escapePrintHtml(fmt(shiftRecord.expenses_usd || 0))}</strong></td></tr>
          <tr><td><strong>សាច់ប្រាក់ត្រូវមានក្នុងថត (Expected Cash)</strong></td><td class="num"><strong>${escapePrintHtml(fmt(shiftRecord.expected_cash_usd || 0))}</strong></td></tr>
          <tr><td><strong>សាច់ប្រាក់រាប់ជាក់ស្តែង (Counted USD + KHR)</strong></td><td class="num"><strong>${escapePrintHtml(fmt(shiftRecord.counted_total_usd || 0))} (${escapePrintHtml(fmtKHR(shiftRecord.counted_total_usd || 0, rate))})</strong></td></tr>
          <tr><td><strong>ភាពខុសគ្នា (Over / Short)</strong></td><td class="num"><strong>${escapePrintHtml(varianceLabel)}</strong></td></tr>
          <tr><td>ទទួលតាម ABA / KHQR (ផ្ទៀងផ្ទាត់ធនាគារ)</td><td class="num">${escapePrintHtml(fmt(shiftRecord.bank_collected_usd || 0))}</td></tr>
        </tbody>
      </table>
      ${shiftRecord.notes ? `<div style="margin-top:8px;font-size:11px;"><strong>កំណត់ចំណាំ៖</strong> ${escapePrintHtml(shiftRecord.notes)}</div>` : ""}
      <div class="sigs">
        <div><div class="sig-line">អ្នកគិតលុយប្រចាំវេន</div></div>
        <div></div>
        <div><div class="sig-line">ម្ចាស់ដេប៉ូ / អ្នកទទួលប្រាក់</div></div>
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A5 portrait; margin: 8mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
    docTitle: `បង្កាន់ដៃបិទវេន-${shiftRecord.id || ""}`,
  });
}

export function formatDepotShiftClosingTelegram(shiftRecord, depotSettings = null) {
  const info = getHeaderInfo(depotSettings);
  const variance = round2(Number(shiftRecord?.variance_usd || 0));
  const varianceText =
    Math.abs(variance) < 0.01
      ? "ត្រូវគ្នា ($0.00)"
      : `${variance > 0 ? "+" : "-"}${fmt(Math.abs(variance))} (${variance > 0 ? "លើសប្រាក់" : "ខ្វះប្រាក់"})`;

  const lines = [
    `🏗️ <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — របាយការណ៍បិទវេនថតលុយ (${escTg(shiftRecord?.id || "")})</b>`,
    `📞 ទូរស័ព្ទដេប៉ូ៖ ${escTg(info.phone)}`,
    `👤 បុគ្គលិក៖ <b>${escTg(shiftRecord?.cashier_name || "បុគ្គលិក")}</b>`,
    `🟢 បើកវេន៖ ${escTg(formatCambodiaDateTime(shiftRecord?.opened_at, "en"))}`,
    `🔴 បិទវេន៖ ${escTg(formatCambodiaDateTime(shiftRecord?.closed_at || new Date().toISOString(), "en"))}`,
    `----------------------------------------`,
    `💵 បើកថត៖ ${fmt(shiftRecord?.opening_float_usd || 0)}`,
    `💰 សាច់ប្រាក់ប្រមូលបាន៖ +${fmt(shiftRecord?.cash_collected_usd || 0)}`,
    `💸 ចំណាយសាច់ប្រាក់ក្នុងវេន៖ -${fmt(shiftRecord?.expenses_usd || 0)}`,
    `🏦 ABA / KHQR ក្នុងវេន៖ ${fmt(shiftRecord?.bank_collected_usd || 0)}`,
    `----------------------------------------`,
    `📦 ត្រូវមានក្នុងថត៖ <b>${fmt(shiftRecord?.expected_cash_usd || 0)}</b>`,
    `🧮 រាប់ជាក់ស្តែង៖ <b>${fmt(shiftRecord?.counted_total_usd || 0)}</b>`,
    `⚖️ ភាពខុសគ្នា៖ <b>${varianceText}</b>`,
  ];
  if (shiftRecord?.notes) lines.push(`📝 កំណត់ចំណាំ៖ ${escTg(shiftRecord.notes)}`);
  return lines.join("\n");
}

export function printOwnerCombinedBrief(combined, { periodLabel = "", depotSettings = null } = {}) {
  if (!combined) return;
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const c = combined.combined;
  const m = combined.mart;
  const d = combined.depot;

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">SOPHEA MART + ${escapePrintHtml(info.nameEn)}</div>
          <div class="sub">របាយការណ៍សង្ខេបរួមសម្រាប់ម្ចាស់អាជីវកម្ម (Owner Combined Brief)</div>
        </div>
        <div>
          <div class="doc-title">COMBINED EXECUTIVE BRIEF</div>
          <div class="sub" style="text-align:right;">${escapePrintHtml(periodLabel || combined.dateRef)}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>សូចនាករហិរញ្ញវត្ថុ (Metric)</th>
            <th class="num">Sophea Mart</th>
            <th class="num">${escapePrintHtml(info.nameKm)}</th>
            <th class="num">សរុបរួម (Combined)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>ការលក់ / វិក្កយបត្រសរុប</td>
            <td class="num">${escapePrintHtml(fmt(m.revenueUsd))} (${m.ordersCount})</td>
            <td class="num">${escapePrintHtml(fmt(d.salesUsd))} (${d.invoicesCount})</td>
            <td class="num"><strong>${escapePrintHtml(fmt(c.salesUsd))}</strong></td>
          </tr>
          <tr>
            <td>ប្រាក់ប្រមូលបានពិតប្រាកដ (Cash + Bank)</td>
            <td class="num">${escapePrintHtml(fmt(m.revenueUsd))}</td>
            <td class="num">${escapePrintHtml(fmt(d.collectedUsd))}</td>
            <td class="num"><strong>${escapePrintHtml(fmt(c.cashInUsd))}</strong></td>
          </tr>
          <tr>
            <td>សាច់ប្រាក់ / ABA KHQR</td>
            <td class="num">${escapePrintHtml(fmt(m.cashUsd))} / ${escapePrintHtml(fmt(m.bankUsd))}</td>
            <td class="num">${escapePrintHtml(fmt(d.cashUsd))} / ${escapePrintHtml(fmt(d.bankUsd))}</td>
            <td class="num"><strong>${escapePrintHtml(fmt(c.cashUsd))} / ${escapePrintHtml(fmt(c.bankUsd))}</strong></td>
          </tr>
          <tr>
            <td>បំណុលអតិថិជនមិនទាន់សង (Receivables)</td>
            <td class="num">${escapePrintHtml(fmt(m.receivablesUsd))}</td>
            <td class="num">${escapePrintHtml(fmt(d.receivablesUsd))}</td>
            <td class="num"><strong>${escapePrintHtml(fmt(c.receivablesUsd))}</strong></td>
          </tr>
          <tr>
            <td>បំណុលជំពាក់រោងចក្រ (Supplier Payables)</td>
            <td class="num">—</td>
            <td class="num">${escapePrintHtml(fmt(d.supplierPayableUsd))}</td>
            <td class="num"><strong>${escapePrintHtml(fmt(c.supplierPayableUsd))}</strong></td>
          </tr>
          <tr>
            <td>តម្លៃស្តុកទំនិញសរុប (Inventory Assets)</td>
            <td class="num">${escapePrintHtml(fmt(m.stockValueUsd))}</td>
            <td class="num">${escapePrintHtml(fmt(d.stockValueUsd))}</td>
            <td class="num"><strong>${escapePrintHtml(fmt(c.inventoryUsd))}</strong></td>
          </tr>
        </tbody>
      </table>

      <div class="totals">
        <div class="t-row"><span>ចំណែកចំណូល (Mart / Depot)៖</span><span>${c.martSharePct}% / ${c.depotSharePct}%</span></div>
        <div class="t-row due"><span>ប្រាក់ចូលសរុបទាំង ២ ហាង៖</span><span>${escapePrintHtml(fmt(c.cashInUsd))} (${escapePrintHtml(fmtKHR(c.cashInUsd, rate))})</span></div>
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 10mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
    docTitle: `របាយការណ៍សង្ខេបរួម-${periodLabel || combined.dateRef || ""}`,
  });
}

export function formatOwnerCombinedBriefTelegram(
  combined,
  { periodLabel = "", depotSettings = null } = {},
) {
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const c = combined?.combined || {};
  const m = combined?.mart || {};
  const d = combined?.depot || {};

  return [
    `📊 <b>[SOPHEA MART + ដេប៉ូ សុខលាង] — របាយការណ៍សង្ខេបម្ចាស់អាជីវកម្ម (${escTg(periodLabel || combined?.dateRef || "")})</b>`,
    `----------------------------------------`,
    `🛒 <b>Sophea Mart</b>៖ ${fmt(m.revenueUsd || 0)} (${m.ordersCount || 0} វិក្កយបត្រ)`,
    `  • សាច់ប្រាក់ ${fmt(m.cashUsd || 0)} | ABA ${fmt(m.bankUsd || 0)} | ជំពាក់ ${fmt(m.receivablesUsd || 0)}`,
    `🏗️ <b>${escTg(info.nameKm)}</b>៖ លក់ ${fmt(d.salesUsd || 0)} | ប្រមូលបាន ${fmt(d.collectedUsd || 0)}`,
    `  • ចំណេញសុទ្ធដេប៉ូ ${fmt(d.netProfitUsd || 0)} | ចំណាយ -${fmt(d.expensesUsd || 0)}`,
    `  • ជំពាក់អតិថិជន ${fmt(d.receivablesUsd || 0)} | ជំពាក់រោងចក្រ ${fmt(d.supplierPayableUsd || 0)}`,
    `----------------------------------------`,
    `💰 <b>ប្រាក់ចូលសរុបទាំង ២ ហាង៖ ${fmt(c.cashInUsd || 0)}</b> (${fmtKHR(c.cashInUsd || 0, rate)})`,
    `💳 បំណុលត្រូវទារសរុប៖ <b>${fmt(c.receivablesUsd || 0)}</b>`,
    `📦 តម្លៃស្តុកសរុបទាំង ២ ហាង៖ <b>${fmt(c.inventoryUsd || 0)}</b>`,
  ].join("\n");
}

export function formatDepotCreditAccountTelegram(acc, { ageLabel = "", interestRuleLabel = "" } = {}) {
  if (!acc) return "";
  return [
    `📒 <b>[ដេប៉ូ សុខលាង] — សៀវភៅជំពាក់${ageLabel ? ` (បំណុល ${escTg(ageLabel)})` : ""}</b>`,
    `👤 កូនបំណុល៖ <b>${escTg(acc.name)}</b>${acc.phone ? ` (${escTg(acc.phone)})` : ""}`,
    acc.siteLocation ? `📍 ទីតាំង៖ ${escTg(acc.siteLocation)}` : null,
    acc.guarantorName ? `🛡️ អ្នកធានា៖ ${escTg(acc.guarantorName)} ${escTg(acc.guarantorPhone || "")}` : null,
    acc.oldestUnpaidDate ? `📅 ជំពាក់តាំងពី៖ ${escTg(acc.oldestUnpaidDate)}` : null,
    acc.nextDueDate ? `⏰ ថ្ងៃសន្យាសង៖ ${escTg(acc.nextDueDate)}` : null,
    `----------------------------------------`,
    `➕ ឥណពន្ធសរុប (ទិញជំពាក់)៖ ${fmt(acc.totalDebitUsd)}`,
    `➖ បានសងសរុប៖ ${fmt(acc.totalCreditPaidUsd)}`,
    `🚨 នៅជំពាក់ប្រាក់ដើម៖ <b>${fmt(acc.balanceDueUsd)}</b> (${fmtKHR(acc.balanceDueUsd)})`,
    acc.accruedInterestUsd > 0.009
      ? `📈 ការប្រាក់កើតឡើង${interestRuleLabel ? ` (${escTg(interestRuleLabel)})` : ""}៖ +${fmt(acc.accruedInterestUsd)} → សរុបរួម <b>${fmt(acc.totalPayableWithInterestUsd)}</b> (${fmtKHR(acc.totalPayableWithInterestUsd)})`
      : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export function formatDepotTelegramTestMessage(depotSettings = null) {
  const info = getHeaderInfo(depotSettings);
  return [
    `🏗️ <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — សាកល្បងការភ្ជាប់ Telegram</b>`,
    `🏪 ដេប៉ូ៖ ${escTg(info.nameKm)}`,
    `📞 ទូរស័ព្ទ៖ ${escTg(info.phone)}`,
    `✅ ការភ្ជាប់ដំណើរការល្អ ១០០%!`,
  ].join("\n");
}
