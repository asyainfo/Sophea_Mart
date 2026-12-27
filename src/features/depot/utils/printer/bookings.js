// Sokleang Depot — Phone Call / Advance Booking Printers (A5 Packing Slip, 2x PNG, Khmer Telegram & SMS)
// Clean monochrome slate + warm amber executive design; zero raw OS emojis.
import { fmt, fmtKHR, getRuntimeExchangeRate } from "../../../../shared/utils/currency.js";
import { getCustomerKhqrPresentation } from "../../../../shared/utils/khqr.js";
import { escapePrintHtml, printHtmlIsolated } from "../../../../shared/utils/thermalPrinter.js";
import {
  buildDepotBookingSummary,
  DEPOT_BOOKING_TIME_SLOTS,
  extractDepotBookingMeta,
  formatDepotQtyWithUnit,
  getDepotBookingUrgency,
  round2,
  stripDepotBookingMeta,
} from "../depot.js";
import { getEffectiveDepotKhqrConfig } from "../depotSettings.js";
import {
  buildDepotDocCss,
  buildQrCanvasForInvoice,
  escTg,
  formatKhmerDateTime,
  getHeaderInfo,
  khName,
  khUnit,
  resolvePrintFontScale,
} from "./common.js";

function formatBookingScheduleKm(meta) {
  const slotObj = DEPOT_BOOKING_TIME_SLOTS.find((s) => s.id === meta?.timeSlot);
  const datePart = meta?.scheduledDate ? meta.scheduledDate : "ថ្ងៃនេះ";
  const timePart = meta?.scheduledTime
    ? `ម៉ោង ${meta.scheduledTime}`
    : slotObj?.km || "ពេលណាក៏បាន";
  return `${datePart} • ${timePart}`;
}

function formatBookingStageKm(stage) {
  if (stage === "ready") return "រៀបចំរួចរាល់ (រង់ចាំប្រគល់)";
  if (stage === "packing") return "កំពុងរៀបចំទំនិញ";
  if (stage === "converted") return "បានចេញវិក្កយបត្រលក់រួច";
  if (stage === "cancelled") return "បានបោះបង់ការកក់";
  return "ថ្មី (រង់ចាំរៀបទំនិញ)";
}

/**
 * Prints an A5 Khmer Phone Booking & Yard Packing Slip (ប័ណ្ណកក់ទំនិញ & រៀបទំនិញ)
 * so yard staff or drivers can check off every item without calling the owner.
 */
export function printDepotBookingSlip(booking, { depotSettings = null } = {}) {
  if (!booking) return;
  const info = getHeaderInfo(depotSettings);
  const meta = extractDepotBookingMeta(booking);
  const userNotes = stripDepotBookingMeta(booking.notes || "");
  const items = Array.isArray(booking.items) ? booking.items : [];
  const totalUsd = round2(Number(booking.total_usd || 0));
  const depositUsd = round2(Number(meta.depositUsd || 0));
  const balanceUsd = round2(Math.max(0, totalUsd - depositUsd));
  const rate = getRuntimeExchangeRate();
  const isDelivery = meta.fulfillment === "delivery";
  const packedSet = new Set(meta.packedIndexes || []);

  const rowsHtml = items
    .map((it, idx) => {
      const packed = packedSet.has(idx);
      return `
        <tr>
          <td class="center"><span class="check-box" style="${packed ? "background:#0f172a;color:#fff;font-size:10px;line-height:11px;text-align:center;" : ""}">${packed ? "✓" : ""}</span></td>
          <td class="center">${idx + 1}</td>
          <td>
            <strong>${escapePrintHtml(khName(it.name || ""))}</strong>
            ${it.spec ? `<div class="sub">${escapePrintHtml(it.spec)}</div>` : ""}
          </td>
          <td class="num"><strong>${escapePrintHtml(formatDepotQtyWithUnit(it.qty_ordered ?? 0, khUnit(it.sale_unit || it.base_unit || "")))}</strong></td>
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
        </div>
        <div>
          <div class="doc-title">ប័ណ្ណកក់ទំនិញ &amp; រៀបចំឥវ៉ាន់</div>
          <div class="doc-code">លេខកក់៖ #${escapePrintHtml(booking.id)}</div>
          <div class="sub" style="text-align:right;margin-top:2px;">${escapePrintHtml(formatKhmerDateTime(booking.created_at || new Date().toISOString()))}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div><strong>អតិថិជន៖</strong> ${escapePrintHtml(booking.customer_name || "អតិថិជនទូទៅ")}</div>
          ${booking.customer_phone ? `<div><strong>ទូរស័ព្ទ៖</strong> <strong>${escapePrintHtml(booking.customer_phone)}</strong></div>` : ""}
          <div><strong>ទីតាំង / ការដ្ឋាន៖</strong> ${escapePrintHtml(isDelivery ? booking.site_location || "—" : "មកយកនៅដេប៉ូផ្ទាល់")}</div>
        </div>
        <div>
          <div><strong>វិធីទទួល៖</strong> <strong>${isDelivery ? "ដេប៉ូដឹកជញ្ជូនដល់កន្លែង" : "អតិថិជនមកយកផ្ទាល់"}</strong></div>
          <div><strong>ថ្ងៃ និងម៉ោងណាត់៖</strong> <strong>${escapePrintHtml(formatBookingScheduleKm(meta))}</strong></div>
          <div><strong>ស្ថានភាព៖</strong> ${escapePrintHtml(formatBookingStageKm(meta.stage))}</div>
          ${meta.driverName ? `<div><strong>អ្នកដឹក / អ្នករៀប៖</strong> ${escapePrintHtml(meta.driverName)}</div>` : ""}
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="center" style="width:24px;">✓</th>
            <th class="center" style="width:26px;">ល.រ</th>
            <th>បរិយាយមុខទំនិញត្រូវរៀប</th>
            <th class="num">ចំនួន</th>
            <th class="num">តម្លៃរាយ</th>
            <th class="num">សរុប ($)</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div class="totals">
        <div class="t-row"><span>សរុបទំនិញ (${items.length} មុខ)៖</span><span>${escapePrintHtml(fmt(booking.subtotal_usd))}</span></div>
        ${Number(booking.discount_usd || 0) > 0 ? `<div class="t-row"><span>បញ្ចុះតម្លៃ៖</span><span>-${escapePrintHtml(fmt(booking.discount_usd))}</span></div>` : ""}
        ${Number(booking.delivery_fee_usd || 0) > 0 ? `<div class="t-row"><span>ថ្លៃដឹកជញ្ជូន៖</span><span>${escapePrintHtml(fmt(booking.delivery_fee_usd))}</span></div>` : ""}
        <div class="t-row bold"><span>សរុបប៉ាន់ស្មាន៖</span><span>${escapePrintHtml(fmt(totalUsd))}</span></div>
        <div class="t-row"><span>គិតជារៀល (1$=${rate.toLocaleString()}៛)៖</span><strong>${escapePrintHtml(fmtKHR(totalUsd, rate))}</strong></div>
        ${
          depositUsd > 0.009
            ? `<div class="t-row" style="color:#047857;"><span>ប្រាក់កក់មុន (${meta.depositMethod === "bank" ? "ABA/KHQR" : "សាច់ប្រាក់"})៖</span><strong>-${escapePrintHtml(fmt(depositUsd))}</strong></div>`
            : ""
        }
        <div class="t-row due"><span>នៅត្រូវទូទាត់ពេលទទួល៖</span><span>${escapePrintHtml(fmt(balanceUsd))} (${escapePrintHtml(fmtKHR(balanceUsd, rate))})</span></div>
      </div>

      ${userNotes ? `<div class="note-box"><strong>កំណត់ចំណាំអតិថិជន៖</strong> ${escapePrintHtml(userNotes)}</div>` : ""}

      <div class="sigs">
        <div><div class="sig-line">អ្នកទទួលកក់</div></div>
        <div><div class="sig-line">អ្នករៀបទំនិញ / អ្នកដឹក</div></div>
        <div><div class="sig-line">អតិថិជនពិនិត្យទទួល</div></div>
      </div>
      <div class="foot-note">${escapePrintHtml(info.footer)}</div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A5 portrait; margin: 6mm; }",
    bodyCss: buildDepotDocCss(resolvePrintFontScale(depotSettings)),
    html,
    docTitle: `ប័ណ្ណកក់ទំនិញ-${booking.id}`,
  });
}

/**
 * Generates a crisp 2x Retina Khmer Booking Confirmation PNG (with optional KHQR for deposit/balance)
 * so the owner can 1-tap share back to the customer or yard staff via Telegram / Messenger.
 */
export async function shareOrDownloadDepotBookingImage(booking, { depotSettings = null } = {}) {
  if (!booking || typeof document === "undefined") return { shared: false, downloaded: false };
  const info = getHeaderInfo(depotSettings);
  const meta = extractDepotBookingMeta(booking);
  const userNotes = stripDepotBookingMeta(booking.notes || "");
  const items = Array.isArray(booking.items) ? booking.items : [];
  const totalUsd = round2(Number(booking.total_usd || 0));
  const depositUsd = round2(Number(meta.depositUsd || 0));
  const balanceUsd = round2(Math.max(0, totalUsd - depositUsd));
  const rate = getRuntimeExchangeRate();
  const isDelivery = meta.fulfillment === "delivery";
  const packedSet = new Set(meta.packedIndexes || []);

  const khqrCfg = getEffectiveDepotKhqrConfig(depotSettings);
  const qrAsset =
    balanceUsd > 0.009
      ? await buildQrCanvasForInvoice(khqrCfg, {
          amountUsd: balanceUsd,
          billNumber: booking.id,
          customerName: booking.customer_name || "",
          depotPhone: info.phone,
        })
      : null;

  const W = 780;
  const PAD = 34;
  const rowH = 50;
  const bottomH = qrAsset ? 236 : 178;
  const H = 392 + Math.max(1, items.length) * rowH + bottomH + (userNotes ? 44 : 0) + 52;

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Executive Dark Slate Header + Warm Amber Stripe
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
  ctx.font = '800 19.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("ប័ណ្ណបញ្ជាក់ការកក់ទំនិញ", W - PAD, 46);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 16px ui-monospace, monospace";
  ctx.fillText(`លេខ #${booking.id}`, W - PAD, 75);
  ctx.fillStyle = "#94a3b8";
  ctx.font = '600 13.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(formatBookingStageKm(meta.stage), W - PAD, 102);
  ctx.textAlign = "left";

  // Customer + Schedule Highlight Box
  let y = 148;
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 134, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = '800 18.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `អតិថិជន៖ ${booking.customer_name || "អតិថិជនទូទៅ"}${booking.customer_phone ? `  •  ${booking.customer_phone}` : ""}`,
    PAD + 18,
    y + 34,
    W - PAD * 2 - 36,
  );

  // Schedule Amber Pill Row
  ctx.fillStyle = "#fffbeb";
  ctx.strokeStyle = "#fde68a";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(PAD + 16, y + 48, W - PAD * 2 - 32, 34, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#92400e";
  ctx.font = '700 14.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `${isDelivery ? "ដេប៉ូដឹកជញ្ជូន" : "អតិថិជនមកយកផ្ទាល់"}  •  ណាត់៖ ${formatBookingScheduleKm(meta)}`,
    PAD + 28,
    y + 70,
    W - PAD * 2 - 56,
  );

  ctx.fillStyle = "#475569";
  ctx.font = '500 14.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `ទីតាំង៖ ${isDelivery ? booking.site_location || "—" : "មកយកនៅដេប៉ូផ្ទាល់"}${meta.driverName ? `  •  អ្នកដឹក៖ ${meta.driverName}` : ""}`,
    PAD + 18,
    y + 112,
    W - PAD * 2 - 36,
  );

  // Items Table Header
  y += 156;
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(PAD, y, W - PAD * 2, 40);
  ctx.fillStyle = "#475569";
  ctx.font = '700 15px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("✓   ល.រ   មុខទំនិញដែលបានកក់", PAD + 14, y + 26);
  ctx.textAlign = "right";
  ctx.fillText("ចំនួន", W - PAD - 195, y + 26);
  ctx.fillText("តម្លៃរាយ", W - PAD - 102, y + 26);
  ctx.fillText("សរុប", W - PAD - 14, y + 26);
  ctx.textAlign = "left";
  y += 40;

  items.forEach((it, idx) => {
    const packed = packedSet.has(idx);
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

    // Checkbox graphic
    ctx.strokeStyle = packed ? "#059669" : "#334155";
    ctx.fillStyle = packed ? "#059669" : "#ffffff";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(PAD + 12, y + 16, 17, 17, 4);
    ctx.fill();
    ctx.stroke();
    if (packed) {
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 12px system-ui, sans-serif";
      ctx.fillText("✓", PAD + 16, y + 29);
    }

    ctx.fillStyle = "#0f172a";
    ctx.font = '600 16px "Noto Sans Khmer", system-ui, sans-serif';
    const label = `${idx + 1}. ${khName(it.name || "")}${it.spec ? ` (${it.spec})` : ""}`;
    ctx.fillText(label, PAD + 40, y + 31, W - PAD * 2 - 320);

    ctx.textAlign = "right";
    ctx.fillStyle = "#334155";
    ctx.font = '600 15px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      formatDepotQtyWithUnit(it.qty_ordered ?? 0, khUnit(it.sale_unit || it.base_unit || "")),
      W - PAD - 195,
      y + 31,
    );
    ctx.fillText(fmt(it.unit_price_usd), W - PAD - 102, y + 31);
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 16px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(fmt(it.line_total_usd), W - PAD - 14, y + 31);
    ctx.textAlign = "left";
    y += rowH;
  });

  // Bottom Totals + Optional KHQR
  y += 22;
  const leftW = 240;
  if (qrAsset) {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(PAD, y, leftW, 214, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#E1232E";
    ctx.beginPath();
    ctx.roundRect(PAD, y, leftW, 32, [14, 14, 0, 0]);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 14px system-ui, sans-serif";
    ctx.fillText("KHQR • ABA / Bakong", PAD + 14, y + 21);

    ctx.drawImage(qrAsset.canvas, PAD + (leftW - 140) / 2, y + 38, 140, 140);
    ctx.textAlign = "center";
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 13.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(`ស្កេនកក់ / បង់៖ ${fmt(balanceUsd)}`, PAD + leftW / 2, y + 199);
    ctx.textAlign = "left";
  }

  const totX = qrAsset ? PAD + leftW + 24 : PAD;
  const totW = W - PAD - totX;
  let ty = y + 24;
  const drawRow = (label, val, opts = {}) => {
    ctx.fillStyle = opts.labelColor || "#475569";
    ctx.font = opts.bold
      ? '800 17.5px "Noto Sans Khmer", system-ui, sans-serif'
      : '600 15px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(label, totX, ty, totW - 120);
    ctx.textAlign = "right";
    ctx.fillStyle = opts.valColor || "#0f172a";
    ctx.font = opts.bold
      ? '800 19.5px "Noto Sans Khmer", system-ui, sans-serif'
      : '700 16px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(val, totX + totW, ty);
    ctx.textAlign = "left";
    ty += opts.gap || 28;
  };

  drawRow(`សរុបទំនិញ (${items.length} មុខ)`, fmt(booking.subtotal_usd));
  if (Number(booking.discount_usd || 0) > 0) {
    drawRow("បញ្ចុះតម្លៃ", `-${fmt(booking.discount_usd)}`);
  }
  if (Number(booking.delivery_fee_usd || 0) > 0) {
    drawRow("ថ្លៃដឹកជញ្ជូន", fmt(booking.delivery_fee_usd));
  }
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(totX, ty - 12);
  ctx.lineTo(totX + totW, ty - 12);
  ctx.stroke();
  ty += 10;

  drawRow("សរុបប៉ាន់ស្មាន", fmt(totalUsd), { bold: true, gap: 26 });
  drawRow("គិតជារៀល", fmtKHR(totalUsd, rate), { labelColor: "#64748b", valColor: "#334155", gap: 26 });
  if (depositUsd > 0.009) {
    drawRow("ប្រាក់កក់មុន", `-${fmt(depositUsd)}`, { valColor: "#047857", gap: 26 });
  }
  drawRow("នៅត្រូវទូទាត់ពេលទទួល", fmt(balanceUsd), {
    bold: true,
    labelColor: "#b45309",
    valColor: "#b45309",
    gap: 24,
  });

  y += bottomH;
  if (userNotes) {
    ctx.fillStyle = "#475569";
    ctx.font = '500 14.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(`កំណត់ចំណាំ៖ ${userNotes}`, PAD, y, W - PAD * 2);
  }

  ctx.fillStyle = "#94a3b8";
  ctx.font = '600 13.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.fillText(`${info.nameKm} • ទូរស័ព្ទ៖ ${info.phone} • ${info.footer}`, W / 2, H - 20, W - PAD * 2);
  ctx.textAlign = "left";

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return { shared: false, downloaded: false };
  const fileName = `booking-${booking.id}.png`;

  try {
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `${info.nameKm} — ការកក់ #${booking.id}`,
        text: `ប័ណ្ណកក់ទំនិញ #${booking.id} • ${booking.customer_name || ""} • ${fmt(totalUsd)}`,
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
 * Formats a pure-Khmer Telegram HTML packing & booking alert tagged for Sokleang Depot.
 */
export function formatDepotBookingTelegram(booking, depotSettings = null) {
  if (!booking) return "";
  const info = getHeaderInfo(depotSettings);
  const meta = extractDepotBookingMeta(booking);
  const userNotes = stripDepotBookingMeta(booking.notes || "");
  const items = Array.isArray(booking.items) ? booking.items : [];
  const totalUsd = round2(Number(booking.total_usd || 0));
  const depositUsd = round2(Number(meta.depositUsd || 0));
  const balanceUsd = round2(Math.max(0, totalUsd - depositUsd));
  const isDelivery = meta.fulfillment === "delivery";
  const packedSet = new Set(meta.packedIndexes || []);

  const lines = [
    `<b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — ការកក់ទំនិញ (#${escTg(booking.id)})</b>`,
    `ស្ថានភាព៖ <b>${escTg(formatBookingStageKm(meta.stage))}</b>`,
    `វិធីទទួល៖ <b>${isDelivery ? "ដេប៉ូដឹកជញ្ជូន" : "អតិថិជនមកយកផ្ទាល់"}</b>`,
    `ណាត់ថ្ងៃ/ម៉ោង៖ <b>${escTg(formatBookingScheduleKm(meta))}</b>`,
    `----------------------------------------`,
    `អតិថិជន៖ <b>${escTg(booking.customer_name || "អតិថិជនទូទៅ")}</b>`,
  ];
  if (booking.customer_phone) lines.push(`ទូរស័ព្ទ៖ <b>${escTg(booking.customer_phone)}</b>`);
  if (isDelivery && booking.site_location) {
    lines.push(`ទីតាំងដឹក៖ ${escTg(booking.site_location)}`);
  }
  if (meta.driverName) lines.push(`អ្នករៀប / អ្នកដឹក៖ ${escTg(meta.driverName)}`);

  lines.push(`----------------------------------------`);
  lines.push(`<b>បញ្ជីទំនិញត្រូវរៀប (${items.length} មុខ)៖</b>`);
  items.slice(0, 30).forEach((it, idx) => {
    const mark = packedSet.has(idx) ? "[✓]" : "[ ]";
    const specTxt = it.spec ? ` (${escTg(it.spec)})` : "";
    lines.push(
      `  ${mark} ${idx + 1}. ${escTg(khName(it.name || ""))}${specTxt} — <b>${escTg(formatDepotQtyWithUnit(it.qty_ordered, khUnit(it.sale_unit || it.base_unit || "")))}</b> (${fmt(it.line_total_usd)})`,
    );
  });
  if (items.length > 30) lines.push(`  • ...និង ${items.length - 30} មុខទៀត`);

  lines.push(`----------------------------------------`);
  if (Number(booking.delivery_fee_usd || 0) > 0) {
    lines.push(`ថ្លៃដឹកជញ្ជូន៖ ${fmt(booking.delivery_fee_usd)}`);
  }
  lines.push(`សរុបប៉ាន់ស្មាន៖ <b>${fmt(totalUsd)}</b> (${fmtKHR(totalUsd)})`);
  if (depositUsd > 0.009) {
    lines.push(`ប្រាក់កក់មុន៖ ${fmt(depositUsd)}`);
    lines.push(`នៅត្រូវទូទាត់៖ <b>${fmt(balanceUsd)}</b> (${fmtKHR(balanceUsd)})`);
  }
  if (userNotes) lines.push(`កំណត់ចំណាំ៖ ${escTg(userNotes)}`);
  lines.push(`ទូរស័ព្ទដេប៉ូ៖ ${escTg(info.phone)}`);
  return lines.join("\n");
}

/**
 * Formats a polite Khmer booking confirmation message ready to copy & send to the customer.
 */
export function formatDepotBookingCustomerText(booking, depotSettings = null) {
  if (!booking) return "";
  const info = getHeaderInfo(depotSettings);
  const meta = extractDepotBookingMeta(booking);
  const userNotes = stripDepotBookingMeta(booking.notes || "");
  const items = Array.isArray(booking.items) ? booking.items : [];
  const totalUsd = round2(Number(booking.total_usd || 0));
  const depositUsd = round2(Number(meta.depositUsd || 0));
  const balanceUsd = round2(Math.max(0, totalUsd - depositUsd));
  const isDelivery = meta.fulfillment === "delivery";
  const rate = getRuntimeExchangeRate();

  const lines = [
    `${info.nameKm} (${info.phone})`,
    `បញ្ជាក់ការកក់ទំនិញ • លេខ #${booking.id}`,
    `អតិថិជន៖ ${booking.customer_name || "អតិថិជន"}${booking.customer_phone ? ` (${booking.customer_phone})` : ""}`,
    `វិធីទទួល៖ ${isDelivery ? "ដេប៉ូដឹកជញ្ជូន" : "មកយកនៅដេប៉ូផ្ទាល់"} • ណាត់៖ ${formatBookingScheduleKm(meta)}`,
    isDelivery && booking.site_location ? `ទីតាំងដឹក៖ ${booking.site_location}` : null,
    `--------------------------------`,
    ...items.map(
      (it, idx) =>
        `${idx + 1}. ${khName(it.name || "")} (${formatDepotQtyWithUnit(it.qty_ordered, khUnit(it.sale_unit || it.base_unit || ""))}) = ${fmt(it.line_total_usd)}`,
    ),
    `--------------------------------`,
    Number(booking.delivery_fee_usd || 0) > 0
      ? `ថ្លៃដឹកជញ្ជូន៖ ${fmt(booking.delivery_fee_usd)}`
      : null,
    `សរុបប៉ាន់ស្មាន៖ ${fmt(totalUsd)} (${fmtKHR(totalUsd, rate)})`,
    depositUsd > 0.009 ? `ប្រាក់កក់មុន៖ ${fmt(depositUsd)}` : null,
    `នៅត្រូវទូទាត់ពេលទទួល៖ ${fmt(balanceUsd)} (${fmtKHR(balanceUsd, rate)})`,
    userNotes ? `ចំណាំ៖ ${userNotes}` : null,
    meta.stage === "ready"
      ? `ទំនិញរបស់បងបានរៀបចំរួចរាល់ហើយ! សូមអញ្ជើញមកយក ឬទាក់ទងមក ${info.phone}។`
      : `ដេប៉ូកំពុងរៀបចំទំនិញជូនបងតាមការណាត់! សូមអរគុណ!`,
  ].filter(Boolean);

  return lines.join("\n");
}

/**
 * Formats a polite 1-tap Khmer "Items Ready for Pick-Up / Ready for Delivery" notification
 * to send back to the customer via Messenger / Telegram / SMS once yard staff finish packing!
 */
export function formatDepotBookingReadyNotifyText(booking, depotSettings = null) {
  if (!booking) return "";
  const info = getHeaderInfo(depotSettings);
  const meta = extractDepotBookingMeta(booking);
  const items = Array.isArray(booking.items) ? booking.items : [];
  const totalUsd = round2(Number(booking.total_usd || 0));
  const depositUsd = round2(Number(meta.depositUsd || 0));
  const balanceUsd = round2(Math.max(0, totalUsd - depositUsd));
  const isDelivery = meta.fulfillment === "delivery";
  const rate = getRuntimeExchangeRate();

  const lines = [
    `សូមជម្រាបជូន បង/ពូ ${booking.customer_name || "អតិថិជន"}`,
    isDelivery
      ? `ទំនិញកក់ (#${booking.id}) នៅ ${info.nameKm} បានរៀបឡើងឡានរួចរាល់ ១០០% ហើយ ត្រៀមដឹកជូនទៅទីតាំង៖ ${booking.site_location || "តាមការណាត់"}`
      : `ទំនិញកក់ (#${booking.id}) នៅ ${info.nameKm} បានរៀបចំរួចរាល់ ១០០% ហើយ! សូមអញ្ជើញមកទទួលយកនៅដេប៉ូបានគ្រប់ពេល។`,
    meta.driverName && isDelivery ? `អ្នកដឹកជញ្ជូន៖ ${meta.driverName}` : null,
    `ចំនួនទំនិញ៖ ${items.length} មុខ`,
    ...items.slice(0, 12).map(
      (it, idx) =>
        `  ${idx + 1}. ${khName(it.name || "")} (${formatDepotQtyWithUnit(it.qty_ordered, khUnit(it.sale_unit || it.base_unit || ""))})`,
    ),
    items.length > 12 ? `  • ...និង ${items.length - 12} មុខទៀត` : null,
    `--------------------------------`,
    `សរុបទឹកប្រាក់៖ ${fmt(totalUsd)} (${fmtKHR(totalUsd, rate)})`,
    depositUsd > 0.009 ? `បានកក់មុន៖ -${fmt(depositUsd)}` : null,
    `នៅត្រូវទូទាត់ពេលទទួល៖ ${fmt(balanceUsd)} (${fmtKHR(balanceUsd, rate)})`,
    info.bankAccountText && balanceUsd > 0.009 ? `គណនីធនាគារ៖ ${info.bankAccountText}` : null,
    `ទូរស័ព្ទទាក់ទងដេប៉ូ៖ ${info.phone} — សូមអរគុណ!`,
  ].filter(Boolean);

  return lines.join("\n");
}

/**
 * Formats a Pure-Khmer Daily Phone Bookings & Morning Loading Digest for Telegram
 * so the owner, yard staff, and drivers know every scheduled pickup & delivery for the day!
 */
export function formatDepotDailyBookingsDigestTelegram(
  orders = [],
  { todayKey = "", depotSettings = null } = {},
) {
  const info = getHeaderInfo(depotSettings);
  const refToday = todayKey || new Date().toISOString().slice(0, 10);
  const summary = buildDepotBookingSummary(orders, refToday);
  const activeUrgent = summary.allBookings
    .filter((b) => {
      if (b.doc_type !== "quotation" || b.status === "voided") return false;
      const u = getDepotBookingUrgency(b, refToday);
      return u === "overdue" || u === "today" || u === "tomorrow";
    })
    .sort((a, b) => {
      const mA = extractDepotBookingMeta(a);
      const mB = extractDepotBookingMeta(b);
      return (mA.scheduledDate || "9999").localeCompare(mB.scheduledDate || "9999");
    });

  const lines = [
    `<b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — សង្ខេបការកក់ទំនិញប្រចាំថ្ងៃ (${escTg(refToday)})</b>`,
    `ទូរស័ព្ទដេប៉ូ៖ ${escTg(info.phone)}`,
    `----------------------------------------`,
    `កំពុងកក់សកម្មសរុប៖ <b>${summary.activeCount} បញ្ជី</b> (${fmt(summary.activeValueUsd)})`,
    `  • ណាត់ថ្ងៃនេះ៖ <b>${summary.todayCount}</b> | ហួសថ្ងៃណាត់៖ <b>${summary.overdueCount}</b> | ថ្ងៃស្អែក៖ <b>${summary.tomorrowCount}</b>`,
    `  • រៀបរួចរាល់៖ <b>${summary.readyCount}</b> | មកយកផ្ទាល់៖ ${summary.pickupCount} | ដឹកជញ្ជូន៖ ${summary.deliveryCount}`,
  ];
  if (summary.depositsHeldUsd > 0.009) {
    lines.push(`  • ប្រាក់កក់មុនសរុប៖ <b>${fmt(summary.depositsHeldUsd)}</b>`);
  }
  if (summary.staleNoDepositCount > 0) {
    lines.push(
      `  • ប្រយ័ត្ន៖ មាន <b>${summary.staleNoDepositCount} បញ្ជី</b> គ្មានប្រាក់កក់ និងហួសថ្ងៃណាត់លើស ៣ ថ្ងៃ!`,
    );
  }

  if (activeUrgent.length > 0) {
    lines.push(`----------------------------------------`);
    lines.push(`<b>បញ្ជីត្រូវរៀបចំអាទិភាព (${Math.min(15, activeUrgent.length)}/${activeUrgent.length})៖</b>`);
    activeUrgent.slice(0, 15).forEach((b, idx) => {
      const meta = extractDepotBookingMeta(b);
      const u = getDepotBookingUrgency(b, refToday);
      const tag = u === "overdue" ? "[ហួសម៉ោង]" : u === "today" ? "[ថ្ងៃនេះ]" : "[ថ្ងៃស្អែក]";
      const modeKm = meta.fulfillment === "delivery" ? "ដឹក" : "យក";
      const briefItems = (b.items || [])
        .slice(0, 3)
        .map((it) => `${khName(it.name || "")} ×${it.qty_ordered}${khUnit(it.sale_unit || it.base_unit || "")}`)
        .join(", ");
      lines.push(
        `  ${idx + 1}. <b>${escTg(tag)} ${escTg(b.customer_name || "")}</b>${b.customer_phone ? ` (${escTg(b.customer_phone)})` : ""} — [${modeKm}] ${fmt(b.total_usd)}`,
      );
      if (briefItems) {
        lines.push(`     ↳ ${escTg(briefItems)}${(b.items || []).length > 3 ? " ..." : ""}`);
      }
    });
  } else {
    lines.push(`----------------------------------------`);
    lines.push(`មិនមានការកក់ទំនិញណាត់សម្រាប់ថ្ងៃនេះ ឬថ្ងៃស្អែកទេ។`);
  }

  return lines.join("\n");
}

/**
 * Formats an Aggregated Pre-Order Demand & Wholesale Restock Shortfall list for Telegram (HTML)
 * so the owner can reorder exact bag/bottle quantities from wholesalers during peak season!
 */
export function formatDepotBookingDemandTelegram(demandReport, depotSettings = null) {
  const info = getHeaderInfo(depotSettings);
  const items = demandReport?.items || [];
  const shortfalls = demandReport?.shortfallItems || [];

  const lines = [
    `<b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — តម្រូវការស្តុកតាមទំនិញអតិថិជនកក់</b>`,
    `ទូរស័ព្ទដេប៉ូ៖ ${escTg(info.phone)}`,
    `----------------------------------------`,
    `ទំនិញកំពុងកក់សរុប៖ <b>${items.length} មុខ</b> (${fmt(demandReport?.totalEstimatedValueUsd || 0)})`,
    `ទំនិញខ្វះស្តុកត្រូវបញ្ជាទិញបន្ថែម៖ <b>${shortfalls.length} មុខ</b>`,
  ];

  if (shortfalls.length > 0) {
    lines.push(`----------------------------------------`);
    lines.push(`<b>បញ្ជីខ្វះស្តុក (ត្រូវទិញចូលបន្ទាន់)៖</b>`);
    shortfalls.slice(0, 25).forEach((it, idx) => {
      const unit = khUnit(it.baseUnit);
      lines.push(
        `  ${idx + 1}. <b>${escTg(khName(it.name))}</b> — កក់សរុប ${it.totalReservedBaseQty} ${escTg(unit)} | ស្តុកមាន ${it.currentStockQty} | <b>ខ្វះ +${it.shortfallQty} ${escTg(unit)}</b>`,
      );
    });
  }

  const readyItems = items.filter((it) => !it.hasShortfall);
  if (readyItems.length > 0) {
    lines.push(`----------------------------------------`);
    lines.push(`<b>ទំនិញមានស្តុកគ្រប់គ្រាន់ (${readyItems.length} មុខ)៖</b>`);
    readyItems.slice(0, 20).forEach((it, idx) => {
      const unit = khUnit(it.baseUnit);
      lines.push(
        `  ${idx + 1}. ${escTg(khName(it.name))} — កក់ ${it.totalReservedBaseQty} ${escTg(unit)} (${it.bookingCount} បញ្ជី)`,
      );
    });
  }

  return lines.join("\n");
}

export function formatDepotBookingDemandPlainText(demandReport, depotSettings = null) {
  return formatDepotBookingDemandTelegram(demandReport, depotSettings).replace(/<[^>]*>/g, "");
}

/**
 * Formats a polite, official Khmer Deposit Confirmation text ready to send back
 * via Messenger / Telegram / SMS once the customer transfers or hands over a booking deposit.
 */
export function formatDepotBookingDepositText(booking, depotSettings = null) {
  if (!booking) return "";
  const info = getHeaderInfo(depotSettings);
  const meta = extractDepotBookingMeta(booking);
  const items = Array.isArray(booking.items) ? booking.items : [];
  const totalUsd = round2(Number(booking.total_usd || 0));
  const depositUsd = round2(Number(meta.depositUsd || 0));
  const balanceUsd = round2(Math.max(0, totalUsd - depositUsd));
  const rate = getRuntimeExchangeRate();
  const isDelivery = meta.fulfillment === "delivery";
  const methodKm = meta.depositMethod === "bank" ? "ABA / KHQR" : "សាច់ប្រាក់";

  const lines = [
    `${info.nameKm} (${info.phone})`,
    `បង្កាន់ដៃបញ្ជាក់ទទួលប្រាក់កក់ • លេខ #${booking.id}`,
    `កាលបរិច្ឆេទ៖ ${formatKhmerDateTime(booking.created_at || new Date().toISOString())}`,
    `អតិថិជន៖ ${booking.customer_name || "អតិថិជន"}${booking.customer_phone ? ` (${booking.customer_phone})` : ""}`,
    `ណាត់ទទួល៖ ${formatBookingScheduleKm(meta)} • ${isDelivery ? "ដេប៉ូដឹកជញ្ជូន" : "មកយកផ្ទាល់"}`,
    isDelivery && booking.site_location ? `ទីតាំងដឹក៖ ${booking.site_location}` : null,
    `--------------------------------`,
    ...items.slice(0, 15).map(
      (it, idx) =>
        `${idx + 1}. ${khName(it.name || "")} (${formatDepotQtyWithUnit(it.qty_ordered, khUnit(it.sale_unit || it.base_unit || ""))}) = ${fmt(it.line_total_usd)}`,
    ),
    items.length > 15 ? `• ...និង ${items.length - 15} មុខទៀត` : null,
    `--------------------------------`,
    `សរុបប៉ាន់ស្មាន៖ ${fmt(totalUsd)} (${fmtKHR(totalUsd, rate)})`,
    `ប្រាក់កក់បានទទួល (${methodKm})៖ ${fmt(depositUsd)} (${fmtKHR(depositUsd, rate)})`,
    balanceUsd > 0.009
      ? `នៅត្រូវទូទាត់ពេលទទួល៖ ${fmt(balanceUsd)} (${fmtKHR(balanceUsd, rate)})`
      : `ស្ថានភាព៖ បានបង់កក់ពេញ ១០០% រួចរាល់`,
    info.bankAccountText && balanceUsd > 0.009 ? `គណនីធនាគារ៖ ${info.bankAccountText}` : null,
    `សូមរក្សាសារនេះសម្រាប់បង្ហាញពេលមកទទួលទំនិញ — សូមអរគុណ!`,
  ].filter(Boolean);

  return lines.join("\n");
}

/**
 * Prints an Official Khmer Phone Booking Deposit Receipt (80mm Thermal OR A5 Paper)
 * proving deposit payment, method, booked items, and remaining balance due on pickup/delivery.
 */
export function printDepotBookingDepositReceipt(
  booking,
  { depotSettings = null, paper = "80mm" } = {},
) {
  if (!booking) return;
  const info = getHeaderInfo(depotSettings);
  const meta = extractDepotBookingMeta(booking);
  const items = Array.isArray(booking.items) ? booking.items : [];
  const totalUsd = round2(Number(booking.total_usd || 0));
  const depositUsd = round2(Number(meta.depositUsd || 0));
  const balanceUsd = round2(Math.max(0, totalUsd - depositUsd));
  const rate = getRuntimeExchangeRate();
  const isDelivery = meta.fulfillment === "delivery";
  const methodKm = meta.depositMethod === "bank" ? "ABA / KHQR" : "សាច់ប្រាក់";

  if (paper === "A5") {
    const rowsHtml = items
      .map(
        (it, idx) => `
        <tr>
          <td class="center">${idx + 1}</td>
          <td>
            <strong>${escapePrintHtml(khName(it.name || ""))}</strong>
            ${it.spec ? `<div class="sub">${escapePrintHtml(it.spec)}</div>` : ""}
          </td>
          <td class="num"><strong>${escapePrintHtml(formatDepotQtyWithUnit(it.qty_ordered ?? 0, khUnit(it.sale_unit || it.base_unit || "")))}</strong></td>
          <td class="num">${escapePrintHtml(fmt(it.unit_price_usd))}</td>
          <td class="num"><strong>${escapePrintHtml(fmt(it.line_total_usd))}</strong></td>
        </tr>
      `,
      )
      .join("");

    const html = `
      <div class="doc">
        <div class="head">
          <div>
            <div class="brand">${escapePrintHtml(info.nameKm)}</div>
            <div class="sub">អាសយដ្ឋាន៖ ${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ <strong>${escapePrintHtml(info.phone)}</strong></div>
          </div>
          <div>
            <div class="doc-title" style="color:#047857;">បង្កាន់ដៃទទួលប្រាក់កក់</div>
            <div class="doc-code">លេខកក់៖ #${escapePrintHtml(booking.id)}</div>
            <div class="sub" style="text-align:right;margin-top:2px;">${escapePrintHtml(formatKhmerDateTime(booking.created_at || new Date().toISOString()))}</div>
          </div>
        </div>

        <div class="meta-grid">
          <div>
            <div><strong>អតិថិជន៖</strong> ${escapePrintHtml(booking.customer_name || "អតិថិជនទូទៅ")}</div>
            ${booking.customer_phone ? `<div><strong>ទូរស័ព្ទ៖</strong> <strong>${escapePrintHtml(booking.customer_phone)}</strong></div>` : ""}
            <div><strong>ទីតាំង៖</strong> ${escapePrintHtml(isDelivery ? booking.site_location || "—" : "មកយកនៅដេប៉ូផ្ទាល់")}</div>
          </div>
          <div>
            <div><strong>វិធីទទួល៖</strong> <strong>${isDelivery ? "ដេប៉ូដឹកជញ្ជូន" : "អតិថិជនមកយកផ្ទាល់"}</strong></div>
            <div><strong>ថ្ងៃ/ម៉ោងណាត់៖</strong> <strong>${escapePrintHtml(formatBookingScheduleKm(meta))}</strong></div>
            <div><strong>វិធីកក់ប្រាក់៖</strong> <strong>${escapePrintHtml(methodKm)}</strong></div>
          </div>
        </div>

        <div style="margin:8px 0 10px;padding:9px 12px;border:1.5px solid #059669;border-radius:6px;background:#ecfdf5;display:flex;justify-content:space-between;align-items:center;">
          <div>
            <div style="font-size:10.5px;font-weight:700;color:#065f46;">ប្រាក់កក់បានទទួលរួច (${escapePrintHtml(methodKm)})</div>
            <div style="font-size:10px;color:#047857;">ទំនិញត្រូវបានកក់ទុកសុវត្ថិភាពជូនអតិថិជន</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:16px;font-weight:800;color:#047857;">${escapePrintHtml(fmt(depositUsd))}</div>
            <div style="font-size:10.5px;font-weight:700;color:#065f46;">${escapePrintHtml(fmtKHR(depositUsd, rate))}</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th class="center" style="width:28px;">ល.រ</th>
              <th>បរិយាយមុខទំនិញបានកក់</th>
              <th class="num">ចំនួន</th>
              <th class="num">តម្លៃរាយ</th>
              <th class="num">សរុប ($)</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>

        <div class="totals">
          <div class="t-row"><span>សរុបប៉ាន់ស្មាន (${items.length} មុខ)៖</span><strong>${escapePrintHtml(fmt(totalUsd))}</strong></div>
          <div class="t-row" style="color:#047857;"><span>ប្រាក់កក់បានទទួល (${escapePrintHtml(methodKm)})៖</span><strong>-${escapePrintHtml(fmt(depositUsd))}</strong></div>
          <div class="t-row due"><span>នៅត្រូវទូទាត់ពេលទទួល៖</span><span>${escapePrintHtml(fmt(balanceUsd))} (${escapePrintHtml(fmtKHR(balanceUsd, rate))})</span></div>
        </div>

        <div class="sigs" style="grid-template-columns:repeat(2,1fr);">
          <div><div class="sig-line">អ្នកទទួលប្រាក់កក់ (ដេប៉ូ)</div></div>
          <div><div class="sig-line">អតិថិជនប្រគល់ប្រាក់កក់</div></div>
        </div>
        <div class="foot-note">សូមរក្សាបង្កាន់ដៃនេះសម្រាប់បង្ហាញពេលមកទទួលទំនិញ — សូមអរគុណ!</div>
      </div>
    `;

    printHtmlIsolated({
      pageCss: "@page { size: A5 portrait; margin: 6mm; }",
      bodyCss: buildDepotDocCss(resolvePrintFontScale(depotSettings)),
      html,
      docTitle: `បង្កាន់ដៃប្រាក់កក់-${booking.id}`,
    });
    return;
  }

  // 80mm Thermal Counter Deposit Receipt
  const rowsHtml = items
    .map(
      (it) => `
      <div class="it">
        <div class="it-name">${escapePrintHtml(khName(it.name || ""))}</div>
        <div class="it-line">
          <span>${escapePrintHtml(formatDepotQtyWithUnit(it.qty_ordered ?? 0, khUnit(it.sale_unit || it.base_unit || "")))} × ${escapePrintHtml(fmt(it.unit_price_usd))}</span>
          <strong>${escapePrintHtml(fmt(it.line_total_usd))}</strong>
        </div>
      </div>
    `,
    )
    .join("");

  const receiptCss = `
    .pos-rc { width: 72mm; margin: 0 auto; color: #000; font-size: 11px; line-height: 1.4; }
    .c { text-align: center; }
    .brand { font-size: 14px; font-weight: 800; }
    .badge { display: inline-block; margin-top: 4px; padding: 2px 8px; border: 1.5px solid #000; border-radius: 4px; font-size: 11px; font-weight: 800; }
    .sub { font-size: 10px; color: #222; }
    .hr { border-top: 1px dashed #000; margin: 6px 0; }
    .it { margin-bottom: 4px; }
    .it-name { font-weight: 700; }
    .it-line { display: flex; justify-content: space-between; font-size: 10.5px; }
    .row { display: flex; justify-content: space-between; margin: 2px 0; }
    .row.big { font-size: 13px; font-weight: 800; margin-top: 4px; }
    .box { border: 1.5px solid #000; padding: 5px 6px; margin: 6px 0; border-radius: 4px; }
    .foot { margin-top: 8px; text-align: center; font-size: 10px; }
  `;

  const html = `
    <div class="pos-rc">
      <div class="c">
        <div class="brand">${escapePrintHtml(info.nameKm)}</div>
        <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        <div class="badge">បង្កាន់ដៃទទួលប្រាក់កក់</div>
      </div>
      <div class="hr"></div>
      <div class="row"><span>លេខកក់៖ <strong>#${escapePrintHtml(booking.id)}</strong></span><span>${escapePrintHtml(formatKhmerDateTime(booking.created_at || new Date().toISOString()))}</span></div>
      <div class="row"><span>អតិថិជន៖ <strong>${escapePrintHtml(booking.customer_name || "អតិថិជនទូទៅ")}</strong></span><span>${escapePrintHtml(booking.customer_phone || "")}</span></div>
      <div class="row"><span>ណាត់ទទួល៖ ${escapePrintHtml(formatBookingScheduleKm(meta))}</span></div>
      <div class="row"><span>វិធីទទួល៖ ${isDelivery ? "ដេប៉ូដឹកជញ្ជូន" : "មកយកផ្ទាល់"}</span></div>
      <div class="hr"></div>
      ${rowsHtml}
      <div class="hr"></div>
      <div class="row"><span>សរុបប៉ាន់ស្មាន</span><strong>${escapePrintHtml(fmt(totalUsd))}</strong></div>
      <div class="box">
        <div class="row big" style="margin-top:0;"><span>ប្រាក់កក់បានទទួល</span><span>${escapePrintHtml(fmt(depositUsd))}</span></div>
        <div class="row"><span>វិធីបង់៖ ${escapePrintHtml(methodKm)}</span><strong>${escapePrintHtml(fmtKHR(depositUsd, rate))}</strong></div>
      </div>
      <div class="row big"><span>នៅត្រូវទូទាត់</span><span>${escapePrintHtml(fmt(balanceUsd))}</span></div>
      <div class="row"><span>គិតជារៀល (1$=${rate.toLocaleString()}៛)</span><strong>${escapePrintHtml(fmtKHR(balanceUsd, rate))}</strong></div>
      <div class="hr"></div>
      <div class="foot">សូមរក្សាបង្កាន់ដៃនេះសម្រាប់បង្ហាញពេលមកទទួលទំនិញ — សូមអរគុណ!</div>
    </div>
  `;

  printHtmlIsolated({
    docTitle: `បង្កាន់ដៃប្រាក់កក់-${booking.id}`,
    pageCss: "@page { size: 80mm auto; margin: 2mm; }",
    bodyCss: receiptCss,
    html,
  });
}

/**
 * Generates a crisp 2x Retina Official Khmer Deposit Receipt PNG (with customer-safe KHQR
 * for the remaining balance due) so the owner can 1-tap share back via Messenger / Telegram.
 */
export async function shareOrDownloadDepotBookingDepositReceiptImage(
  booking,
  { depotSettings = null } = {},
) {
  if (!booking || typeof document === "undefined") return { shared: false, downloaded: false };
  const info = getHeaderInfo(depotSettings);
  const meta = extractDepotBookingMeta(booking);
  const items = Array.isArray(booking.items) ? booking.items : [];
  const totalUsd = round2(Number(booking.total_usd || 0));
  const depositUsd = round2(Number(meta.depositUsd || 0));
  const balanceUsd = round2(Math.max(0, totalUsd - depositUsd));
  const rate = getRuntimeExchangeRate();
  const isDelivery = meta.fulfillment === "delivery";
  const methodKm = meta.depositMethod === "bank" ? "ABA / KHQR" : "សាច់ប្រាក់";

  const khqrCfg = getEffectiveDepotKhqrConfig(depotSettings);
  const khqrPres = getCustomerKhqrPresentation(khqrCfg, info.nameEn || "SOKLEANG DEPOT");
  const qrAsset =
    balanceUsd > 0.009
      ? await buildQrCanvasForInvoice(khqrCfg, {
          amountUsd: balanceUsd,
          billNumber: booking.id,
          customerName: booking.customer_name || "",
          depotPhone: info.phone,
        })
      : null;

  const W = 780;
  const PAD = 34;
  const rowH = 46;
  const bottomH = qrAsset ? 248 : 178;
  const H = 488 + Math.max(1, items.length) * rowH + bottomH + 46;

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Executive Dark Slate Header + Verified Emerald Stripe
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, 122);
  ctx.fillStyle = "#059669";
  ctx.fillRect(0, 122, W, 6);

  ctx.fillStyle = "#ffffff";
  ctx.font = '800 24px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(info.nameKm, PAD, 46, 445);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = '600 14.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`អាសយដ្ឋាន៖ ${info.address}`, PAD, 76, 445);
  ctx.fillText(`ទូរស័ព្ទ៖ ${info.phone}`, PAD, 102, 445);

  ctx.textAlign = "right";
  ctx.fillStyle = "#34d399";
  ctx.font = '800 19.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("បង្កាន់ដៃទទួលប្រាក់កក់", W - PAD, 46);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 16px ui-monospace, monospace";
  ctx.fillText(`លេខ #${booking.id}`, W - PAD, 75);
  ctx.fillStyle = "#94a3b8";
  ctx.font = '600 13px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(formatKhmerDateTime(booking.created_at || new Date().toISOString()), W - PAD, 102);
  ctx.textAlign = "left";

  // Prominent Emerald Verified Deposit Paid Hero Card
  let y = 148;
  ctx.fillStyle = "#ecfdf5";
  ctx.strokeStyle = "#10b981";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 92, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#065f46";
  ctx.font = '800 15px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`ប្រាក់កក់បានទទួលរួចរាល់ (${methodKm})`, PAD + 20, y + 34);
  ctx.fillStyle = "#047857";
  ctx.font = '600 13.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("ទំនិញត្រូវបានកក់ទុកសុវត្ថិភាពជូនអតិថិជនតាមការណាត់", PAD + 20, y + 62);

  ctx.textAlign = "right";
  ctx.fillStyle = "#047857";
  ctx.font = "900 32px system-ui, sans-serif";
  ctx.fillText(fmt(depositUsd), W - PAD - 20, y + 44);
  ctx.fillStyle = "#065f46";
  ctx.font = '700 14.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(fmtKHR(depositUsd, rate), W - PAD - 20, y + 72);
  ctx.textAlign = "left";

  // Customer + Schedule Info Card
  y += 110;
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 104, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = '800 17.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `អតិថិជន៖ ${booking.customer_name || "អតិថិជនទូទៅ"}${booking.customer_phone ? `  •  ${booking.customer_phone}` : ""}`,
    PAD + 18,
    y + 32,
    W - PAD * 2 - 36,
  );
  ctx.fillStyle = "#334155";
  ctx.font = '700 14.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `${isDelivery ? "ដេប៉ូដឹកជញ្ជូន" : "អតិថិជនមកយកផ្ទាល់"}  •  ណាត់៖ ${formatBookingScheduleKm(meta)}`,
    PAD + 18,
    y + 62,
    W - PAD * 2 - 36,
  );
  ctx.fillStyle = "#64748b";
  ctx.font = '500 14px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `ទីតាំង៖ ${isDelivery ? booking.site_location || "—" : "មកយកនៅដេប៉ូផ្ទាល់"}`,
    PAD + 18,
    y + 88,
    W - PAD * 2 - 36,
  );

  // Items Table Header
  y += 124;
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(PAD, y, W - PAD * 2, 38);
  ctx.fillStyle = "#475569";
  ctx.font = '700 14.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("ល.រ   មុខទំនិញដែលបានកក់", PAD + 14, y + 25);
  ctx.textAlign = "right";
  ctx.fillText("ចំនួន", W - PAD - 190, y + 25);
  ctx.fillText("តម្លៃរាយ", W - PAD - 98, y + 25);
  ctx.fillText("សរុប", W - PAD - 14, y + 25);
  ctx.textAlign = "left";
  y += 38;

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
    ctx.font = '600 15.5px "Noto Sans Khmer", system-ui, sans-serif';
    const label = `${idx + 1}. ${khName(it.name || "")}${it.spec ? ` (${it.spec})` : ""}`;
    ctx.fillText(label, PAD + 14, y + 29, W - PAD * 2 - 295);

    ctx.textAlign = "right";
    ctx.fillStyle = "#334155";
    ctx.font = '600 14.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      formatDepotQtyWithUnit(it.qty_ordered ?? 0, khUnit(it.sale_unit || it.base_unit || "")),
      W - PAD - 190,
      y + 29,
    );
    ctx.fillText(fmt(it.unit_price_usd), W - PAD - 98, y + 29);
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 15.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(fmt(it.line_total_usd), W - PAD - 14, y + 29);
    ctx.textAlign = "left";
    y += rowH;
  });

  // Bottom Totals + Official Customer-Safe KHQR Card for Remaining Balance
  y += 22;
  const leftW = 248;
  if (qrAsset) {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(PAD, y, leftW, 228, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#E1232E";
    ctx.beginPath();
    ctx.roundRect(PAD, y, leftW, 32, [14, 14, 0, 0]);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 13.5px system-ui, sans-serif";
    ctx.fillText(`KHQR • ${khqrPres.bankLabel}`, PAD + 14, y + 21, leftW - 28);

    ctx.drawImage(qrAsset.canvas, PAD + (leftW - 134) / 2, y + 38, 134, 134);
    ctx.textAlign = "center";
    ctx.fillStyle = "#0f172a";
    ctx.font = '800 13px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(khqrPres.merchantName, PAD + leftW / 2, y + 190, leftW - 20);
    ctx.fillStyle = "#b45309";
    ctx.font = '700 13px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(`ស្កេនបង់នៅសល់៖ ${fmt(balanceUsd)}`, PAD + leftW / 2, y + 212, leftW - 20);
    ctx.textAlign = "left";
  }

  const totX = qrAsset ? PAD + leftW + 24 : PAD;
  const totW = W - PAD - totX;
  let ty = y + 24;
  const drawRow = (label, val, opts = {}) => {
    ctx.fillStyle = opts.labelColor || "#475569";
    ctx.font = opts.bold
      ? '800 17px "Noto Sans Khmer", system-ui, sans-serif'
      : '600 15px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(label, totX, ty, totW - 125);
    ctx.textAlign = "right";
    ctx.fillStyle = opts.valColor || "#0f172a";
    ctx.font = opts.bold
      ? '800 19px "Noto Sans Khmer", system-ui, sans-serif'
      : '700 15.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(val, totX + totW, ty);
    ctx.textAlign = "left";
    ty += opts.gap || 28;
  };

  drawRow(`សរុបទំនិញ (${items.length} មុខ)`, fmt(booking.subtotal_usd));
  if (Number(booking.discount_usd || 0) > 0) {
    drawRow("បញ្ចុះតម្លៃ", `-${fmt(booking.discount_usd)}`);
  }
  if (Number(booking.delivery_fee_usd || 0) > 0) {
    drawRow("ថ្លៃដឹកជញ្ជូន", fmt(booking.delivery_fee_usd));
  }
  drawRow("សរុបប៉ាន់ស្មាន", fmt(totalUsd), { bold: true, gap: 28 });
  drawRow(`ប្រាក់កក់បានទទួល (${methodKm})`, `-${fmt(depositUsd)}`, {
    labelColor: "#047857",
    valColor: "#047857",
    gap: 28,
  });

  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(totX, ty - 12);
  ctx.lineTo(totX + totW, ty - 12);
  ctx.stroke();
  ty += 12;

  if (balanceUsd > 0.009) {
    drawRow("នៅត្រូវទូទាត់ពេលទទួល", fmt(balanceUsd), {
      bold: true,
      labelColor: "#b45309",
      valColor: "#b45309",
      gap: 26,
    });
    drawRow("គិតជារៀល", fmtKHR(balanceUsd, rate), {
      labelColor: "#64748b",
      valColor: "#334155",
      gap: 24,
    });
  } else {
    drawRow("ស្ថានភាពទូទាត់", "បង់កក់ពេញ ១០០%", {
      bold: true,
      labelColor: "#047857",
      valColor: "#047857",
      gap: 26,
    });
  }

  if (info.bankAccountText && balanceUsd > 0.009) {
    ctx.fillStyle = "#475569";
    ctx.font = '600 12.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(`គណនី៖ ${info.bankAccountText}`, totX, ty + 8, totW);
  }

  ctx.fillStyle = "#64748b";
  ctx.font = '600 13px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.fillText(
    "សូមរក្សាបង្កាន់ដៃនេះសម្រាប់បង្ហាញពេលមកទទួលទំនិញ — សូមអរគុណ!",
    W / 2,
    H - 18,
    W - PAD * 2,
  );
  ctx.textAlign = "left";

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return { shared: false, downloaded: false };
  const fileName = `deposit-receipt-${booking.id}.png`;

  try {
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `${info.nameKm} — បង្កាន់ដៃប្រាក់កក់ #${booking.id}`,
        text: `បង្កាន់ដៃទទួលប្រាក់កក់ ${fmt(depositUsd)} • ${booking.customer_name || ""} • នៅសល់ ${fmt(balanceUsd)}`,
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
