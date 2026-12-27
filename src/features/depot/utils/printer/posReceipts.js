import { fmt, fmtKHR, getRuntimeExchangeRate } from "../../../../shared/utils/currency.js";
import { escapePrintHtml, loadPrinterPrefs, printHtmlIsolated, printReceiptBluetooth } from "../../../../shared/utils/thermalPrinter.js";
import { formatCambodiaDateTime } from "../../../mart/utils/product.js";
import { round2 } from "../depot.js";
import { formatKhmerDateTime, khName, khUnit, escTg, buildDepotDocCss, resolvePrintFontScale, getHeaderInfo } from "./common.js";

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
    bodyCss: buildDepotDocCss(resolvePrintFontScale(depotSettings)),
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
