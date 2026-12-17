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
import { round2 } from "./depot";
import {
  getEffectiveDepotKhqrConfig,
  loadLocalDepotSettings,
} from "./depotSettings";
import { buildDynamicKhqr } from "./khqr";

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
  };
}

/**
 * Prints a formal A4/A5 Khmer + English Sokleang Depot Invoice or Quotation.
 */
export function printDepotOrderDocument(order, { paper = "A4", depotSettings = null } = {}) {
  if (!order) return;
  const info = getHeaderInfo(depotSettings);
  const isQuote = order.doc_type === "quotation";
  const items = Array.isArray(order.items) ? order.items : [];
  const totalUsd = round2(Number(order.total_usd || 0));
  const paidUsd = round2(Number(order.paid_usd || 0));
  const balanceUsd = round2(Math.max(0, totalUsd - paidUsd));
  const rate = getRuntimeExchangeRate();

  const rowsHtml = items
    .map((it, i) => {
      const qty = Number(it.qty_ordered || 0);
      return `
        <tr>
          <td class="center">${i + 1}</td>
          <td>
            <strong>${escapePrintHtml(it.name || "")}</strong>
            ${it.spec ? `<div class="sub">${escapePrintHtml(it.spec)}</div>` : ""}
          </td>
          <td class="center">${escapePrintHtml(it.sale_unit || it.base_unit || "")}</td>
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
          <div class="brand">${escapePrintHtml(info.nameKm)} (${escapePrintHtml(info.nameEn)})</div>
          <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
          <div class="sub">${escapePrintHtml(info.tagline)}</div>
        </div>
        <div>
          <div class="doc-title">${isQuote ? "សម្រង់តម្លៃ / QUOTATION" : "វិក្កយបត្រលក់ / INVOICE"}</div>
          <div class="doc-code">#${escapePrintHtml(order.id)}</div>
          <div class="sub" style="text-align:right;">${escapePrintHtml(formatCambodiaDateTime(order.created_at || new Date().toISOString(), "en"))}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div><strong>អតិថិជន / មេជាង៖</strong> ${escapePrintHtml(order.customer_name || "អតិថិជនទូទៅ")}</div>
          ${order.customer_phone ? `<div><strong>ទូរស័ព្ទ៖</strong> ${escapePrintHtml(order.customer_phone)}</div>` : ""}
        </div>
        <div>
          <div><strong>ទីតាំងដឹកជញ្ជូន / ការដ្ឋាន៖</strong> ${escapePrintHtml(order.site_location || "យកនៅដេប៉ូផ្ទាល់")}</div>
          <div><strong>កម្រិតតម្លៃ៖</strong> ${
            order.price_tier === "contractor" ? "តម្លៃមេជាង" : "តម្លៃលក់រាយ"
          }</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="center" style="width:28px;">ល.រ</th>
            <th>បរិយាយមុខទំនិញ (Material)</th>
            <th class="center">ឯកតា</th>
            <th class="num">ចំនួន</th>
            <th class="num">តម្លៃរាយ</th>
            <th class="num">សរុប (USD)</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div class="totals">
        <div class="t-row"><span>សរុបទំនិញ (Subtotal):</span><span>${escapePrintHtml(fmt(order.subtotal_usd))}</span></div>
        ${Number(order.discount_usd || 0) > 0 ? `<div class="t-row"><span>បញ្ចុះតម្លៃ (Discount):</span><span>-${escapePrintHtml(fmt(order.discount_usd))}</span></div>` : ""}
        ${Number(order.delivery_fee_usd || 0) > 0 ? `<div class="t-row"><span>ថ្លៃដឹកជញ្ជូន (Delivery):</span><span>${escapePrintHtml(fmt(order.delivery_fee_usd))}</span></div>` : ""}
        <div class="t-row bold"><span>សរុបរួម (USD):</span><span>${escapePrintHtml(fmt(totalUsd))}</span></div>
        <div class="t-row"><span>សរុបជារៀល (1$=${rate.toLocaleString()}៛):</span><strong>${escapePrintHtml(fmtKHR(totalUsd, rate))}</strong></div>
        ${
          !isQuote
            ? `
          <div class="t-row"><span>ប្រាក់កក់ / បានបង់ (Paid):</span><span>${escapePrintHtml(fmt(paidUsd))}</span></div>
          <div class="t-row due"><span>នៅខ្វះ (Balance Due):</span><span>${escapePrintHtml(fmt(balanceUsd))} (${escapePrintHtml(fmtKHR(balanceUsd, rate))})</span></div>
        `
            : ""
        }
      </div>

      ${order.notes ? `<div class="note-box"><strong>កំណត់ចំណាំ៖</strong> ${escapePrintHtml(order.notes)}</div>` : ""}
      ${isQuote ? `<div class="note-box">តម្លៃដែក និងស៊ីម៉ង់ត៍អាចប្រែប្រួលតាមទីផ្សារ។ សម្រង់តម្លៃនេះមានសុពលភាព ៣ ថ្ងៃ។</div>` : ""}

      <div class="sigs">
        <div><div class="sig-line">អ្នកលក់ / ដេប៉ូ (Seller)</div></div>
        <div><div class="sig-line">អ្នកដឹកជញ្ជូន (Driver)</div></div>
        <div><div class="sig-line">អ្នកទទួលទំនិញ (Receiver)</div></div>
      </div>
      <div class="foot-note">${escapePrintHtml(info.footer)}</div>
    </div>
  `;

  printHtmlIsolated({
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
        <div class="it-name">${escapePrintHtml(it.name || "")}</div>
        <div class="it-line">
          <span>${it.qty_ordered} ${escapePrintHtml(it.sale_unit || it.base_unit || "")} × ${escapePrintHtml(fmt(it.unit_price_usd))}</span>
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
        <div class="sub">${escapePrintHtml(info.nameEn)} • ${escapePrintHtml(info.phone)}</div>
        <div class="sub">${escapePrintHtml(info.address)}</div>
      </div>
      <div class="hr"></div>
      <div class="row"><span>លេខ៖ <strong>#${escapePrintHtml(order.id)}</strong></span><span>${escapePrintHtml(formatCambodiaDateTime(order.created_at || new Date().toISOString(), "en"))}</span></div>
      <div class="row"><span>អតិថិជន៖ ${escapePrintHtml(order.customer_name || "អតិថិជនទូទៅ")}</span></div>
      <div class="hr"></div>
      ${rowsHtml}
      <div class="hr"></div>
      ${Number(order.discount_usd || 0) > 0 ? `<div class="row"><span>បញ្ចុះតម្លៃ</span><span>-${escapePrintHtml(fmt(order.discount_usd))}</span></div>` : ""}
      ${Number(order.delivery_fee_usd || 0) > 0 ? `<div class="row"><span>ថ្លៃដឹកជញ្ជូន</span><span>${escapePrintHtml(fmt(order.delivery_fee_usd))}</span></div>` : ""}
      <div class="row big"><span>សរុប (USD)</span><span>${escapePrintHtml(fmt(totalUsd))}</span></div>
      <div class="row"><span>សរុប (KHR)</span><strong>${escapePrintHtml(fmtKHR(totalUsd, rate))}</strong></div>
      <div class="row"><span>បានបង់ (${order.payment_method === "bank" ? "KHQR" : order.payment_method === "credit" ? "ជំពាក់" : "សាច់ប្រាក់"})</span><span>${escapePrintHtml(fmt(paidUsd))}</span></div>
      ${balanceUsd > 0.009 ? `<div class="row"><strong>នៅខ្វះ (Due)</strong><strong>${escapePrintHtml(fmt(balanceUsd))}</strong></div>` : ""}
      ${changeUsd > 0.004 ? `<div class="row"><span>ប្រាក់អាប់</span><strong>${escapePrintHtml(fmt(changeUsd))} (${Math.round(changeKhr).toLocaleString()}៛)</strong></div>` : ""}
      <div class="hr"></div>
      <div class="foot">${escapePrintHtml(info.footer)}</div>
    </div>
  `;

  printHtmlIsolated({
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
          <strong style="font-size:12.5px;">${escapePrintHtml(it.name || "")}</strong>
          ${it.spec ? `<div class="sub">${escapePrintHtml(it.spec)}</div>` : ""}
        </td>
        <td class="num" style="font-size:13px;"><strong>${it.qty_ordered ?? 0}</strong></td>
        <td class="center"><strong>${escapePrintHtml(it.sale_unit || it.base_unit || "")}</strong></td>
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
          <div class="sub">${escapePrintHtml(info.nameEn)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">ប័ណ្ណរៀបទំនិញដឹកជញ្ជូន / DRIVER PICK-LIST</div>
          <div class="doc-code">#${escapePrintHtml(order.id)}</div>
          <div class="sub" style="text-align:right;">${escapePrintHtml(formatCambodiaDateTime(order.created_at || new Date().toISOString(), "en"))}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div><strong>អតិថិជន / មេជាង៖</strong> ${escapePrintHtml(order.customer_name || "អតិថិជនទូទៅ")}</div>
          ${order.customer_phone ? `<div><strong>ទូរស័ព្ទអតិថិជន៖</strong> <strong>${escapePrintHtml(order.customer_phone)}</strong></div>` : ""}
          <div><strong>ទីតាំងដឹកជញ្ជូន៖</strong> ${escapePrintHtml(order.site_location || "-")}</div>
        </div>
        <div>
          <div><strong>អ្នកដឹកជញ្ជូន (Driver)៖</strong> ${escapePrintHtml(driverName || "-")}</div>
          <div><strong>រថយន្ត / ផ្លាកលេខ៖</strong> ${escapePrintHtml(vehicleInfo || "-")}</div>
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
               <strong>💵 ប្រាក់ត្រូវប្រមូលពីអតិថិជន (COD)៖ ${escapePrintHtml(fmt(balUsd))} (${escapePrintHtml(fmtKHR(balUsd, rate))})</strong>
             </div>`
          : showCod
            ? `<div class="note-box" style="border-color:#047857;background:#ecfdf5;color:#065f46;">
                 <strong>✅ អតិថិជនបានទូទាត់ប្រាក់រួចរាល់ — មិនបាច់យកប្រាក់ទេ (Paid Full)</strong>
               </div>`
            : ""
      }
      ${
        driverNote || order.notes
          ? `<div class="note-box"><strong>កំណត់ចំណាំ៖</strong> ${escapePrintHtml([driverNote, order.notes].filter(Boolean).join(" • "))}</div>`
          : ""
      }

      <div class="sigs">
        <div><div class="sig-line">អ្នករៀបទំនិញ (Loader)</div></div>
        <div><div class="sig-line">អ្នកដឹកជញ្ជូន (Driver)</div></div>
        <div><div class="sig-line">អតិថិជនទទួល (Receiver)</div></div>
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A5 portrait; margin: 6mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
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

  // Estimate height cleanly
  const rowH = 54;
  const noteLines = driverNote || order.notes ? 1 : 0;
  const H = 370 + Math.max(1, items.length) * rowH + (showCod ? 86 : 20) + noteLines * 56 + 70;

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  // Clean white card canvas
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Dark slate header band
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, 114);
  ctx.fillStyle = "#d97706";
  ctx.fillRect(0, 114, W, 5);

  ctx.fillStyle = "#ffffff";
  ctx.font = '800 26px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(info.nameKm, PAD, 48);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = '600 16px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`ប័ណ្ណរៀបទំនិញសម្រាប់អ្នកដឹក (DRIVER PICK-LIST) • ${info.phone}`, PAD, 82);

  ctx.textAlign = "right";
  ctx.fillStyle = "#fbbf24";
  ctx.font = "800 20px ui-monospace, monospace";
  ctx.fillText(`#${order.id}`, W - PAD, 48);
  ctx.fillStyle = "#94a3b8";
  ctx.font = '600 15px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    formatCambodiaDateTime(order.created_at || new Date().toISOString(), "en"),
    W - PAD,
    82,
  );
  ctx.textAlign = "left";

  // Customer & Driver Meta Box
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
    `📍 ទីតាំង៖ ${order.site_location || "យកនៅដេប៉ូផ្ទាល់"}`,
    PAD + 18,
    y + 70,
    W - PAD * 2 - 36,
  );
  ctx.fillText(
    `🚚 អ្នកដឹក៖ ${driverName || "—"}   |   រថយន្ត៖ ${vehicleInfo || "—"}   |   សរុប ${items.length} មុខ`,
    PAD + 18,
    y + 106,
    W - PAD * 2 - 36,
  );

  // Table header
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

  // Items Checklist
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

    // Checkbox square
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2;
    ctx.strokeRect(PAD + 14, y + 17, 18, 18);

    // Item name
    ctx.fillStyle = "#0f172a";
    ctx.font = lineFont;
    const label = `${idx + 1}. ${it.name || ""}${it.spec ? ` (${it.spec})` : ""}`;
    ctx.fillText(label, PAD + 46, y + 34, W - PAD * 2 - 235);

    // Qty + Unit on right
    ctx.textAlign = "right";
    ctx.fillStyle = "#0f172a";
    ctx.font = boldFont;
    const qtyText = `${it.qty_ordered ?? 0} ${it.sale_unit || it.base_unit || ""}`;
    ctx.fillText(
      hidePrices ? qtyText : `${qtyText} • ${fmt(it.line_total_usd)}`,
      W - PAD - 14,
      y + 34,
    );
    ctx.textAlign = "left";
    y += rowH;
  });

  // COD Banner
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
        ? `💵 ប្រាក់ត្រូវប្រមូល (COD)៖ ${fmt(balUsd)} (${fmtKHR(balUsd, rate)})`
        : "✅ អតិថិជនបានទូទាត់ពេញរួចរាល់ — មិនបាច់យកប្រាក់ទេ",
      PAD + 18,
      y + 37,
      W - PAD * 2 - 36,
    );
    y += 74;
  }

  // Note line
  const fullNote = [driverNote, order.notes].filter(Boolean).join(" • ");
  if (fullNote) {
    ctx.fillStyle = "#475569";
    ctx.font = subFont;
    ctx.fillText(`📝 ចំណាំ៖ ${fullNote}`, PAD + 4, y + 22, W - PAD * 2 - 8);
    y += 42;
  }

  // Footer
  ctx.fillStyle = "#94a3b8";
  ctx.font = '600 14px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.fillText(`${info.nameKm} • ${info.address} • ${info.phone}`, W / 2, H - 22);
  ctx.textAlign = "left";

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return { shared: false, downloaded: false };
  const fileName = `driver-picklist-${order.id}.png`;

  try {
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `${info.nameEn} — #${order.id}`,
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
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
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
export async function shareOrDownloadDepotOrderImage(order, { depotSettings = null } = {}) {
  if (!order || typeof document === "undefined") return { shared: false, downloaded: false };
  const info = getHeaderInfo(depotSettings);
  const isQuote = order.doc_type === "quotation";
  const items = Array.isArray(order.items) ? order.items : [];
  const totalUsd = round2(Number(order.total_usd || 0));
  const paidUsd = round2(Number(order.paid_usd || 0));
  const balanceUsd = round2(Math.max(0, totalUsd - paidUsd));
  const rate = getRuntimeExchangeRate();

  const qrAmountUsd = isQuote ? totalUsd : balanceUsd;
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

  const W = 780;
  const PAD = 34;
  const rowH = 50;
  const hasNote = Boolean(order.notes);
  const bottomBlockH = qrAsset ? 248 : 190;
  const H = 355 + Math.max(1, items.length) * rowH + bottomBlockH + (hasNote ? 48 : 0) + 56;

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  // Clean White Paper Background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Executive Dark Slate Header + Subtle Warm Amber Bar
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, 118);
  ctx.fillStyle = "#d97706";
  ctx.fillRect(0, 118, W, 5);

  ctx.fillStyle = "#ffffff";
  ctx.font = '800 25px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(info.nameKm, PAD, 48, 455);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = '600 15px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`${info.nameEn} • ${info.address}`, PAD, 76, 455);
  ctx.fillText(`📞 ${info.phone}`, PAD, 100, 455);

  ctx.textAlign = "right";
  ctx.fillStyle = "#fbbf24";
  ctx.font = '800 20px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(isQuote ? "សម្រង់តម្លៃ" : "វិក្កយបត្រលក់", W - PAD, 46);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 17px ui-monospace, monospace";
  ctx.fillText(`#${order.id}`, W - PAD, 75);
  ctx.fillStyle = "#94a3b8";
  ctx.font = '500 14px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    formatCambodiaDateTime(order.created_at || new Date().toISOString(), "en"),
    W - PAD,
    100,
  );
  ctx.textAlign = "left";

  // Customer & Site Info Box
  let y = 144;
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 104, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = '700 19px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `អតិថិជន៖ ${order.customer_name || "អតិថិជនទូទៅ"}${order.customer_phone ? `  •  ${order.customer_phone}` : ""}`,
    PAD + 18,
    y + 34,
    W - PAD * 2 - 36,
  );
  ctx.fillStyle = "#475569";
  ctx.font = '500 16px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `📍 ទីតាំង៖ ${order.site_location || "យកនៅដេប៉ូផ្ទាល់"}`,
    PAD + 18,
    y + 66,
    W - PAD * 2 - 36,
  );
  ctx.fillStyle = "#64748b";
  ctx.font = '600 14px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `កម្រិតតម្លៃ៖ ${order.price_tier === "contractor" ? "តម្លៃមេជាង" : "តម្លៃលក់រាយ"}  •  អត្រាប្តូរប្រាក់ 1$ = ${rate.toLocaleString()}៛`,
    PAD + 18,
    y + 92,
  );

  // Table Header
  y += 126;
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(PAD, y, W - PAD * 2, 40);
  ctx.fillStyle = "#475569";
  ctx.font = '700 15px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("ល.រ   បរិយាយមុខសម្ភារៈ", PAD + 14, y + 26);
  ctx.textAlign = "right";
  ctx.fillText("ចំនួន", W - PAD - 200, y + 26);
  ctx.fillText("តម្លៃរាយ", W - PAD - 108, y + 26);
  ctx.fillText("សរុប", W - PAD - 14, y + 26);
  ctx.textAlign = "left";
  y += 40;

  // Items Rows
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
    ctx.font = '600 17px "Noto Sans Khmer", system-ui, sans-serif';
    const itemTitle = `${idx + 1}. ${it.name || ""}${it.spec ? ` (${it.spec})` : ""}`;
    ctx.fillText(itemTitle, PAD + 14, y + 31, W - PAD * 2 - 295);

    ctx.textAlign = "right";
    ctx.fillStyle = "#334155";
    ctx.font = '600 16px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(`${it.qty_ordered ?? 0} ${it.sale_unit || it.base_unit || ""}`, W - PAD - 200, y + 31);
    ctx.fillText(fmt(it.unit_price_usd), W - PAD - 108, y + 31);
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 17px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(fmt(it.line_total_usd), W - PAD - 14, y + 31);
    ctx.textAlign = "left";
    y += rowH;
  });

  // Bottom Split: Left = KHQR Card (or Paid Stamp), Right = Financial Totals
  y += 22;
  const leftW = 248;
  if (qrAsset) {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(PAD, y, leftW, 224, 14);
    ctx.fill();
    ctx.stroke();

    // KHQR red bar
    ctx.fillStyle = "#E1232E";
    ctx.beginPath();
    ctx.roundRect(PAD, y, leftW, 34, [14, 14, 0, 0]);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 15px system-ui, sans-serif";
    ctx.fillText("KHQR • ABA / Bakong", PAD + 14, y + 23);

    ctx.drawImage(qrAsset.canvas, PAD + (leftW - 146) / 2, y + 42, 146, 146);

    ctx.textAlign = "center";
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 14px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      `ស្កេនបង់៖ ${fmt(qrAmountUsd)}`,
      PAD + leftW / 2,
      y + 209,
    );
    ctx.textAlign = "left";
  } else if (!isQuote && balanceUsd <= 0.009) {
    ctx.fillStyle = "#ecfdf5";
    ctx.strokeStyle = "#10b981";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(PAD, y, leftW, 92, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#047857";
    ctx.font = '800 18px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("✅ បានទូទាត់ពេញ", PAD + 18, y + 40);
    ctx.font = '600 14px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("PAID IN FULL • សូមអរគុណ!", PAD + 18, y + 68);
  }

  // Right Totals Column
  const totX = PAD + leftW + 26;
  const totW = W - PAD - totX;
  let ty = y + 24;
  const drawTotalRow = (label, val, opts = {}) => {
    ctx.fillStyle = opts.labelColor || "#475569";
    ctx.font = opts.bold
      ? '800 20px "Noto Sans Khmer", system-ui, sans-serif'
      : '600 16px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(label, totX, ty);
    ctx.textAlign = "right";
    ctx.fillStyle = opts.valColor || "#0f172a";
    ctx.font = opts.bold
      ? '800 22px "Noto Sans Khmer", system-ui, sans-serif'
      : '700 17px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(val, totX + totW, ty);
    ctx.textAlign = "left";
    ty += opts.gap || 30;
  };

  drawTotalRow("សរុបទំនិញ (Subtotal)", fmt(order.subtotal_usd));
  if (Number(order.discount_usd || 0) > 0) {
    drawTotalRow("បញ្ចុះតម្លៃ (Discount)", `-${fmt(order.discount_usd)}`);
  }
  if (Number(order.delivery_fee_usd || 0) > 0) {
    drawTotalRow("ថ្លៃដឹកជញ្ជូន (Delivery)", fmt(order.delivery_fee_usd));
  }

  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(totX, ty - 14);
  ctx.lineTo(totX + totW, ty - 14);
  ctx.stroke();
  ty += 12;

  drawTotalRow("សរុបរួម (USD)", fmt(totalUsd), { bold: true, gap: 28 });
  drawTotalRow("សរុបជារៀល (KHR)", fmtKHR(totalUsd, rate), {
    labelColor: "#64748b",
    valColor: "#334155",
    gap: 32,
  });

  if (!isQuote) {
    drawTotalRow("បានបង់ / កក់ (Paid)", fmt(paidUsd), {
      valColor: "#047857",
      gap: 28,
    });
    if (balanceUsd > 0.009) {
      drawTotalRow("នៅខ្វះ (Balance Due)", `${fmt(balanceUsd)}`, {
        bold: true,
        labelColor: "#b91c1c",
        valColor: "#b91c1c",
        gap: 28,
      });
    }
  }

  y += bottomBlockH;
  if (hasNote) {
    ctx.fillStyle = "#475569";
    ctx.font = '500 15px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(`📝 កំណត់ចំណាំ៖ ${order.notes}`, PAD, y, W - PAD * 2);
  }

  // Footer
  ctx.fillStyle = "#94a3b8";
  ctx.font = '600 14px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.fillText(info.footer, W / 2, H - 22, W - PAD * 2);
  ctx.textAlign = "left";

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return { shared: false, downloaded: false };
  const fileName = `${isQuote ? "quotation" : "invoice"}-${order.id}.png`;

  try {
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `${info.nameEn} — #${order.id}`,
        text: `${isQuote ? "សម្រង់តម្លៃ" : "វិក្កយបត្រ"} #${order.id} • ${fmt(totalUsd)}`,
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
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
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
  const activeOrders = (orders || []).filter(
    (o) =>
      o.doc_type === "invoice" &&
      o.status !== "voided" &&
      Number(o.customer_id) === Number(customer.id),
  );

  const rowsHtml = activeOrders
    .map((o, idx) => {
      const bal = round2(Math.max(0, Number(o.total_usd || 0) - Number(o.paid_usd || 0)));
      return `
        <tr>
          <td class="center">${idx + 1}</td>
          <td style="font-family:monospace;">${escapePrintHtml(o.id)}</td>
          <td>${escapePrintHtml(formatCambodiaDateTime(o.created_at, "en"))}</td>
          <td>${escapePrintHtml(o.site_location || "-")}</td>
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
          <div class="brand">${escapePrintHtml(info.nameKm)} (${escapePrintHtml(info.nameEn)})</div>
          <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">តារាងសរុបបំណុល / STATEMENT</div>
          <div class="sub" style="text-align:right;">${escapePrintHtml(formatCambodiaDateTime(new Date().toISOString(), "en"))}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div><strong>មេជាង / អតិថិជន៖</strong> ${escapePrintHtml(customer.name)}</div>
          ${customer.phone ? `<div><strong>ទូរស័ព្ទ៖</strong> ${escapePrintHtml(customer.phone)}</div>` : ""}
        </div>
        <div>
          <div><strong>ការដ្ឋាន៖</strong> ${escapePrintHtml(customer.site_location || "-")}</div>
          <div><strong>វិក្កយបត្រសរុប៖</strong> ${activeOrders.length}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="center" style="width:28px;">ល.រ</th>
            <th>លេខវិក្កយបត្រ</th>
            <th>កាលបរិច្ឆេទ</th>
            <th>ការដ្ឋាន</th>
            <th class="num">សរុប</th>
            <th class="num">បានបង់</th>
            <th class="num">នៅជំពាក់</th>
          </tr>
        </thead>
        <tbody>${rowsHtml || `<tr><td colspan="7" class="center">គ្មានវិក្កយបត្រ</td></tr>`}</tbody>
      </table>

      <div class="totals">
        <div class="t-row"><span>សរុបវិក្កយបត្រទាំងអស់៖</span><span>${escapePrintHtml(fmt(summary.totalBilledUsd || 0))}</span></div>
        <div class="t-row"><span>បានទូទាត់សរុប៖</span><span>${escapePrintHtml(fmt(summary.totalPaidUsd || 0))}</span></div>
        <div class="t-row due"><span>នៅជំពាក់សរុប (USD)៖</span><span>${escapePrintHtml(fmt(summary.balanceDueUsd || 0))}</span></div>
        <div class="t-row"><span>សរុបជារៀល៖</span><strong>${escapePrintHtml(fmtKHR(summary.balanceDueUsd || 0))}</strong></div>
      </div>

      <div class="sigs">
        <div><div class="sig-line">គណនេយ្យដេប៉ូ</div></div>
        <div></div>
        <div><div class="sig-line">អ្នកបញ្ជាក់ / មេជាង</div></div>
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 8mm; }",
    bodyCss: BASE_DOC_CSS,
    html,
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
      `  • ${escTg(it.name)} × <b>${it.qty_ordered} ${escTg(it.sale_unit || it.base_unit || "")}</b> (${fmt(it.line_total_usd)})`,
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
