import { fmt, fmtKHR, getRuntimeExchangeRate } from "../../../../shared/utils/currency.js";
import { escapePrintHtml, loadPrinterPrefs, printHtmlIsolated, printReceiptBluetooth } from "../../../../shared/utils/thermalPrinter.js";
import { formatCambodiaDateTime } from "../../../mart/utils/product.js";
import { round2 } from "../depot.js";
import { getEffectiveDepotKhqrConfig } from "../depotSettings.js";
import { formatKhmerDateTime, khName, formatKhmerInterestRule, escTg, buildDepotDocCss, resolvePrintFontScale, getHeaderInfo, buildQrCanvasForInvoice } from "./common.js";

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
    bodyCss: buildDepotDocCss(resolvePrintFontScale(depotSettings)),
    html,
    docTitle: `តារាងបំណុល-${customer.name || ""}`,
  });
}

// ============================================================================
// KHMER TELEGRAM FORMATTERS FOR SOKLEANG DEPOT
// ============================================================================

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
 * Polite Khmer Debt Reminder Message ready to copy/paste into Messenger, Telegram, or SMS.
 */
export function formatKhmerCreditReminderText(account, depotSettings = null) {
  if (!account) return "";
  const info = getHeaderInfo(depotSettings);
  const khqrCfg = getEffectiveDepotKhqrConfig(depotSettings);
  const bal = round2(Number(account.balanceDueUsd || 0));
  const totalWithInt = round2(
    Number(account.totalPayableWithInterestUsd ?? bal + Number(account.accruedInterestUsd || 0)),
  );
  const rate = getRuntimeExchangeRate();
  const bankLine =
    info.bankAccountText ||
    [
      khqrCfg?.usd_account_information ? `ABA USD: ${khqrCfg.usd_account_information}` : "",
      khqrCfg?.khr_account_information ? `KHR: ${khqrCfg.khr_account_information}` : "",
      khqrCfg?.merchant_name ? `(${khqrCfg.merchant_name})` : "",
    ]
      .filter(Boolean)
      .join(" • ");
  const lines = [
    `ជម្រាបសួរ បង/ពូ ${account.name}`,
    `នេះគឺជាសារជូនដំណឹងតារាងសមតុល្យបំណុលពី ${info.nameKm} (${info.phone})៖`,
    `• ទិញជំពាក់សរុប (Debit)៖ ${fmt(account.totalDebitUsd)}`,
    `• បានទូទាត់សរុប (Credit)៖ ${fmt(account.totalCreditPaidUsd)}`,
    `• នៅជំពាក់ប្រាក់ដើម (Balance)៖ ${fmt(bal)} (${fmtKHR(bal, rate)})`,
    account.accruedInterestUsd > 0.009
      ? `• ការប្រាក់កើតឡើង៖ +${fmt(account.accruedInterestUsd)} (សរុបត្រូវសង៖ ${fmt(totalWithInt)} / ${fmtKHR(totalWithInt, rate)})`
      : null,
    account.nextDueDate ? `• ថ្ងៃសន្យាទូទាត់៖ ${account.nextDueDate}` : null,
    bankLine ? `• គណនីធនាគារសម្រាប់ផ្ទេរប្រាក់៖ ${bankLine}` : null,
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
    pageCss: "@page { size: A4 portrait; margin: 0; }",
    bodyCss: `${buildDepotDocCss(resolvePrintFontScale(depotSettings))} .doc { padding: 12mm 14mm; max-width: 210mm; }`,
    html,
    docTitle: `សៀវភៅបំណុល-${account.name || ""}`,
  });
}

const KHMER_DIGITS = ["០", "១", "២", "៣", "៤", "៥", "៦", "៧", "៨", "៩"];

export function toKhmerNumber(num) {
  return String(num ?? "").replace(/\d/g, (d) => KHMER_DIGITS[Number(d)] || d);
}

export const KHMER_AGREEMENT_RULE_PRESETS = [
  {
    id: "preset_delivery",
    labelKm: "+ លក្ខខណ្ឌដឹកជញ្ជូនទំនិញ",
    labelEn: "+ Delivery & Inspection Clause",
    title: "លក្ខខណ្ឌដឹកជញ្ជូន និងត្រួតពិនិត្យទំនិញ",
    body: "កូនបំណុលបានពិនិត្យទទួលសម្ភារៈគ្រប់ចំនួន និងគុណភាពត្រឹមត្រូវនៅពេលប្រគល់ទទួលរួចរាល់ ហើយមិនអាចបដិសេធបំណុលនៅពេលក្រោយបានឡើយ។",
  },
  {
    id: "preset_collateral",
    labelKm: "+ ការភ្ជាប់អត្តសញ្ញាណប័ណ្ណ / ទ្រព្យធានា",
    labelEn: "+ ID Copy / Security Guarantee",
    title: "ការភ្ជាប់ឯកសារបញ្ជាក់អត្តសញ្ញាណ និងការធានា",
    body: "កូនបំណុលយល់ព្រមភ្ជាប់ច្បាប់ថតចម្លងអត្តសញ្ញាណប័ណ្ណសញ្ជាតិខ្មែរ (ឬសៀវភៅគ្រួសារ) ជាមួយលិខិតនេះ ដើម្បីទុកជាភស្តុតាងសុវត្ថិភាពរហូតដល់ទូទាត់បំណុលដាច់ ១០០%។",
  },
  {
    id: "preset_late",
    labelKm: "+ ករណីសងយឺតយ៉ាវលើសកំណត់",
    labelEn: "+ Overdue / Late Payment Rule",
    title: "ករណីសងយឺតយ៉ាវលើសកាលកំណត់",
    body: "ប្រសិនបើហួសថ្ងៃសន្យាសងលើសពី ៣០ ថ្ងៃដោយគ្មានការទាក់ទងមកដោះស្រាយ ម្ចាស់ដេប៉ូមានសិទ្ធិផ្អាកការលក់ជំពាក់បន្ថែម និងអនុវត្តតាមនីតិវិធីច្បាប់ ដោយរាល់ចំណាយជាបន្ទុករបស់កូនបំណុល។",
  },
];

/**
 * Builds the default standard Cambodian Debt Agreement rules (ប្រការ ១–៤),
 * or hydrates the depot's saved custom template rules (`depotSettings.debt_agreement_rules`).
 */
export function buildDefaultDebtAgreementRules(
  account,
  depotSettings = null,
  { useSavedTemplate = true, dueDateText = "" } = {},
) {
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const principalUsd = round2(Number(account?.balanceDueUsd || 0));
  const accruedInterestUsd = round2(Number(account?.accruedInterestUsd || 0));
  const bal = round2(
    Number(account?.totalPayableWithInterestUsd ?? principalUsd + accruedInterestUsd),
  );
  const intRule = formatKhmerInterestRule(account || {});
  const graceDays = Math.max(0, Math.floor(Number(account?.gracePeriodDays || 0)));
  const creditTermLabel = String(account?.creditTermLabel || "").trim();
  const resolvedDue =
    String(dueDateText || "").trim() ||
    (account?.nextDueDate
      ? formatKhmerDateTime(`${account.nextDueDate}T05:00:00Z`, false)
      : "ថ្ងៃទី ........ ខែ ................ ឆ្នាំ ២០........");

  const savedRules =
    useSavedTemplate && Array.isArray(depotSettings?.debt_agreement_rules)
      ? depotSettings.debt_agreement_rules.filter(
          (r) => r && (String(r.title || "").trim() || String(r.body || "").trim()),
        )
      : [];

  if (savedRules.length > 0) {
    const tokens = {
      "{{customer_name}}": account?.name || "........................",
      "{{depot_name}}": info.nameKm,
      "{{depot_address}}": info.address,
      "{{total_usd}}": fmt(bal),
      "{{total_khr}}": fmtKHR(bal, rate),
      "{{due_date}}": resolvedDue,
      "{{interest_rule}}": intRule || "០% (គ្មានការប្រាក់)",
      "{{guarantor_name}}": account?.guarantorName || "",
    };
    const interpolate = (txt) =>
      Object.entries(tokens).reduce(
        (acc, [k, v]) => acc.split(k).join(v),
        String(txt || ""),
      );
    return savedRules.map((r, idx) => ({
      id: String(r.id || `rule-${idx + 1}`),
      title: interpolate(r.title || `ប្រការ ${toKhmerNumber(idx + 1)}`),
      body: interpolate(r.body || ""),
    }));
  }

  const interestBody = intRule
    ? `ភាគីទាំងពីរបានព្រមព្រៀងគិតការប្រាក់តាមអត្រា ${intRule}${
        graceDays > 0
          ? ` ដោយអនុគ្រោះ ${graceDays} ថ្ងៃដំបូងគ្មានការប្រាក់ គិតចាប់ពីថ្ងៃទិញជំពាក់ដំបូង`
          : ""
      }។ គិតត្រឹមថ្ងៃធ្វើលិខិតនេះ ការប្រាក់កើតឡើងមានចំនួន ${fmt(accruedInterestUsd)}។`
    : "បំណុលនេះត្រូវបានអនុគ្រោះគ្មានការប្រាក់ (០%) ក្នុងរយៈពេលសន្យាទូទាត់។ ប្រសិនបើហួសកាលកំណត់ដោយគ្មានការជូនដំណឹង កូនបំណុលយល់ព្រមទូទាត់តាមការព្រមព្រៀងជាក់ស្តែងជាមួយម្ចាស់ដេប៉ូ។";

  const guarantorPrefix = account?.guarantorName
    ? `អ្នកធានាឈ្មោះ ${account.guarantorName} យល់ព្រមទទួលខុសត្រូវរួមគ្នាក្នុងការធានាទូទាត់បំណុលខាងលើ។ `
    : "";

  return [
    {
      id: "rule-1",
      title: "ប្រការ ១ (ការទទួលស្គាល់បំណុល)",
      body: `ខ្ញុំបាទ / នាងខ្ញុំ ឈ្មោះ ${account?.name || "........................"} សូមទទួលស្គាល់ដោយស្ម័គ្រចិត្ត និងគ្មានការបង្ខិតបង្ខំថា ពិតជាបានទិញជំពាក់សម្ភារៈសំណង់/កសិកម្មពី ${info.nameKm} (${info.address}) នូវទឹកប្រាក់សរុបចំនួន ${fmt(bal)} (${fmtKHR(bal, rate)}) ពិតប្រាកដមែន។`,
    },
    {
      id: "rule-2",
      title: "ប្រការ ២ (កាលកំណត់ និងវិធីទូទាត់សង)",
      body: `កូនបំណុលសន្យាទូទាត់សងប្រាក់ជំពាក់ខាងលើជូនម្ចាស់ដេប៉ូគ្រប់ចំនួនវិញយ៉ាងយូរត្រឹម ${resolvedDue}${creditTermLabel ? ` (រយៈពេល៖ ${creditTermLabel})` : ""}${account?.repaymentNote ? ` — លក្ខខណ្ឌ៖ ${account.repaymentNote}` : ""}។ រាល់ការបង់សងជាដំណាក់កាល ម្ចាស់ដេប៉ូនឹងកាត់សងបំណុលចាស់មុនតាមលំដាប់ (FIFO) និងចេញបង្កាន់ដៃទទួលប្រាក់ជាផ្លូវការ។`,
    },
    {
      id: "rule-3",
      title: "ប្រការ ៣ (លក្ខខណ្ឌការប្រាក់ និងថ្ងៃអនុគ្រោះ)",
      body: interestBody,
    },
    {
      id: "rule-4",
      title: "ប្រការ ៤ (ការទទួលខុសត្រូវ និងសុពលភាពច្បាប់)",
      body: `${guarantorPrefix}ករណីមិនគោរពតាមកិច្ចសន្យា ភាគីកូនបំណុលសូមទទួលខុសត្រូវទាំងស្រុងចំពោះមុខច្បាប់នៃព្រះរាជាណាចក្រកម្ពុជា។ លិខិតនេះធ្វើឡើងជា ០២ ច្បាប់មានតម្លៃស្មើគ្នា និងផ្តិតស្នាមមេដៃស្តាំខាងក្រោមទុកជាភស្តុតាង។`,
    },
  ];
}

/**
 * Prints an Official 1-Page A4 Cambodian Debt Acknowledgment & Repayment Agreement
 * (លិខិតទទួលស្គាល់បំណុល និងកិច្ចសន្យាសងប្រាក់) tailored for Cambodian construction & farm depots:
 *  - Authentic Khmer ceremonial typography: Moul (Royal Motto & Title) + Battambang Serif (Legal Body)
 *  - Clean header (no dashed ornament) + guaranteed single-page A4 proportions (no blank Page 2 spill!)
 *  - Supports custom editable legal articles (ប្រការ ១..N), custom title, National ID & date line.
 */
export function printDepotDebtAgreement(account, depotSettings = null, customOptions = null) {
  if (!account) return;
  const opts = customOptions && typeof customOptions === "object" ? customOptions : {};
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const principalUsd = round2(Number(account.balanceDueUsd || 0));
  const accruedInterestUsd = round2(Number(account.accruedInterestUsd || 0));
  const hasInterest = accruedInterestUsd > 0.009;
  const bal = round2(Number(account.totalPayableWithInterestUsd ?? principalUsd + accruedInterestUsd));
  const intRule = formatKhmerInterestRule(account);
  const graceDays = Math.max(0, Math.floor(Number(account.gracePeriodDays || 0)));
  const nationalId = String(opts.nationalId ?? account.nationalId ?? "").trim();
  const creditTermLabel = String(account.creditTermLabel || "").trim();
  const todayKh = formatKhmerDateTime(new Date().toISOString(), false);
  const startDateKh = account.oldestUnpaidDate
    ? formatKhmerDateTime(`${account.oldestUnpaidDate}T05:00:00Z`, false)
    : todayKh;
  const dueDateKh =
    String(opts.dueDateText || "").trim() ||
    (account.nextDueDate
      ? formatKhmerDateTime(`${account.nextDueDate}T05:00:00Z`, false)
      : "ថ្ងៃទី ........ ខែ ................ ឆ្នាំ ២០........");
  const docTitleText =
    String(opts.docTitle || "").trim() || "លិខិតទទួលស្គាល់បំណុល និងកិច្ចសន្យាសងប្រាក់";
  const placeDateText =
    String(opts.placeDateLine || "").trim() || `ធ្វើនៅខេត្តព្រៃវែង ${todayKh}`;
  const agreementRef = `AGR-${String(account.unpaidOrders?.[0]?.id || Date.now().toString().slice(-6))}`;

  let totalOrigRow = 0;
  let totalPaidRow = 0;
  const unpaidRows = (account.unpaidOrders || [])
    .map((o, i) => {
      const orig = round2(Number(o.total_usd || 0));
      const paid = round2(Number(o.paid_usd || 0));
      const rem = round2(Math.max(0, orig - paid));
      totalOrigRow = round2(totalOrigRow + orig);
      totalPaidRow = round2(totalPaidRow + paid);
      return `
      <tr>
        <td class="center">${i + 1}</td>
        <td style="white-space:nowrap">${escapePrintHtml(formatKhmerDateTime(o.created_at, false) || String(o.created_at || "").slice(0, 10))}</td>
        <td style="font-family:ui-monospace,monospace;font-size:9.5px;white-space:nowrap">${escapePrintHtml(o.id)}</td>
        <td>${escapePrintHtml((o.items || []).map((it) => khName(it.name)).filter(Boolean).join(", ").slice(0, 96))}</td>
        <td class="num">${fmt(orig)}</td>
        <td class="num" style="color:#047857">${paid > 0.009 ? fmt(paid) : "—"}</td>
        <td class="num"><strong>${fmt(rem)}</strong></td>
      </tr>`;
    })
    .join("");

  const activeRules =
    Array.isArray(opts.rules) && opts.rules.length > 0
      ? opts.rules.filter((r) => r && (String(r.title || "").trim() || String(r.body || "").trim()))
      : buildDefaultDebtAgreementRules(account, depotSettings, { dueDateText: dueDateKh });

  const clausesHtml = activeRules
    .map((rule, idx) => {
      const rawTitle = String(rule.title || "").trim() || `ប្រការ ${toKhmerNumber(idx + 1)}`;
      const heading = rawTitle.endsWith("៖") ? rawTitle : `${rawTitle}៖`;
      const body = String(rule.body || "").trim();
      return `
        <div class="clause-item">
          <span class="clause-head">${escapePrintHtml(heading)}</span>
          ${escapePrintHtml(body)}
        </div>`;
    })
    .join("");

  const fontScale = resolvePrintFontScale(depotSettings, opts.fontScale);
  const px = (base) => `${Math.round(base * fontScale * 10) / 10}px`;
  const pagePad = fontScale >= 1.2 ? "5.5mm 8mm" : "7.5mm 10.5mm";
  const borderPad = fontScale >= 1.2 ? "5mm 6.5mm 5.5mm" : "6mm 8mm 6.5mm";
  const thumbW = fontScale >= 1.2 ? "60px" : "64px";
  const thumbH = fontScale >= 1.2 ? "64px" : "70px";

  const agreementCss = `
    .legal-page {
      width: 210mm;
      max-width: 100%;
      margin: 0 auto;
      padding: ${pagePad};
      background: #ffffff;
      color: #0f172a;
      font-family: "Battambang", "Noto Serif Khmer", "Kantumruy Pro", serif;
      font-size: ${px(11.6)};
      line-height: 1.56;
    }
    .legal-border {
      border: 1.5px solid #0f172a;
      padding: ${borderPad};
    }
    .moul {
      font-family: "Moul", "Khmer OS Muol Light", "Battambang", serif;
      font-weight: 400;
    }
    .kingdom-head {
      text-align: center;
      margin-bottom: 6px;
    }
    .kingdom-main {
      font-size: ${px(14.5)};
      letter-spacing: 0.02em;
      color: #0f172a;
    }
    .kingdom-motto {
      font-size: ${px(12)};
      margin-top: 2px;
      margin-bottom: 6px;
      color: #1e293b;
    }
    .title-band {
      border-top: 2px solid #0f172a;
      border-bottom: 1px solid #0f172a;
      padding: 6px 0 5px;
      margin: 0 0 5px;
      text-align: center;
    }
    .title-band .moul {
      font-size: ${px(14.5)};
      color: #0f172a;
    }
    .ref-strip {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: ${px(10.5)};
      color: #475569;
      margin-bottom: 7px;
      font-family: "Kantumruy Pro", "Battambang", sans-serif;
    }
    .party-box {
      border: 1px solid #cbd5e1;
      border-radius: 5px;
      background: #f8fafc;
      padding: 6px 10px;
      margin-bottom: 7px;
      font-size: ${px(11.6)};
      line-height: 1.56;
    }
    .party-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 2px 14px;
    }
    .amount-card {
      margin: 7px 0 8px;
      padding: 7px 12px;
      border: 1.5px solid #0f172a;
      border-radius: 6px;
      background: #f8fafc;
      text-align: center;
    }
    .amount-main {
      font-family: "Kantumruy Pro", system-ui, sans-serif;
      font-size: ${px(17.5)};
      font-weight: 800;
      color: #991b1b;
      letter-spacing: 0.01em;
    }
    .amount-breakdown {
      margin-top: 3px;
      font-size: ${px(10.8)};
      color: #334155;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 2px 12px;
    }
    .legal-table {
      width: 100%;
      border-collapse: collapse;
      margin: 4px 0 8px;
      font-size: ${px(10.8)};
      line-height: 1.4;
      font-family: "Kantumruy Pro", "Battambang", sans-serif;
    }
    .legal-table th, .legal-table td {
      border: 1px solid #64748b;
      padding: 4px 5.5px;
      text-align: left;
      vertical-align: top;
    }
    .legal-table th {
      background: #f1f5f9;
      font-weight: 700;
      color: #0f172a;
    }
    .legal-table tfoot td {
      background: #f8fafc;
      font-weight: 800;
    }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .center { text-align: center; }
    .clauses {
      margin: 5px 0 8px;
      font-size: ${px(11.4)};
      line-height: 1.58;
    }
    .clause-item {
      margin: 4px 0;
      text-align: justify;
    }
    .clause-head {
      font-weight: 700;
      color: #0f172a;
    }
    .sign-block {
      page-break-inside: avoid;
      break-inside: avoid;
      margin-top: 8px;
    }
    .date-line {
      text-align: right;
      font-size: ${px(11.4)};
      font-style: italic;
      color: #1e293b;
      margin-bottom: 8px;
    }
    .thumb-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
      text-align: center;
      font-size: ${px(11)};
    }
    .thumb-title {
      font-weight: 700;
      color: #0f172a;
      margin-bottom: 5px;
    }
    .thumb-box {
      width: ${thumbW};
      height: ${thumbH};
      border: 1.2px dashed #475569;
      border-radius: 5px;
      margin: 0 auto 5px;
      background: #ffffff;
    }
    .thumb-name {
      font-weight: 700;
      color: #0f172a;
    }
    .thumb-sub {
      font-size: ${px(10)};
      color: #64748b;
    }
    @media screen and (max-width: 820px) {
      .legal-page { width: 100%; padding: 10px; }
      .legal-border { padding: 12px; }
      .party-grid { grid-template-columns: 1fr; }
    }
  `;

  const html = `
    <div class="legal-page">
      <div class="legal-border">
        <div class="kingdom-head">
          <div class="moul kingdom-main">ព្រះរាជាណាចក្រកម្ពុជា</div>
          <div class="moul kingdom-motto">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
          <div class="title-band">
            <div class="moul">${escapePrintHtml(docTitleText)}</div>
          </div>
        </div>

        <div class="ref-strip">
          <span><strong>ម្ចាស់បំណុល៖</strong> ${escapePrintHtml(info.nameKm)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</span>
          <span style="font-family:ui-monospace,monospace">លេខយោង៖ ${escapePrintHtml(agreementRef)}</span>
        </div>

        <div class="party-box">
          <div class="party-grid">
            <div><strong>កូនបំណុល (អ្នកទិញជំពាក់)៖</strong> ${escapePrintHtml(account.name)}</div>
            <div><strong>លេខអត្តសញ្ញាណប័ណ្ណ៖</strong> ${escapePrintHtml(nationalId || "........................................")}</div>
            <div><strong>លេខទូរស័ព្ទ៖</strong> ${escapePrintHtml(account.phone || "........................................")}</div>
            <div><strong>កាលបរិច្ឆេទជំពាក់ដំបូង៖</strong> ${escapePrintHtml(startDateKh)}</div>
          </div>
          <div style="margin-top:3px">
            <strong>អាសយដ្ឋានបច្ចុប្បន្ន៖</strong> ${escapePrintHtml(account.siteLocation || "ភូមិ........................ ឃុំ........................ ស្រុក........................ ខេត្តព្រៃវែង")}
          </div>
          ${
            account.guarantorName
              ? `<div style="margin-top:3px;border-top:1px dashed #cbd5e1;padding-top:3px">
                   <strong>អ្នកធានារួមគ្នា៖</strong> ${escapePrintHtml(account.guarantorName)}
                   ${account.guarantorPhone ? ` • <strong>ទូរស័ព្ទ៖</strong> ${escapePrintHtml(account.guarantorPhone)}` : ""}
                 </div>`
              : ""
          }
        </div>

        <div class="amount-card">
          <div style="font-size:${px(11)};font-weight:700;color:#475569;margin-bottom:1px">
            ទឹកប្រាក់នៅជំពាក់សរុបត្រូវទូទាត់សងជូន ${escapePrintHtml(info.nameKm)}
          </div>
          <div class="amount-main">${fmt(bal)}  (ស្មើនឹង ${fmtKHR(bal, rate)})</div>
          <div class="amount-breakdown">
            <span>ប្រាក់ដើមនៅជំពាក់៖ <strong>${fmt(principalUsd)}</strong></span>
            ${
              hasInterest
                ? `<span>• ការប្រាក់កើតឡើង${intRule ? ` (${escapePrintHtml(intRule)})` : ""}៖ <strong style="color:#b45309">+${fmt(accruedInterestUsd)}</strong></span>`
                : `<span>• ការប្រាក់៖ <strong>${intRule ? escapePrintHtml(intRule) : "0% (គ្មានការប្រាក់)"}</strong></span>`
            }
            ${graceDays > 0 ? `<span>• អនុគ្រោះគ្មានការប្រាក់៖ <strong>${graceDays} ថ្ងៃដំបូង</strong></span>` : ""}
            <span>• កំណត់ត្រូវសង៖ <strong>${escapePrintHtml(dueDateKh)}</strong>${creditTermLabel ? ` (${escapePrintHtml(creditTermLabel)})` : ""}</span>
          </div>
        </div>

        ${
          unpaidRows
            ? `<div style="font-size:${px(11.4)};font-weight:700;margin-bottom:2px">តារាងបញ្ជីវិក្កយបត្រ / បំណុលលម្អិតដែលនៅជំពាក់៖</div>
               <table class="legal-table">
                 <thead>
                   <tr>
                     <th class="center" style="width:24px">ល.រ</th>
                     <th>កាលបរិច្ឆេទ</th>
                     <th>លេខកូដ</th>
                     <th>បរិយាយសម្ភារៈ</th>
                     <th class="num">ដើម ($)</th>
                     <th class="num">បានសង</th>
                     <th class="num">នៅខ្វះ ($)</th>
                   </tr>
                 </thead>
                 <tbody>${unpaidRows}</tbody>
                 <tfoot>
                   <tr>
                     <td colspan="4" class="num">សរុបបំណុលប្រាក់ដើម</td>
                     <td class="num">${fmt(totalOrigRow)}</td>
                     <td class="num" style="color:#047857">${fmt(totalPaidRow)}</td>
                     <td class="num" style="color:#991b1b">${fmt(principalUsd)}</td>
                   </tr>
                 </tfoot>
               </table>`
            : ""
        }

        <div class="clauses">
          ${clausesHtml}
        </div>

        <div class="sign-block">
          <div class="date-line">
            ${escapePrintHtml(placeDateText)}
          </div>

          <div class="thumb-grid">
            <div>
              <div class="thumb-title">ស្នាមមេដៃស្តាំ កូនបំណុល</div>
              <div class="thumb-box"></div>
              <div class="thumb-name">${escapePrintHtml(account.name)}</div>
              ${account.phone ? `<div class="thumb-sub">ទូរស័ព្ទ៖ ${escapePrintHtml(account.phone)}</div>` : ""}
            </div>
            <div>
              <div class="thumb-title">ស្នាមមេដៃស្តាំ អ្នកធានា / សាក្សី</div>
              <div class="thumb-box"></div>
              <div class="thumb-name">${escapePrintHtml(account.guarantorName || "................................")}</div>
              ${account.guarantorPhone ? `<div class="thumb-sub">ទូរស័ព្ទ៖ ${escapePrintHtml(account.guarantorPhone)}</div>` : ""}
            </div>
            <div>
              <div class="thumb-title">ហត្ថលេខា ម្ចាស់ដេប៉ូ (ម្ចាស់បំណុល)</div>
              <div class="thumb-box"></div>
              <div class="thumb-name">${escapePrintHtml(info.nameKm)}</div>
              <div class="thumb-sub">ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 0; }",
    bodyCss: agreementCss,
    html,
    docTitle: `លិខិតទទួលស្គាល់បំណុល-${account.name || ""}`,
  });
}

/**
 * Generates a crisp high-DPI Pure-Khmer Cambodian Thumbprint Debt Agreement PNG
 * so smartphone / iOS PWA users can 1-tap share, save, or print the official agreement cleanly!
 */
export async function shareOrDownloadDebtAgreementImage(
  account,
  depotSettings = null,
  customOptions = null,
) {
  if (!account || typeof document === "undefined") {
    return { shared: false, downloaded: false };
  }
  const opts = customOptions && typeof customOptions === "object" ? customOptions : {};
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
  const nationalId = String(opts.nationalId ?? account.nationalId ?? "").trim();
  const dueDateText =
    String(opts.dueDateText || "").trim() ||
    account.nextDueDate ||
    "........ / ........ / 20........";
  const docTitleText =
    String(opts.docTitle || "").trim() || "លិខិតទទួលស្គាល់បំណុល និងកិច្ចសន្យាសងប្រាក់";
  const placeDateText =
    String(opts.placeDateLine || "").trim() || `ធ្វើនៅខេត្តព្រៃវែង ${todayKh}`;
  const customRules =
    Array.isArray(opts.rules) && opts.rules.length > 0
      ? opts.rules.filter((r) => r && (String(r.title || "").trim() || String(r.body || "").trim()))
      : buildDefaultDebtAgreementRules(account, depotSettings, { dueDateText });

  const fs = Math.min(1.26, Math.max(0.9, resolvePrintFontScale(depotSettings, opts.fontScale)));
  const fpx = (b) => Math.round(b * fs * 10) / 10;
  const W = 800;
  const PAD = 40;
  const rowH = Math.round(42 * Math.max(1, fs * 0.96));
  const clauseLineH = Math.round(23 * fs);
  const maxTextW = W - PAD * 2;

  // Measure wrapped clause lines so canvas height always fits cleanly without clipping
  const measureCanvas = document.createElement("canvas");
  const mCtx = measureCanvas.getContext("2d");
  mCtx.font = `500 ${fpx(14)}px "Battambang", "Noto Sans Khmer", system-ui, sans-serif`;
  const wrapText = (text, maxW) => {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const lines = [];
    let current = "";
    for (const w of words) {
      const next = current ? `${current} ${w}` : w;
      if (mCtx.measureText(next).width <= maxW) {
        current = next;
      } else {
        if (current) lines.push(current);
        current = w;
      }
    }
    if (current) lines.push(current);
    return lines.length ? lines : [""];
  };
  const wrappedClauses = customRules.map((r, idx) => {
    const head = String(r.title || "").trim() || `ប្រការ ${toKhmerNumber(idx + 1)}`;
    const prefix = head.endsWith("៖") ? head : `${head}៖`;
    return wrapText(`${prefix} ${String(r.body || "").trim()}`, maxTextW);
  });
  const totalClauseLines = wrappedClauses.reduce((s, lines) => s + lines.length, 0);
  const clausesH = totalClauseLines * clauseLineH + wrappedClauses.length * 10 + 20;

  const tableH = unpaidOrders.length > 0 ? 76 + unpaidOrders.length * rowH : 0;
  const H = 660 + tableH + clausesH + (hasInterest ? 38 : 0);

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  // Clean Official Paper Canvas
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, W - 32, H - 32);

  // Kingdom of Cambodia Official Header
  let y = 54;
  ctx.textAlign = "center";
  ctx.fillStyle = "#0f172a";
  ctx.font = '800 20px "Moul", "Noto Sans Khmer", serif';
  ctx.fillText("ព្រះរាជាណាចក្រកម្ពុជា", W / 2, y);
  y += 26;
  ctx.font = '700 16px "Moul", "Noto Sans Khmer", serif';
  ctx.fillText("ជាតិ  សាសនា  ព្រះមហាក្សត្រ", W / 2, y);
  y += 18;

  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();

  y += 32;
  ctx.font = '800 21px "Moul", "Noto Sans Khmer", serif';
  ctx.fillText(docTitleText, W / 2, y, maxTextW);
  y += 24;
  ctx.fillStyle = "#475569";
  ctx.font = '600 13.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`${info.nameKm} • ${info.address} • ទូរស័ព្ទ៖ ${info.phone}`, W / 2, y);
  y += 14;

  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();
  ctx.textAlign = "left";

  // Debtor Information Block
  y += 26;
  ctx.fillStyle = "#0f172a";
  ctx.font = '600 15px "Battambang", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `កូនបំណុល៖ ${account.name || "—"}   •   អត្តសញ្ញាណប័ណ្ណ៖ ${nationalId || ".................."}   •   ទូរស័ព្ទ៖ ${account.phone || ".................."}`,
    PAD,
    y,
    maxTextW,
  );
  y += 26;
  ctx.fillStyle = "#334155";
  ctx.font = '500 14.5px "Battambang", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `អាសយដ្ឋាន៖ ${account.siteLocation || "................................................................"}`,
    PAD,
    y,
    maxTextW,
  );
  y += 20;

  // Highlighted Debt Total Box (Principal + Accrued Interest)
  const boxH = hasInterest ? 96 : 68;
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(PAD, y, maxTextW, boxH, 10);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#991b1b";
  ctx.font = '900 23px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `${fmt(totalPayable)}  (ស្មើនឹង ${fmtKHR(totalPayable, rate)})`,
    W / 2,
    y + 38,
    maxTextW - 24,
  );
  if (hasInterest) {
    ctx.fillStyle = "#92400e";
    ctx.font = '700 14px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      `ប្រាក់ដើមនៅជំពាក់៖ ${fmt(principalUsd)}   +   ការប្រាក់កើតឡើង${intRule ? ` (${intRule})` : ""}៖ +${fmt(accruedInterestUsd)}`,
      W / 2,
      y + 72,
      maxTextW - 24,
    );
  }
  ctx.textAlign = "left";
  y += boxH + 20;

  // Unpaid Entries Table
  if (unpaidOrders.length > 0) {
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 14px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("បញ្ជីវិក្កយបត្រ / បំណុលដែលនៅជំពាក់៖", PAD, y + 8);
    y += 18;

    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(PAD, y, maxTextW, 34);
    ctx.fillStyle = "#475569";
    ctx.font = '700 13.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("ល.រ   លេខកូដ / បរិយាយសម្ភារៈ", PAD + 10, y + 22);
    ctx.textAlign = "right";
    ctx.fillText("កាលបរិច្ឆេទ", W - PAD - 125, y + 22);
    ctx.fillText("នៅខ្វះ", W - PAD - 10, y + 22);
    ctx.textAlign = "left";
    y += 34;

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
      ctx.font = '600 13.5px "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(
        `${idx + 1}. ${o.id}${desc ? ` • ${desc}` : ""}`,
        PAD + 10,
        y + 24,
        maxTextW - 260,
      );
      ctx.textAlign = "right";
      ctx.fillStyle = "#64748b";
      ctx.font = '500 12.5px "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(
        formatKhmerDateTime(o.created_at, false) || String(o.created_at || "").slice(0, 10),
        W - PAD - 125,
        y + 24,
      );
      ctx.fillStyle = "#991b1b";
      ctx.font = "800 14px system-ui, sans-serif";
      ctx.fillText(fmt(rem), W - PAD - 10, y + 24);
      ctx.textAlign = "left";
      y += rowH;
    });
    y += 16;
  }

  // Legal Articles / Custom Rules
  ctx.fillStyle = "#0f172a";
  ctx.font = `500 ${fpx(14)}px "Battambang", "Noto Sans Khmer", system-ui, sans-serif`;
  wrappedClauses.forEach((lines) => {
    lines.forEach((line) => {
      y += clauseLineH;
      ctx.fillText(line, PAD, y, maxTextW);
    });
    y += 10;
  });

  // Date & 3 Official Thumbprint Boxes
  y += 22;
  ctx.textAlign = "right";
  ctx.fillStyle = "#334155";
  ctx.font = '600 14px "Battambang", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(placeDateText, W - PAD, y);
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
      bodyCss: buildDepotDocCss(resolvePrintFontScale(depotSettings)),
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
    bodyCss: buildDepotDocCss(resolvePrintFontScale(depotSettings)),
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

export function formatContractorBalanceTelegram(customer, summary = {}, depotSettings = null) {
  if (!customer) return "";
  const info = getHeaderInfo(depotSettings);
  return [
    `💳 <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — តារាងសរុបបំណុលការដ្ឋាន</b>`,
    `📞 ទូរស័ព្ទដេប៉ូ៖ ${escTg(info.phone)}`,
    `----------------------------------------`,
    `👤 មេជាង / អតិថិជន៖ <b>${escTg(customer.name)}</b>`,
    customer.phone ? `📞 ទូរស័ព្ទ៖ ${escTg(customer.phone)}` : null,
    customer.site_location ? `📍 ការដ្ឋាន៖ ${escTg(customer.site_location)}` : null,
    `🧾 វិក្កយបត្រសរុប៖ ${summary.ordersCount || 0} (នៅជំពាក់ ${summary.unpaidCount || 0})`,
    Number(summary.oldestUnpaidDays || 0) > 0
      ? `⏳ រយៈពេលជំពាក់យូរបំផុត៖ ${summary.oldestUnpaidDays} ថ្ងៃ`
      : null,
    `💵 សរុបទិញទាំងអស់៖ ${fmt(summary.totalBilledUsd)}`,
    `✅ បានទូទាត់សរុប៖ ${fmt(summary.totalPaidUsd)}`,
    `🚨 នៅជំពាក់សរុប៖ <b>${fmt(summary.balanceDueUsd)}</b> (${fmtKHR(summary.balanceDueUsd)})`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function formatContractorMonthlyReminderText(
  customer,
  summary = {},
  { monthLabel = "", depotSettings = null } = {},
) {
  if (!customer) return "";
  const info = getHeaderInfo(depotSettings);
  return [
    `សួស្តីបង ${customer.name}!`,
    `នេះជាតារាងបិទបញ្ជីប្រចាំខែ ${monthLabel} ពី ${info.nameKm} (📞 ${info.phone})`,
    customer.site_location ? `📍 ការដ្ឋាន៖ ${customer.site_location}` : null,
    `🧾 វិក្កយបត្រមិនទាន់សង៖ ${summary.unpaidCount || 0} វិក្កយបត្រ`,
    `💵 សរុបនៅជំពាក់៖ ${fmt(summary.balanceDueUsd)} (${fmtKHR(summary.balanceDueUsd)})`,
    `សូមអរគុណបងច្រើនដែលតែងតែគាំទ្រដេប៉ូយើងខ្ញុំ!`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Formats a polite, ready-to-paste Khmer Payment Reminder message for Credit Book debtors,
 * including Principal, Accrued Interest (if any), Total Payable (USD + KHR), Due Date & real ABA Bank details.
 */
export function formatDepotCreditReminderPlainText(acc, depotSettings = null) {
  if (!acc) return "";
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const khqrCfg = getEffectiveDepotKhqrConfig(depotSettings);
  const principalUsd = round2(Number(acc.balanceDueUsd || 0));
  const interestUsd = round2(Number(acc.accruedInterestUsd || 0));
  const hasInterest = interestUsd > 0.009;
  const grandTotalUsd = round2(
    Number(acc.totalPayableWithInterestUsd ?? principalUsd + interestUsd),
  );
  const intRule = formatKhmerInterestRule(acc);

  const bankLine =
    info.bankAccountText ||
    [
      khqrCfg?.usd_account_information ? `ABA USD: ${khqrCfg.usd_account_information}` : "",
      khqrCfg?.khr_account_information ? `KHR: ${khqrCfg.khr_account_information}` : "",
      khqrCfg?.merchant_name ? `(${khqrCfg.merchant_name})` : "",
    ]
      .filter(Boolean)
      .join(" • ");

  const lines = [
    `សួស្តីបង ${acc.name || ""}`,
    `នេះជាសាររំលឹកបញ្ជីជំពាក់ពី ${info.nameKm} (ទូរស័ព្ទ៖ ${info.phone})`,
    acc.siteLocation ? `ទីតាំង៖ ${acc.siteLocation}` : null,
    `--------------------------------`,
    `• ប្រាក់ដើមនៅជំពាក់៖ ${fmt(principalUsd)} (${fmtKHR(principalUsd, rate)})`,
    hasInterest
      ? `• ការប្រាក់កើតឡើង${intRule ? ` (${intRule})` : ""}៖ +${fmt(interestUsd)}`
      : null,
    hasInterest
      ? `• សរុបត្រូវទូទាត់ (ដើម + ការប្រាក់)៖ ${fmt(grandTotalUsd)} (${fmtKHR(grandTotalUsd, rate)})`
      : null,
    acc.nextDueDate ? `• ថ្ងៃសន្យាទូទាត់៖ ${acc.nextDueDate}` : null,
    acc.oldestUnpaidDate ? `• កាលបរិច្ឆេទជំពាក់ដំបូង៖ ${acc.oldestUnpaidDate}` : null,
    `--------------------------------`,
    bankLine ? `គណនីធនាគារសម្រាប់ផ្ទេរប្រាក់៖ ${bankLine}` : null,
    `បើបងបានផ្ទេរប្រាក់រួចរាល់ សូមជួយផ្ញើវិក្កយបត្រមកខាងដេប៉ូផង។ សូមអរគុណបងច្រើន!`,
  ];
  return lines.filter(Boolean).join("\n");
}
