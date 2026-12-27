import { fmt, fmtKHR, getRuntimeExchangeRate } from "../../../../shared/utils/currency.js";
import { escapePrintHtml, printHtmlIsolated } from "../../../../shared/utils/thermalPrinter.js";
import { formatCambodiaDateTime } from "../../../mart/utils/product.js";
import { formatDepotQtyWithUnit, round2, stripDepotBookingMeta } from "../depot.js";
import { getEffectiveDepotKhqrConfig } from "../depotSettings.js";
import { formatKhmerDateTime, khName, khUnit, resolveOrderInterestInfo, escTg, buildDepotDocCss, resolvePrintFontScale, getHeaderInfo, buildQrCanvasForInvoice } from "./common.js";

/**
 * Prints a formal A4/A5 Pure-Khmer Cambodian Construction Materials Depot Invoice or Quotation.
 * Displays authentic Khmer branding, payment status, credit accrued interest (if applicable), and signatures.
 */
export function printDepotOrderDocument(
  order,
  {
    paper = "A4",
    depotSettings = null,
    fontScale = null,
    accruedInterestUsd = 0,
    interestRuleLabel = "",
    dueDate = "",
  } = {},
) {
  if (!order) return;
  const info = getHeaderInfo(depotSettings);
  const activeScale = resolvePrintFontScale(depotSettings, fontScale);
  const docCss = buildDepotDocCss(activeScale);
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
  const badgeFs = `${Math.round(10.5 * activeScale * 10) / 10}px`;
  const statusBadgeHtml = isQuote
    ? `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#f1f5f9;color:#334155;font-size:${badgeFs};font-weight:700;">សម្រង់តម្លៃ</span>`
    : balanceUsd <= 0.009
      ? `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;font-size:${badgeFs};font-weight:800;">បានទូទាត់ពេញ</span>`
      : paidUsd > 0.009
        ? `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#fffbeb;color:#b45309;border:1px solid #fde68a;font-size:${badgeFs};font-weight:800;">បង់ខ្លះ • នៅជំពាក់</span>`
        : `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;font-size:${badgeFs};font-weight:800;">ជំពាក់ទាំងស្រុង</span>`;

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
      ${stripDepotBookingMeta(order.notes) ? `<div class="note-box"><strong>កំណត់ចំណាំ៖</strong> ${escapePrintHtml(stripDepotBookingMeta(order.notes))}</div>` : ""}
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
    bodyCss: docCss,
    html,
  });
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
        driverNote || stripDepotBookingMeta(order.notes)
          ? `<div class="note-box"><strong>កំណត់ចំណាំ៖</strong> ${escapePrintHtml([driverNote, stripDepotBookingMeta(order.notes)].filter(Boolean).join(" • "))}</div>`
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
    bodyCss: buildDepotDocCss(resolvePrintFontScale(depotSettings)),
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

  const cleanOrderNotes = stripDepotBookingMeta(order.notes);
  const rowH = 54;
  const noteLines = driverNote || cleanOrderNotes ? 1 : 0;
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
    const qtyText = formatDepotQtyWithUnit(
      it.qty_ordered ?? 0,
      khUnit(it.sale_unit || it.base_unit || ""),
    );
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

  const fullNote = [driverNote, cleanOrderNotes].filter(Boolean).join(" • ");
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

/**
 * Generates a crisp Customer Invoice or Quotation PNG image (with embedded ABA/Bakong KHQR
 * whenever a balance is due!) and shares via native mobile Share Sheet or downloads on desktop.
 */
export async function shareOrDownloadDepotOrderImage(
  order,
  {
    depotSettings = null,
    fontScale = null,
    accruedInterestUsd = 0,
    interestRuleLabel = "",
    dueDate = "",
  } = {},
) {
  if (!order || typeof document === "undefined") return { shared: false, downloaded: false };
  const info = getHeaderInfo(depotSettings);
  const fs = Math.min(1.22, Math.max(0.92, resolvePrintFontScale(depotSettings, fontScale)));
  const fpx = (b) => Math.round(b * fs * 10) / 10;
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

  const cleanInvoiceNotes = stripDepotBookingMeta(order.notes);
  const W = 780;
  const PAD = 34;
  const rowH = Math.round(50 * Math.max(1, fs * 0.96));
  const hasNote = Boolean(cleanInvoiceNotes);
  const showBankLine = Boolean(info.bankAccountText && (isQuote || balanceUsd > 0.009));
  const extraInterestH = hasInterest ? Math.round(82 * Math.max(1, fs * 0.95)) : 0;
  const bottomBlockH = Math.max(qrAsset ? 256 : 206, Math.round(206 * Math.max(1, fs * 0.96)) + extraInterestH);
  const H =
    378 +
    Math.max(1, items.length) * rowH +
    bottomBlockH +
    (showBankLine ? 48 : 0) +
    (hasNote ? 46 : 0) +
    64;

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
    ctx.font = `600 ${fpx(16.5)}px "Noto Sans Khmer", system-ui, sans-serif`;
    const itemTitle = `${idx + 1}. ${khName(it.name || "")}${it.spec ? ` (${it.spec})` : ""}`;
    ctx.fillText(itemTitle, PAD + 14, y + Math.round(rowH * 0.62), W - PAD * 2 - 305);

    ctx.textAlign = "right";
    ctx.fillStyle = "#334155";
    ctx.font = `600 ${fpx(15.5)}px "Noto Sans Khmer", system-ui, sans-serif`;
    ctx.fillText(
      formatDepotQtyWithUnit(it.qty_ordered ?? 0, khUnit(it.sale_unit || it.base_unit || "")),
      W - PAD - 210,
      y + Math.round(rowH * 0.62),
    );
    ctx.fillText(fmt(it.unit_price_usd), W - PAD - 112, y + Math.round(rowH * 0.62));
    ctx.fillStyle = "#0f172a";
    ctx.font = `700 ${fpx(16.5)}px "Noto Sans Khmer", system-ui, sans-serif`;
    ctx.fillText(fmt(it.line_total_usd), W - PAD - 14, y + Math.round(rowH * 0.62));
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
      ? `800 ${fpx(18)}px "Noto Sans Khmer", system-ui, sans-serif`
      : `600 ${fpx(15)}px "Noto Sans Khmer", system-ui, sans-serif`;
    ctx.fillText(label, totX, ty, totW - 115);
    ctx.textAlign = "right";
    ctx.fillStyle = opts.valColor || "#0f172a";
    ctx.font = opts.bold
      ? `800 ${fpx(20)}px "Noto Sans Khmer", system-ui, sans-serif`
      : `700 ${fpx(16)}px "Noto Sans Khmer", system-ui, sans-serif`;
    ctx.fillText(val, totX + totW, ty);
    ctx.textAlign = "left";
    ty += Math.round((opts.gap || 28) * Math.max(1, fs * 0.96));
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
    ctx.fillText(`កំណត់ចំណាំ៖ ${cleanInvoiceNotes}`, PAD, y, W - PAD * 2);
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
    bodyCss: buildDepotDocCss(resolvePrintFontScale(depotSettings)),
    html,
    docTitle: `ប័ណ្ណសងទំនិញ-${order.id}`,
  });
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
    bodyCss: buildDepotDocCss(resolvePrintFontScale(depotSettings)),
    html,
    docTitle: `ផ្ទៀងផ្ទាត់ប្រាក់អ្នកដឹក-COD-${dateLabel || ""}`,
  });
}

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

  const fullNote = [driverNote, stripDepotBookingMeta(order.notes)].filter(Boolean).join(" • ");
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
