// Printable A5/A4 Khmer Construction Depot Documents + Khmer Telegram Formatters
// Reuses printHtmlIsolated so printing works on Desktop AND Smartphones!
import { fmt, fmtKHR, getRuntimeExchangeRate } from "./currency";
import { escapePrintHtml, printHtmlIsolated } from "./thermalPrinter";
import { formatCambodiaDateTime } from "./product";
import { round2 } from "./depot";

const escTg = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const BASE_DOC_CSS = `
  .doc { width: 100%; max-width: 196mm; margin: 0 auto; padding: 6mm; color: #0f172a; font-size: 11.5px; line-height: 1.45; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; gap: 12px; }
  .brand { font-size: 18px; font-weight: 800; letter-spacing: 0.02em; }
  .sub { font-size: 10.5px; color: #334155; }
  .doc-title { font-size: 15px; font-weight: 800; text-align: right; color: #0f172a; }
  .doc-code { font-family: ui-monospace, monospace; font-size: 11.5px; font-weight: 700; text-align: right; }
  .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 10px; padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 11px; }
  th, td { border: 1px solid #94a3b8; padding: 5px 6px; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; font-weight: 700; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .center { text-align: center; }
  .totals { margin-top: 10px; margin-left: auto; width: 250px; max-width: 100%; font-size: 11.5px; }
  .t-row { display: flex; justify-content: space-between; padding: 3px 0; }
  .t-row.bold { font-weight: 800; font-size: 13px; border-top: 1.5px solid #0f172a; padding-top: 5px; margin-top: 3px; }
  .t-row.due { font-weight: 800; color: #b91c1c; border-top: 1px dashed #94a3b8; padding-top: 4px; margin-top: 3px; }
  .note-box { margin-top: 10px; padding: 6px 8px; border: 1px dashed #94a3b8; border-radius: 4px; font-size: 10.5px; color: #334155; }
  .sigs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-top: 24px; text-align: center; font-size: 10.5px; }
  .sig-line { border-top: 1px solid #475569; margin-top: 34px; padding-top: 4px; font-weight: 600; }
  .badge { display: inline-block; padding: 2px 7px; border: 1px solid #0f172a; border-radius: 4px; font-size: 10px; font-weight: 700; margin-top: 3px; }
`;

/**
 * Prints a formal A4/A5 Khmer + English Construction Depot Invoice or Quotation.
 */
export function printDepotOrderDocument(order, { paper = "A4" } = {}) {
  if (!order) return;
  const isQuote = order.doc_type === "quotation";
  const items = Array.isArray(order.items) ? order.items : [];
  const totalUsd = round2(Number(order.total_usd || 0));
  const paidUsd = round2(Number(order.paid_usd || 0));
  const balanceUsd = round2(Math.max(0, totalUsd - paidUsd));
  const rate = getRuntimeExchangeRate();

  const rowsHtml = items
    .map((it, i) => {
      const qty = Number(it.qty_ordered || 0);
      const delivered = Number(it.qty_delivered || 0);
      const rem = round2(Math.max(0, qty - delivered));
      return `
        <tr>
          <td class="center">${i + 1}</td>
          <td>
            <strong>${escapePrintHtml(it.name || "")}</strong>
            ${it.spec ? `<div class="sub">${escapePrintHtml(it.spec)}</div>` : ""}
          </td>
          <td class="center">${escapePrintHtml(it.sale_unit || it.base_unit || "")}</td>
          <td class="num"><strong>${qty}</strong></td>
          ${
            !isQuote
              ? `<td class="num">${delivered} / ${rem > 0 ? `នៅសល់ ${rem}` : "គ្រប់"}</td>`
              : ""
          }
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
          <div class="brand">ដេប៉ូលក់គ្រឿងសំណង់ សុខលាង (SOKLEANG DEPOT)</div>
          <div class="sub">ខេត្តព្រៃវែង, កម្ពុជា • ទូរស័ព្ទ៖ 012 239 140</div>
          <div class="sub">ស៊ីម៉ង់ត៍ • ដែកសំណង់ • ខ្សាច់ • ថ្ម • ឥដ្ឋ • ស័ង្កសី • ថ្នាំលាប • គ្រឿងសំណង់គ្រប់ប្រភេទ</div>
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
          <div><strong>ទីតាំងការដ្ឋាន៖</strong> ${escapePrintHtml(order.site_location || "យកនៅដេប៉ូផ្ទាល់")}</div>
          <div><strong>កម្រិតតម្លៃ៖</strong> ${
            order.price_tier === "wholesale"
              ? "តម្លៃបោះដុំ"
              : order.price_tier === "contractor"
                ? "តម្លៃមេជាង"
                : "តម្លៃលក់រាយ"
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
            ${!isQuote ? `<th class="num">ដឹករួច / នៅសល់</th>` : ""}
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
 * Prints a Driver Delivery Note (ប័ណ្ណដឹកជញ្ជូន — ជើងទី X) with optional Hide Prices toggle.
 */
export function printDepotDeliverySlip(delivery, order, { hidePrices = true } = {}) {
  if (!delivery) return;
  const items = Array.isArray(delivery.items) ? delivery.items : [];
  const codUsd = round2(Number(delivery.cod_amount_usd || 0));

  const rowsHtml = items
    .map(
      (it, i) => `
      <tr>
        <td class="center">${i + 1}</td>
        <td>
          <strong>${escapePrintHtml(it.name || "")}</strong>
          ${it.spec ? `<div class="sub">${escapePrintHtml(it.spec)}</div>` : ""}
        </td>
        <td class="center">${escapePrintHtml(it.sale_unit || it.base_unit || "")}</td>
        <td class="num">${it.qty_ordered ?? "-"}</td>
        <td class="num"><strong>${it.qty_sent ?? 0}</strong></td>
        <td class="num">${it.qty_remaining != null ? (it.qty_remaining > 0 ? it.qty_remaining : "គ្រប់") : "-"}</td>
        ${!hidePrices ? `<td class="num">${escapePrintHtml(fmt(it.unit_price_usd))}</td>` : ""}
      </tr>
    `,
    )
    .join("");

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">ដេប៉ូលក់គ្រឿងសំណង់ សុខលាង (SOKLEANG DEPOT)</div>
          <div class="sub">ខេត្តព្រៃវែង • ទូរស័ព្ទដេប៉ូ៖ 012 239 140</div>
        </div>
        <div>
          <div class="doc-title">ប័ណ្ណដឹកជញ្ជូន / DELIVERY NOTE</div>
          <div class="doc-code">${escapePrintHtml(delivery.delivery_code)} • ជើងទី ${delivery.trip_number || 1}</div>
          <div class="sub" style="text-align:right;">វិក្កយបត្រយោង៖ #${escapePrintHtml(delivery.order_id)}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div><strong>អតិថិជន / មេជាង៖</strong> ${escapePrintHtml(order?.customer_name || "-")}</div>
          ${order?.customer_phone ? `<div><strong>ទូរស័ព្ទការដ្ឋាន៖</strong> ${escapePrintHtml(order.customer_phone)}</div>` : ""}
          <div><strong>ទីតាំងដឹកជញ្ជូន៖</strong> ${escapePrintHtml(delivery.site_location || order?.site_location || "-")}</div>
        </div>
        <div>
          <div><strong>អ្នកបើកបរ (Driver)៖</strong> ${escapePrintHtml(delivery.driver_name || "-")}</div>
          <div><strong>ប្រភេទឡាន / ផ្លាកលេខ៖</strong> ${escapePrintHtml(delivery.vehicle_info || "-")}</div>
          <div><strong>កាលបរិច្ឆេទ៖</strong> ${escapePrintHtml(formatCambodiaDateTime(delivery.created_at || new Date().toISOString(), "en"))}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="center" style="width:28px;">ល.រ</th>
            <th>បរិយាយទំនិញ</th>
            <th class="center">ឯកតា</th>
            <th class="num">ចំនួនទិញសរុប</th>
            <th class="num">ដឹកជើងនេះ</th>
            <th class="num">នៅសល់ផ្ញើទុក</th>
            ${!hidePrices ? `<th class="num">តម្លៃរាយ</th>` : ""}
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      ${
        codUsd > 0
          ? `<div class="note-box" style="border-color:#b91c1c;color:#991b1b;">
               <strong>ប្រាក់ត្រូវប្រមូលនៅការដ្ឋាន (COD)៖ ${escapePrintHtml(fmt(codUsd))} (${escapePrintHtml(fmtKHR(codUsd))})</strong>
             </div>`
          : ""
      }
      ${delivery.notes ? `<div class="note-box"><strong>កំណត់ចំណាំ៖</strong> ${escapePrintHtml(delivery.notes)}</div>` : ""}

      <div class="sigs">
        <div><div class="sig-line">អ្នកបញ្ចេញទំនិញ (Depot)</div></div>
        <div><div class="sig-line">អ្នកបើកបរ (Driver)</div></div>
        <div><div class="sig-line">អ្នកទទួលនៅការដ្ឋាន (Site Receiver)</div></div>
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
 * Prints a Contractor Account Statement (តារាងសរុបបំណុលតាមការដ្ឋាន).
 */
export function printContractorStatement(customer, orders = [], summary = {}) {
  if (!customer) return;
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
          <div class="brand">ដេប៉ូលក់គ្រឿងសំណង់ សុខលាង (SOKLEANG DEPOT)</div>
          <div class="sub">ខេត្តព្រៃវែង • ទូរស័ព្ទ៖ 012 239 140</div>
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
// KHMER TELEGRAM FORMATTERS FOR CONSTRUCTION DEPOT
// ============================================================================

export function formatDepotOrderTelegram(order) {
  if (!order) return "";
  const isQuote = order.doc_type === "quotation";
  const items = Array.isArray(order.items) ? order.items : [];
  const totalUsd = round2(Number(order.total_usd || 0));
  const paidUsd = round2(Number(order.paid_usd || 0));
  const balUsd = round2(Math.max(0, totalUsd - paidUsd));

  const lines = [
    isQuote
      ? `📋 <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — សម្រង់តម្លៃ (${escTg(order.id)})</b>`
      : `🏗️ <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — វិក្កយបត្រលក់ (${escTg(order.id)})</b>`,
    `📞 ទូរស័ព្ទដេប៉ូ៖ 012 239 140`,
    `----------------------------------------`,
    `👤 អតិថិជន / មេជាង៖ <b>${escTg(order.customer_name || "អតិថិជនទូទៅ")}</b>`,
  ];
  if (order.customer_phone) lines.push(`📞 ទូរស័ព្ទ៖ ${escTg(order.customer_phone)}`);
  if (order.site_location) lines.push(`📍 ការដ្ឋាន៖ ${escTg(order.site_location)}`);

  lines.push("");
  items.slice(0, 20).forEach((it) => {
    lines.push(
      `  • ${escTg(it.name)} × <b>${it.qty_ordered} ${escTg(it.sale_unit || it.base_unit || "")}</b> (${fmt(it.line_total_usd)})`,
    );
  });
  if (items.length > 20) lines.push(`  • ...និង ${items.length - 20} មុខទៀត`);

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

export function formatDepotDeliveryTelegram(delivery, order) {
  if (!delivery) return "";
  const items = Array.isArray(delivery.items) ? delivery.items : [];
  const lines = [
    `🚚 <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — ប័ណ្ណដឹកជញ្ជូន (${escTg(delivery.delivery_code)})</b>`,
    `🧾 វិក្កយបត្រ៖ <b>#${escTg(delivery.order_id)}</b> • ជើងទី <b>${delivery.trip_number || 1}</b>`,
    `👤 អតិថិជន៖ ${escTg(order?.customer_name || "-")}`,
    `📍 ការដ្ឋាន៖ ${escTg(delivery.site_location || order?.site_location || "-")}`,
    `🚛 ឡាន / អ្នកបើកបរ៖ ${escTg(delivery.vehicle_info || "-")} (${escTg(delivery.driver_name || "-")})`,
    `----------------------------------------`,
  ];
  items.forEach((it) => {
    lines.push(
      `  • ${escTg(it.name)}៖ ដឹក <b>${it.qty_sent} ${escTg(it.sale_unit || "")}</b> (នៅសល់៖ ${it.qty_remaining ?? 0})`,
    );
  });
  if (Number(delivery.cod_amount_usd || 0) > 0) {
    lines.push(`----------------------------------------`);
    lines.push(`💵 ប្រាក់ប្រមូលនៅការដ្ឋាន (COD)៖ <b>${fmt(delivery.cod_amount_usd)}</b>`);
  }
  return lines.join("\n");
}

export function formatDepotDailyClosingTelegram({ dateKey, stats }) {
  const lines = [
    `🏗️ <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — របាយការណ៍បិទបញ្ជីប្រចាំថ្ងៃ</b>`,
    `📅 កាលបរិច្ឆេទ៖ <b>${escTg(dateKey)}</b> (ភ្នំពេញ)`,
    `📞 ទូរស័ព្ទ៖ 012 239 140`,
    `----------------------------------------`,
    `💵 ការលក់ថ្ងៃនេះ៖ <b>${fmt(stats.todaySalesUsd)}</b> (${fmtKHR(stats.todaySalesUsd)})`,
    `🧾 វិក្កយបត្រថ្មីថ្ងៃនេះ៖ <b>${stats.todayOrdersCount}</b>`,
    `💰 ប្រមូលប្រាក់បានថ្ងៃនេះ៖ <b>${fmt(stats.todayCollectedUsd)}</b>`,
    `  • សាច់ប្រាក់៖ ${fmt(stats.todayCashUsd)}`,
    `  • ធនាគារ / KHQR៖ ${fmt(stats.todayBankUsd)}`,
    `🚚 ជើងដឹកជញ្ជូនថ្ងៃនេះ៖ <b>${stats.todayTripsCount} ជើង</b>`,
    `----------------------------------------`,
    `💳 បំណុលមេជាងមិនទាន់សងសរុប៖ <b>${fmt(stats.totalReceivablesUsd)}</b>`,
    `📦 វិក្កយបត្រនៅសល់ទំនិញផ្ញើទុក៖ <b>${stats.pendingDeliveriesCount}</b>`,
    `⚠️ សម្ភារៈស្តុកទាប / អស់ស្តុក៖ <b>${stats.lowOrOutCount} មុខ</b>`,
  ];
  return lines.join("\n");
}
