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
  const paidAll = round2(Number(account.totalAllPaidUsd ?? account.totalCreditPaidUsd ?? 0));
  const intPaid = round2(Number(account.totalInterestPaidUsd || 0));
  const prinPaid = round2(Number(account.totalCreditPaidUsd || 0));
  const lines = [
    `ជម្រាបសួរ បង/ពូ ${account.name}`,
    `នេះគឺជាសារជូនដំណឹងតារាងសមតុល្យបំណុលពី ${info.nameKm} (${info.phone})៖`,
    `• ទិញជំពាក់សរុប (Debit)៖ ${fmt(account.totalDebitUsd)}`,
    `• បានទូទាត់សរុប (Credit)៖ ${fmt(paidAll)}${intPaid > 0.009 ? ` (ដើម ${fmt(prinPaid)} + ការប្រាក់ ${fmt(intPaid)})` : ""}`,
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
        <td>${escapePrintHtml(khName(ev.description || ""))}${ev.isInterestPayment ? ` <span style="font-size:9.5px;color:#b45309;font-weight:700">[បង់ការប្រាក់]</span>` : ""}</td>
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
        <div class="t-row" style="color:#047857"><span>ឥណទានសរុប (បានទូទាត់ទាំងអស់)</span><span>-${fmt(account.totalAllPaidUsd ?? account.totalCreditPaidUsd)}</span></div>
        ${
          Number(account.totalInterestPaidUsd || 0) > 0.009
            ? `<div class="t-row" style="font-size:10.5px;color:#475569"><span>• កាត់ប្រាក់ដើម ${fmt(account.totalCreditPaidUsd)} / កាត់ការប្រាក់ ${fmt(account.totalInterestPaidUsd)}</span><span></span></div>`
            : ""
        }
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

export const AGREEMENT_AMOUNT_DISPLAY_MODES = [
  {
    id: "no_total_no_interest",
    km: "មិនបង្ហាញតម្លៃសរុប & ការប្រាក់",
    en: "Hide Total & Interest",
    hintKm: "សម្រាប់ផ្តិតស្នាមមេដៃទទួលស្គាល់បំណុលដំបូង (គ្មានតម្លៃសរុប និងគ្មានការប្រាក់)",
    hintEn: "For initial debtor thumbprint without showing grand total or interest",
  },
  {
    id: "principal_only",
    km: "បង្ហាញតែប្រាក់ដើម (គ្មានការប្រាក់)",
    en: "Principal Only (No Interest)",
    hintKm: "បង្ហាញប្រាក់ដើមជំពាក់ និងអត្រាការប្រាក់ព្រមព្រៀង ដោយមិនគណនាការប្រាក់កើតឡើង",
    hintEn: "Shows principal debt & agreed rate without accrued interest total",
  },
  {
    id: "full_with_interest",
    km: "បង្ហាញប្រាក់ដើម + ការប្រាក់សរុប",
    en: "Principal + Accrued Interest",
    hintKm: "បង្ហាញប្រាក់ដើម ការប្រាក់កើតឡើង និងសរុបត្រូវសងគិតត្រឹមថ្ងៃនេះ",
    hintEn: "Shows principal, accrued interest, and full grand total as of today",
  },
];

export function normalizeAgreementAmountMode(mode) {
  if (mode === "no_total_no_interest" || mode === "principal_only" || mode === "full_with_interest") {
    return mode;
  }
  return "full_with_interest";
}

function formatDurationKhmer(daysInput) {
  const days = Math.max(0, Math.floor(Number(daysInput || 0)));
  if (days >= 365) {
    const yrs = Math.floor(days / 365);
    const remMos = Math.floor((days % 365) / 30);
    return remMos > 0 ? `${yrs} ឆ្នាំ ${remMos} ខែ` : `${yrs} ឆ្នាំ`;
  }
  if (days >= 30) {
    const mos = Math.floor(days / 30);
    const remDays = days % 30;
    return remDays > 0 ? `${mos} ខែ ${remDays} ថ្ងៃ` : `${mos} ខែ`;
  }
  return `${days} ថ្ងៃ`;
}

export function resolveAccountOriginalPurchaseDate(account, refDateIso = "") {
  const candidates = [];
  if (account?.oldestUnpaidDate) candidates.push(String(account.oldestUnpaidDate).slice(0, 10));
  for (const o of account?.allOrders || []) {
    if (o?.created_at) candidates.push(String(o.created_at).slice(0, 10));
  }
  const valid = candidates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const todayIso = new Date().toISOString().slice(0, 10);
  const isoDate = valid[0] || todayIso;
  const endIso = /^\d{4}-\d{2}-\d{2}$/.test(String(refDateIso || "").slice(0, 10))
    ? String(refDateIso).slice(0, 10)
    : todayIso;
  const startMs = Date.parse(`${isoDate}T05:00:00Z`) || Date.now();
  const endMs = Date.parse(`${endIso}T05:00:00Z`) || Date.now();
  const daysElapsed = Math.max(0, Math.floor((endMs - startMs) / 86400000));
  return {
    isoDate,
    khmerDate: formatKhmerDateTime(`${isoDate}T05:00:00Z`, false),
    endIso,
    endKhmerDate: formatKhmerDateTime(`${endIso}T05:00:00Z`, false),
    daysElapsed,
    durationKm: formatDurationKhmer(daysElapsed),
  };
}

function isInterestPaymentNote(note = "") {
  const n = String(note || "").toLowerCase();
  return n.includes("ការប្រាក់") || n.includes("interest");
}

/**
 * Computes transparent settlement breakdown for Document 2 (Partial Settlement or Full Payoff Certificate)
 * keeping Original Purchase Date, Original Principal, Accrued/Agreed Interest, Interest Waiver,
 * Payments Received, and New Remaining Balance exact to the cent.
 */
export function computeDebtSettlementSnapshot(account, opts = {}) {
  const refDateIso = String(opts.settlementDateIso || "").slice(0, 10) || new Date().toISOString().slice(0, 10);
  const origMeta = resolveAccountOriginalPurchaseDate(account, refDateIso);
  const customOrigIso = /^\d{4}-\d{2}-\d{2}$/.test(String(opts.originalDateIso || "").slice(0, 10))
    ? String(opts.originalDateIso).slice(0, 10)
    : origMeta.isoDate;
  const origStartMs = Date.parse(`${customOrigIso}T05:00:00Z`) || Date.now();
  const settleEndMs = Date.parse(`${origMeta.endIso}T05:00:00Z`) || Date.now();
  const daysElapsed = Math.max(0, Math.floor((settleEndMs - origStartMs) / 86400000));

  const originalPrincipalUsd = round2(
    Math.max(0, Number(opts.originalPrincipalUsd ?? account?.totalDebitUsd ?? account?.balanceDueUsd ?? 0)),
  );
  const recordedPrincipalPaidUsd = round2(
    Math.max(0, Number(opts.principalPaidUsd ?? account?.totalCreditPaidUsd ?? 0)),
  );
  const baseRemainingPrincipalUsd = round2(
    Math.max(
      0,
      Number(opts.remainingPrincipalUsd ?? account?.balanceDueUsd ?? Math.max(0, originalPrincipalUsd - recordedPrincipalPaidUsd)),
    ),
  );

  // Detect interest payments already recorded in credit_meta V2 or accountPayments
  const recordedInterestPaidUsd = round2(
    account?.totalInterestPaidUsd !== undefined
      ? Number(account.totalInterestPaidUsd || 0)
      : (account?.accountPayments || []).reduce((sum, p) => {
          const amt = Number(p?.amount_usd || 0);
          if (amt > 0 && isInterestPaymentNote(p?.reference_note)) return sum + amt;
          return sum;
        }, 0),
  );
  const baseInterestPaidUsd = round2(
    Math.max(0, Number(opts.interestPaidUsd ?? recordedInterestPaidUsd)),
  );

  const rawAccruedInterestUsd = round2(
    Math.max(0, Number(opts.accruedInterestUsd ?? account?.accruedInterestUsd ?? 0)),
  );
  const interestWaiverUsd = round2(
    Math.min(rawAccruedInterestUsd, Math.max(0, Number(opts.interestWaiverUsd ?? 0))),
  );
  const baseUnpaidInterestUsd = round2(Math.max(0, rawAccruedInterestUsd - interestWaiverUsd));

  const latestPaymentRow = (account?.accountPayments || [])
    .filter((p) => Number(p?.amount_usd || 0) > 0)
    .slice(-1)[0];
  const thisPaymentUsd = round2(
    Math.max(
      0,
      Number(
        opts.thisPaymentUsd !== undefined && opts.thisPaymentUsd !== ""
          ? opts.thisPaymentUsd
          : latestPaymentRow?.amount_usd || 0,
      ),
    ),
  );

  // When admin enters a new draft payment right inside Document 2 BEFORE recording it in DB
  // (`paymentAlreadyRecorded === false`), apply it live to the preview & printed document!
  const isDraftUnrecordedPayment =
    opts.paymentAlreadyRecorded === false && thisPaymentUsd > 0.009;
  const allocMode =
    opts.allocationMode === "principal_first" || opts.allocationMode === "interest_only"
      ? opts.allocationMode
      : "interest_first";

  let draftInterestAppliedUsd = 0;
  let draftPrincipalAppliedUsd = 0;
  if (isDraftUnrecordedPayment) {
    if (allocMode === "interest_only") {
      draftInterestAppliedUsd = round2(Math.min(thisPaymentUsd, baseUnpaidInterestUsd));
    } else if (allocMode === "principal_first") {
      draftPrincipalAppliedUsd = round2(Math.min(thisPaymentUsd, baseRemainingPrincipalUsd));
      const excess = round2(Math.max(0, thisPaymentUsd - draftPrincipalAppliedUsd));
      draftInterestAppliedUsd = round2(Math.min(excess, baseUnpaidInterestUsd));
    } else {
      draftInterestAppliedUsd = round2(Math.min(thisPaymentUsd, baseUnpaidInterestUsd));
      const rem = round2(Math.max(0, thisPaymentUsd - draftInterestAppliedUsd));
      draftPrincipalAppliedUsd = round2(Math.min(rem, baseRemainingPrincipalUsd));
    }
  }

  const principalPaidUsd = round2(recordedPrincipalPaidUsd + draftPrincipalAppliedUsd);
  const remainingPrincipalUsd = round2(Math.max(0, baseRemainingPrincipalUsd - draftPrincipalAppliedUsd));
  const interestPaidUsd = round2(baseInterestPaidUsd + draftInterestAppliedUsd);
  const unpaidInterestUsd = round2(Math.max(0, baseUnpaidInterestUsd - draftInterestAppliedUsd));

  const totalInterestAgreedUsd = round2(interestPaidUsd + unpaidInterestUsd);
  const grandTotalWithInterestUsd = round2(originalPrincipalUsd + totalInterestAgreedUsd);
  const totalPaidAllUsd = round2(principalPaidUsd + interestPaidUsd);
  const remainingTotalDueUsd = round2(Math.max(0, remainingPrincipalUsd + unpaidInterestUsd));

  const isFullPayoff =
    opts.settlementType === "full" ||
    (opts.settlementType !== "partial" &&
      remainingPrincipalUsd <= 0.009 &&
      unpaidInterestUsd <= 0.009);

  return {
    originalDateIso: customOrigIso,
    originalDateKh: formatKhmerDateTime(`${customOrigIso}T05:00:00Z`, false),
    settlementDateIso: origMeta.endIso,
    settlementDateKh: origMeta.endKhmerDate,
    daysElapsed,
    durationKm: formatDurationKhmer(daysElapsed),
    originalPrincipalUsd,
    principalPaidUsd,
    remainingPrincipalUsd,
    rawAccruedInterestUsd,
    interestWaiverUsd,
    interestPaidUsd,
    unpaidInterestUsd,
    totalInterestAgreedUsd,
    grandTotalWithInterestUsd,
    totalPaidAllUsd,
    thisPaymentUsd,
    isDraftUnrecordedPayment,
    draftInterestAppliedUsd,
    draftPrincipalAppliedUsd,
    draftAppliedUsd: round2(draftInterestAppliedUsd + draftPrincipalAppliedUsd),
    remainingTotalDueUsd: isFullPayoff ? 0 : remainingTotalDueUsd,
    isFullPayoff,
    agreementRef: `AGR-${String(account?.unpaidOrders?.[0]?.id || account?.allOrders?.[0]?.id || Date.now().toString().slice(-6))}`,
    settlementRef: `SET-${String(account?.allOrders?.[0]?.id || Date.now().toString().slice(-6))}`,
  };
}

/**
 * Builds the default standard Cambodian Debt Agreement rules (ប្រការ ១–៤),
 * supporting 3 display modes:
 *  - "no_total_no_interest": Initial agreement without showing calculated totals or interest amounts
 *  - "principal_only": Shows principal debt + agreed rate rule without accrued interest
 *  - "full_with_interest": Full live principal + accrued interest + grand total (default for backwards compatibility)
 */
export function buildDefaultDebtAgreementRules(
  account,
  depotSettings = null,
  {
    useSavedTemplate = true,
    dueDateText = "",
    amountDisplayMode = "full_with_interest",
    guarantorName = "",
  } = {},
) {
  const mode = normalizeAgreementAmountMode(amountDisplayMode);
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const principalUsd = round2(Number(account?.balanceDueUsd || account?.totalDebitUsd || 0));
  const accruedInterestUsd = round2(Number(account?.accruedInterestUsd || 0));
  const bal = round2(
    Number(account?.totalPayableWithInterestUsd ?? principalUsd + accruedInterestUsd),
  );
  const intRule = formatKhmerInterestRule(account || {});
  const graceDays = Math.max(0, Math.floor(Number(account?.gracePeriodDays || 0)));
  const creditTermLabel = String(account?.creditTermLabel || "").trim();
  const origDate = resolveAccountOriginalPurchaseDate(account);
  const resolvedDue =
    String(dueDateText || "").trim() ||
    (account?.nextDueDate
      ? formatKhmerDateTime(`${account.nextDueDate}T05:00:00Z`, false)
      : "ថ្ងៃទី ........ ខែ ................ ឆ្នាំ ២០........");
  const resolvedGuarantor = String(guarantorName || account?.guarantorName || "").trim();

  const savedRules =
    useSavedTemplate &&
    mode === "full_with_interest" &&
    Array.isArray(depotSettings?.debt_agreement_rules)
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
      "{{guarantor_name}}": resolvedGuarantor,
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

  const guarantorPrefix = resolvedGuarantor
    ? `អ្នកធានាឈ្មោះ ${resolvedGuarantor} យល់ព្រមទទួលខុសត្រូវរួមគ្នាក្នុងការធានាទូទាត់បំណុលខាងលើ។ `
    : "";

  if (mode === "no_total_no_interest") {
    return [
      {
        id: "rule-1",
        title: "ប្រការ ១ (ការទទួលស្គាល់បំណុលដំបូង)",
        body: `ខ្ញុំបាទ / នាងខ្ញុំ ឈ្មោះ ${account?.name || "........................"} សូមទទួលស្គាល់ដោយស្ម័គ្រចិត្ត និងគ្មានការបង្ខិតបង្ខំថា ពិតជាបានទិញជំពាក់សម្ភារៈសំណង់/កសិកម្មពី ${info.nameKm} (${info.address}) ចាប់តាំងពី ${origDate.khmerDate} តាមបញ្ជីវិក្កយបត្រជាក់ស្តែងពិតប្រាកដមែន។`,
      },
      {
        id: "rule-2",
        title: "ប្រការ ២ (កាលកំណត់ និងការទូទាត់សង)",
        body: `កូនបំណុលសន្យាទូទាត់សងបំណុលជូនម្ចាស់ដេប៉ូវិញយ៉ាងយូរត្រឹម ${resolvedDue}${creditTermLabel ? ` (រយៈពេល៖ ${creditTermLabel})` : ""}${account?.repaymentNote ? ` — លក្ខខណ្ឌ៖ ${account.repaymentNote}` : ""}។ នៅពេលមកសងប្រាក់ខ្លះ ឬសងផ្តាច់ ភាគីទាំងពីរនឹងគណនាប្រាក់ដើម និងការប្រាក់ជាក់ស្តែងរួមគ្នា ហើយចេញលិខិតបញ្ជាក់ការសងប្រាក់ថ្មីដើម្បីផ្តិតស្នាមមេដៃទុកជាភស្តុតាង។`,
      },
      {
        id: "rule-3",
        title: "ប្រការ ៣ (ការផ្ទៀងផ្ទាត់សៀវភៅបំណុល)",
        body: `រាល់តម្លៃទំនិញ ការគណនាការប្រាក់តាមកិច្ចព្រមព្រៀង និងប្រវត្តិការបង់សងជាដំណាក់កាល ត្រូវផ្អែកតាមកំណត់ត្រាសៀវភៅ/ប្រព័ន្ធផ្លូវការរបស់ ${info.nameKm} និងលិខិតទូទាត់សងប្រាក់ដែលភាគីទាំងពីរបានឯកភាពគ្នានៅថ្ងៃសងប្រាក់។`,
      },
      {
        id: "rule-4",
        title: "ប្រការ ៤ (ការទទួលខុសត្រូវ និងសុពលភាពច្បាប់)",
        body: `${guarantorPrefix}ករណីមិនគោរពតាមកិច្ចសន្យា ភាគីកូនបំណុលសូមទទួលខុសត្រូវទាំងស្រុងចំពោះមុខច្បាប់នៃព្រះរាជាណាចក្រកម្ពុជា។ លិខិតនេះធ្វើឡើងជា ០២ ច្បាប់មានតម្លៃស្មើគ្នា និងផ្តិតស្នាមមេដៃស្តាំខាងក្រោមទុកជាភស្តុតាង។`,
      },
    ];
  }

  if (mode === "principal_only") {
    const rateOnlyBody = intRule
      ? `ភាគីទាំងពីរបានព្រមព្រៀងគិតការប្រាក់តាមអត្រា ${intRule}${
          graceDays > 0
            ? ` ដោយអនុគ្រោះ ${graceDays} ថ្ងៃដំបូងគ្មានការប្រាក់ គិតចាប់ពីថ្ងៃទិញជំពាក់ដំបូង`
            : ""
        } ហើយការប្រាក់ជាក់ស្តែងនឹងត្រូវគណនា និងបង្ហាញលើលិខិតសងប្រាក់នៅពេលកូនបំណុលមកទូទាត់សង។`
      : "បំណុលប្រាក់ដើមខាងលើត្រូវបានអនុគ្រោះគ្មានការប្រាក់ (០%) ក្នុងរយៈពេលសន្យាទូទាត់។ ប្រសិនបើហួសកាលកំណត់ កូនបំណុលយល់ព្រមទូទាត់តាមការព្រមព្រៀងជាក់ស្តែងជាមួយម្ចាស់ដេប៉ូ។";
    return [
      {
        id: "rule-1",
        title: "ប្រការ ១ (ការទទួលស្គាល់បំណុលប្រាក់ដើម)",
        body: `ខ្ញុំបាទ / នាងខ្ញុំ ឈ្មោះ ${account?.name || "........................"} សូមទទួលស្គាល់ដោយស្ម័គ្រចិត្ត និងគ្មានការបង្ខិតបង្ខំថា ពិតជាបានទិញជំពាក់សម្ភារៈសំណង់/កសិកម្មពី ${info.nameKm} (${info.address}) នូវទឹកប្រាក់ដើមចំនួន ${fmt(principalUsd)} (${fmtKHR(principalUsd, rate)}) ចាប់តាំងពី ${origDate.khmerDate} ពិតប្រាកដមែន។`,
      },
      {
        id: "rule-2",
        title: "ប្រការ ២ (កាលកំណត់ និងវិធីទូទាត់សង)",
        body: `កូនបំណុលសន្យាទូទាត់សងប្រាក់ជំពាក់ខាងលើជូនម្ចាស់ដេប៉ូវិញយ៉ាងយូរត្រឹម ${resolvedDue}${creditTermLabel ? ` (រយៈពេល៖ ${creditTermLabel})` : ""}${account?.repaymentNote ? ` — លក្ខខណ្ឌ៖ ${account.repaymentNote}` : ""}។ នៅពេលសងប្រាក់ខ្លះ ឬសងផ្តាច់ ម្ចាស់ដេប៉ូនឹងចេញលិខិតសងប្រាក់ថ្មីបង្ហាញប្រាក់ដើម ការប្រាក់ និងសមតុល្យនៅសល់ ដើម្បីផ្តិតស្នាមមេដៃទុកជាភស្តុតាង។`,
      },
      {
        id: "rule-3",
        title: "ប្រការ ៣ (លក្ខខណ្ឌការប្រាក់)",
        body: rateOnlyBody,
      },
      {
        id: "rule-4",
        title: "ប្រការ ៤ (ការទទួលខុសត្រូវ និងសុពលភាពច្បាប់)",
        body: `${guarantorPrefix}ករណីមិនគោរពតាមកិច្ចសន្យា ភាគីកូនបំណុលសូមទទួលខុសត្រូវទាំងស្រុងចំពោះមុខច្បាប់នៃព្រះរាជាណាចក្រកម្ពុជា។ លិខិតនេះធ្វើឡើងជា ០២ ច្បាប់មានតម្លៃស្មើគ្នា និងផ្តិតស្នាមមេដៃស្តាំខាងក្រោមទុកជាភស្តុតាង។`,
      },
    ];
  }

  const interestBody = intRule
    ? `ភាគីទាំងពីរបានព្រមព្រៀងគិតការប្រាក់តាមអត្រា ${intRule}${
        graceDays > 0
          ? ` ដោយអនុគ្រោះ ${graceDays} ថ្ងៃដំបូងគ្មានការប្រាក់ គិតចាប់ពីថ្ងៃទិញជំពាក់ដំបូង`
          : ""
      }។ គិតត្រឹមថ្ងៃធ្វើលិខិតនេះ ការប្រាក់កើតឡើងមានចំនួន ${fmt(accruedInterestUsd)}។`
    : "បំណុលនេះត្រូវបានអនុគ្រោះគ្មានការប្រាក់ (០%) ក្នុងរយៈពេលសន្យាទូទាត់។ ប្រសិនបើហួសកាលកំណត់ដោយគ្មានការជូនដំណឹង កូនបំណុលយល់ព្រមទូទាត់តាមការព្រមព្រៀងជាក់ស្តែងជាមួយម្ចាស់ដេប៉ូ។";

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
 * Builds standard Cambodian Legal Clauses (ប្រការ ១–៤) for Document 2:
 *  - Partial Settlement & Updated Remaining Balance Agreement (សងប្រាក់ខ្លះ — នៅជំពាក់បន្ត)
 *  - Full Payoff & Debt Clearance Certificate (សងផ្តាច់ ១០០% — បិទបំណុល)
 */
export function buildDefaultDebtSettlementRules(
  account,
  depotSettings = null,
  opts = {},
) {
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const snap = computeDebtSettlementSnapshot(account, opts);
  const intRule = formatKhmerInterestRule(account || {});
  const resolvedDue =
    String(opts.dueDateText || "").trim() ||
    (account?.nextDueDate
      ? formatKhmerDateTime(`${account.nextDueDate}T05:00:00Z`, false)
      : "ថ្ងៃទី ........ ខែ ................ ឆ្នាំ ២០........");
  const resolvedGuarantor = String(opts.guarantorName ?? account?.guarantorName ?? "").trim();
  const guarantorPrefix = resolvedGuarantor
    ? `អ្នកធានាឈ្មោះ ${resolvedGuarantor} យល់ព្រមទទួលស្គាល់ និងបន្តធានាទូទាត់សមតុល្យនៅសល់ខាងលើ។ `
    : "";

  if (snap.isFullPayoff) {
    return [
      {
        id: "settle-1",
        title: "ប្រការ ១ (ការបញ្ជាក់ការទូទាត់សងផ្តាច់)",
        body: `ម្ចាស់ដេប៉ូ ${info.nameKm} សូមបញ្ជាក់ថា កូនបំណុលឈ្មោះ ${account?.name || "........................"} បានទូទាត់សងប្រាក់ដើមជំពាក់តាំងពី ${snap.originalDateKh} ចំនួន ${fmt(snap.originalPrincipalUsd)}${
          snap.totalInterestAgreedUsd > 0.009
            ? ` និងការប្រាក់ព្រមព្រៀងចំនួន ${fmt(snap.totalInterestAgreedUsd)}`
            : ""
        } សរុបរួម ${fmt(snap.totalPaidAllUsd)} (${fmtKHR(snap.totalPaidAllUsd, rate)}) គ្រប់ចំនួន ១០០% នៅថ្ងៃទី ${snap.settlementDateKh}។`,
      },
      {
        id: "settle-2",
        title: "ប្រការ ២ (ការបិទបំណុល និងនិរាករណ៍លិខិតដើម)",
        body: `គិតចាប់ពីកាលបរិច្ឆេទនៃលិខិតនេះតទៅ បំណុលយោងលេខ ${snap.agreementRef} ត្រូវបានបិទបញ្ចប់ទាំងស្រុង (សមតុល្យ $0.00) ហើយលិខិតទទួលស្គាល់បំណុលចាស់ត្រូវចាត់ទុកជានិរាករណ៍ (ផុតសុពលភាព)។`,
      },
      {
        id: "settle-3",
        title: "ប្រការ ៣ (ការរំដោះកាតព្វកិច្ចភាគីទាំងសងខាង)",
        body: `ម្ចាស់ដេប៉ូ និងកូនបំណុល${resolvedGuarantor ? ` ព្រមទាំងអ្នកធានាឈ្មោះ ${resolvedGuarantor}` : ""} ឯកភាពគ្នាថា មិនមានបំណុល ឬការទាមទារផ្លូវច្បាប់ណាមួយពាក់ព័ន្ធនឹងវិក្កយបត្រខាងលើទៀតឡើយ។`,
      },
      {
        id: "settle-4",
        title: "ប្រការ ៤ (សុពលភាពច្បាប់ និងការរក្សាទុក)",
        body: `លិខិតបញ្ជាក់ការសងផ្តាច់បំណុលនេះធ្វើឡើងជា ០២ ច្បាប់មានតម្លៃស្មើគ្នា (ច្បាប់ដើមរក្សាទុកនៅម្ចាស់ដេប៉ូ និងច្បាប់ចម្លងប្រគល់ជូនកូនបំណុល) ដោយមានផ្តិតស្នាមមេដៃស្តាំខាងក្រោមទុកជាភស្តុតាងផ្លូវច្បាប់។`,
      },
    ];
  }

  const waiverPhrase =
    snap.interestWaiverUsd > 0.009
      ? ` (អនុគ្រោះបញ្ចុះការប្រាក់ ${fmt(snap.interestWaiverUsd)})`
      : "";
  const thisPayPhrase =
    snap.thisPaymentUsd > 0.009
      ? ` ក្នុងនោះប្រាក់ទើបបង់លើកនេះចំនួន ${fmt(snap.thisPaymentUsd)}`
      : "";

  return [
    {
      id: "settle-1",
      title: "ប្រការ ១ (ការបញ្ជាក់បំណុលដើម ការប្រាក់ និងការបង់សង)",
      body: `កូនបំណុលឈ្មោះ ${account?.name || "........................"} និង ${info.nameKm} បានផ្ទៀងផ្ទាត់បំណុលជំពាក់ដើមតាំងពី ${snap.originalDateKh} (រយៈពេល ${snap.durationKm})៖ ប្រាក់ដើម ${fmt(snap.originalPrincipalUsd)}${
        snap.totalInterestAgreedUsd > 0.009
          ? ` + ការប្រាក់ព្រមព្រៀង ${fmt(snap.totalInterestAgreedUsd)}${waiverPhrase}`
          : ""
      } សរុប ${fmt(snap.grandTotalWithInterestUsd)} ហើយបានទូទាត់សងសរុបចំនួន ${fmt(snap.totalPaidAllUsd)}${thisPayPhrase} គិតត្រឹម ${snap.settlementDateKh}។`,
    },
    {
      id: "settle-2",
      title: "ប្រការ ២ (ការទទួលស្គាល់សមតុល្យនៅជំពាក់បន្ត)",
      body: `កូនបំណុលសូមទទួលស្គាល់ដោយស្ម័គ្រចិត្តនូវសមតុល្យបំណុលនៅជំពាក់បន្តចំនួន ${fmt(snap.remainingTotalDueUsd)} (${fmtKHR(snap.remainingTotalDueUsd, rate)}) ដោយលិខិតនេះជំនួស និងធ្វើបច្ចុប្បន្នភាពលើតួលេខនៃលិខិតបំណុលដើមលេខ ${snap.agreementRef}។`,
    },
    {
      id: "settle-3",
      title: "ប្រការ ៣ (កាលកំណត់ និងលក្ខខណ្ឌសងប្រាក់នៅសល់)",
      body: `កូនបំណុលសន្យាទូទាត់សងសមតុល្យនៅសល់ខាងលើគ្រប់ចំនួនវិញយ៉ាងយូរត្រឹម ${resolvedDue}។ ${
        intRule
          ? `សមតុល្យនៅសល់ត្រូវបន្តអនុវត្តលក្ខខណ្ឌការប្រាក់តាមអត្រា ${intRule} រហូតដល់ថ្ងៃសងផ្តាច់។`
          : "សមតុល្យនៅសល់ត្រូវបានអនុគ្រោះគ្មានការប្រាក់ (០%) ក្នុងរយៈពេលសន្យាទូទាត់។"
      }`,
    },
    {
      id: "settle-4",
      title: "ប្រការ ៤ (ការទទួលខុសត្រូវ និងសុពលភាពច្បាប់)",
      body: `${guarantorPrefix}ករណីមិនគោរពតាមកិច្ចសន្យានេះ ភាគីកូនបំណុលសូមទទួលខុសត្រូវទាំងស្រុងចំពោះមុខច្បាប់នៃព្រះរាជាណាចក្រកម្ពុជា។ លិខិតនេះធ្វើឡើងជា ០២ ច្បាប់មានតម្លៃស្មើគ្នា និងផ្តិតស្នាមមេដៃស្តាំខាងក្រោមទុកជាភស្តុតាង។`,
    },
  ];
}

function buildOfficialAgreementCss(fontScale, { compactMode = false } = {}) {
  const px = (base) => `${Math.round(base * fontScale * 10) / 10}px`;
  const pagePad = fontScale >= 1.2 ? "5mm 7.5mm" : "7mm 10mm";
  const borderPad = fontScale >= 1.2 ? "4.5mm 6mm 5mm" : "5.5mm 7.5mm 6mm";
  const thumbSpaceH = fontScale >= 1.2 ? (compactMode ? "76px" : "82px") : compactMode ? "86px" : "94px";

  return `
    .legal-page {
      width: 210mm;
      max-width: 100%;
      margin: 0 auto;
      padding: ${pagePad};
      background: #ffffff;
      color: #0f172a;
      font-family: "Battambang", "Noto Serif Khmer", "Kantumruy Pro", serif;
      font-size: ${px(11.6)};
      line-height: 1.54;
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
      margin-bottom: 5px;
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
      font-size: ${px(14.2)};
      color: #0f172a;
    }
    .status-pill {
      display: inline-block;
      margin-top: 3px;
      padding: 1.5px 10px;
      border-radius: 999px;
      font-family: "Kantumruy Pro", "Battambang", sans-serif;
      font-size: ${px(10.2)};
      font-weight: 700;
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #334155;
    }
    .status-pill.full {
      border-color: #059669;
      background: #ecfdf5;
      color: #065f46;
    }
    .status-pill.partial {
      border-color: #d97706;
      background: #fffbeb;
      color: #92400e;
    }
    .ref-strip {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px 10px;
      font-size: ${px(10.4)};
      color: #475569;
      margin-bottom: 6px;
      font-family: "Kantumruy Pro", "Battambang", sans-serif;
    }
    .party-box {
      border: 1px solid #cbd5e1;
      border-radius: 5px;
      background: #f8fafc;
      padding: 6px 10px;
      margin-bottom: 7px;
      font-size: ${px(11.4)};
      line-height: 1.54;
    }
    .party-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 2px 14px;
    }
    .amount-card {
      margin: 6px 0 7px;
      padding: 7px 12px;
      border: 1.5px solid #0f172a;
      border-radius: 6px;
      background: #f8fafc;
      text-align: center;
    }
    .amount-card.settled {
      border-color: #059669;
      background: #ecfdf5;
    }
    .amount-main {
      font-family: "Kantumruy Pro", system-ui, sans-serif;
      font-size: ${px(17)};
      font-weight: 800;
      color: #991b1b;
      letter-spacing: 0.01em;
    }
    .amount-card.settled .amount-main {
      color: #065f46;
    }
    .amount-breakdown {
      margin-top: 3px;
      font-size: ${px(10.6)};
      color: #334155;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 2px 12px;
    }
    .settle-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
      margin-top: 6px;
      padding-top: 6px;
      border-top: 1px solid #cbd5e1;
      text-align: center;
      font-family: "Kantumruy Pro", "Battambang", sans-serif;
    }
    .settle-cell-lbl {
      font-size: ${px(9.6)};
      color: #475569;
      font-weight: 600;
    }
    .settle-cell-val {
      font-size: ${px(12.2)};
      font-weight: 800;
      color: #0f172a;
      font-variant-numeric: tabular-nums;
    }
    .legal-table {
      width: 100%;
      border-collapse: collapse;
      margin: 4px 0 7px;
      font-size: ${px(10.6)};
      line-height: 1.38;
      font-family: "Kantumruy Pro", "Battambang", sans-serif;
    }
    .legal-table th, .legal-table td {
      border: 1px solid #64748b;
      padding: 3.5px 5.5px;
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
      margin: 5px 0 7px;
      font-size: ${px(11.3)};
      line-height: 1.56;
    }
    .clause-item {
      margin: 3.5px 0;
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
      font-size: ${px(11.3)};
      font-style: italic;
      color: #1e293b;
      margin-bottom: 10px;
    }
    /* Official open thumbprint & signature area — NO cramped dashed square box,
       generous blank space above a clean solid horizontal separator line */
    .thumb-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 16px;
      text-align: center;
      font-size: ${px(11)};
    }
    .thumb-title {
      font-weight: 700;
      color: #0f172a;
      line-height: 1.35;
    }
    .thumb-space {
      height: ${thumbSpaceH};
    }
    .thumb-line {
      width: 84%;
      margin: 0 auto 6px;
      border-bottom: 1.3px solid #1e293b;
    }
    .thumb-name {
      font-weight: 700;
      color: #0f172a;
      line-height: 1.35;
    }
    .thumb-sub {
      font-size: ${px(10)};
      color: #475569;
      margin-top: 1px;
    }
    .copy-note {
      margin-top: 10px;
      padding-top: 5px;
      border-top: 1px solid #e2e8f0;
      text-align: center;
      font-size: ${px(9.8)};
      color: #475569;
      font-family: "Kantumruy Pro", "Battambang", sans-serif;
    }
    @media screen and (max-width: 820px) {
      .legal-page { width: 100%; padding: 10px; }
      .legal-border { padding: 12px; }
      .party-grid { grid-template-columns: 1fr; }
      .settle-grid { grid-template-columns: repeat(2, 1fr); }
    }
  `;
}

function renderOfficialThumbprintBlockHtml({ account, info, witnessName = "", witnessPhone = "", placeDateText = "" }) {
  const safeWitness = String(witnessName || account?.guarantorName || "").trim();
  const safeWitnessPhone = String(witnessPhone || account?.guarantorPhone || "").trim();
  return `
    <div class="sign-block">
      <div class="date-line">
        ${escapePrintHtml(placeDateText)}
      </div>

      <div class="thumb-grid">
        <div>
          <div class="thumb-title">ស្នាមមេដៃស្តាំ កូនបំណុល</div>
          <div class="thumb-space"></div>
          <div class="thumb-line"></div>
          <div class="thumb-name">ឈ្មោះ៖ ${escapePrintHtml(account?.name || "........................")}</div>
          ${account?.phone ? `<div class="thumb-sub">ទូរស័ព្ទ៖ ${escapePrintHtml(account.phone)}</div>` : ""}
        </div>
        <div>
          <div class="thumb-title">ស្នាមមេដៃស្តាំ អ្នកធានា / សាក្សី</div>
          <div class="thumb-space"></div>
          <div class="thumb-line"></div>
          <div class="thumb-name">${safeWitness ? `ឈ្មោះ៖ ${escapePrintHtml(safeWitness)}` : "ឈ្មោះ៖ ........................"}</div>
          ${safeWitnessPhone ? `<div class="thumb-sub">ទូរស័ព្ទ៖ ${escapePrintHtml(safeWitnessPhone)}</div>` : ""}
        </div>
        <div>
          <div class="thumb-title">ហត្ថលេខា / ស្នាមមេដៃ ម្ចាស់ដេប៉ូ</div>
          <div class="thumb-space"></div>
          <div class="thumb-line"></div>
          <div class="thumb-name">${escapePrintHtml(info.nameKm)}</div>
          <div class="thumb-sub">ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
      </div>

      <div class="copy-note">
        <strong>សម្គាល់៖</strong> ច្បាប់ដើមសម្រាប់ម្ចាស់ដេប៉ូ (ម្ចាស់បំណុល) • ច្បាប់ចម្លងសម្រាប់កូនបំណុលរក្សាទុកជាភស្តុតាង
      </div>
    </div>
  `;
}

function drawOfficialThumbprintBlockCanvas(ctx, { W, PAD, yStart, account, info, witnessName = "", witnessPhone = "", placeDateText = "" }) {
  let y = yStart;
  ctx.textAlign = "right";
  ctx.fillStyle = "#334155";
  ctx.font = '600 14px "Battambang", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(placeDateText, W - PAD, y);
  ctx.textAlign = "left";

  y += 28;
  const colW = (W - PAD * 2) / 3;
  const safeWitness = String(witnessName || account?.guarantorName || "").trim();
  const safeWitnessPhone = String(witnessPhone || account?.guarantorPhone || "").trim();
  const cols = [
    {
      title: "ស្នាមមេដៃស្តាំ កូនបំណុល",
      name: `ឈ្មោះ៖ ${account?.name || "........................"}`,
      phone: account?.phone ? `ទូរស័ព្ទ៖ ${account.phone}` : "",
    },
    {
      title: "ស្នាមមេដៃស្តាំ អ្នកធានា / សាក្សី",
      name: safeWitness ? `ឈ្មោះ៖ ${safeWitness}` : "ឈ្មោះ៖ ........................",
      phone: safeWitnessPhone ? `ទូរស័ព្ទ៖ ${safeWitnessPhone}` : "",
    },
    {
      title: "ហត្ថលេខា / ស្នាមមេដៃ ម្ចាស់ដេប៉ូ",
      name: info.nameKm,
      phone: `ទូរស័ព្ទ៖ ${info.phone}`,
    },
  ];

  // Generous open thumbprint space (114px tall) + clean solid separator line (NO cramped dashed box!)
  const lineY = y + 114;
  cols.forEach((col, i) => {
    const cx = PAD + colW * i + colW / 2;
    const halfLineW = Math.floor(colW * 0.4);
    ctx.textAlign = "center";
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 14.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(col.title, cx, y, colW - 8);

    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - halfLineW, lineY);
    ctx.lineTo(cx + halfLineW, lineY);
    ctx.stroke();

    ctx.fillStyle = "#0f172a";
    ctx.font = '700 14px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(col.name, cx, lineY + 22, colW - 12);

    if (col.phone) {
      ctx.fillStyle = "#475569";
      ctx.font = '500 12px "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(col.phone, cx, lineY + 40, colW - 12);
    }
  });

  // Official 2-copy note at bottom
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD, lineY + 56);
  ctx.lineTo(W - PAD, lineY + 56);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#475569";
  ctx.font = '600 12.5px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    "សម្គាល់៖ ច្បាប់ដើមសម្រាប់ម្ចាស់ដេប៉ូ (ម្ចាស់បំណុល) • ច្បាប់ចម្លងសម្រាប់កូនបំណុលរក្សាទុកជាភស្តុតាង",
    W / 2,
    lineY + 76,
    W - PAD * 2,
  );
  ctx.textAlign = "left";
}

/**
 * Prints an Official 1-Page A4 Cambodian Debt Acknowledgment & Repayment Agreement (Document 1)
 * OR Debt Settlement / Partial-Pay & Full-Payoff Thumbprint Certificate (Document 2).
 *  - Authentic Khmer ceremonial typography: Moul (Royal Motto & Title) + Battambang Serif (Legal Body)
 *  - Open solid-line thumbprint block (no cramped dashed square boxes) with room for big thumbprints
 *  - Supports 3 amount modes on Document 1: "no_total_no_interest", "principal_only", "full_with_interest"
 *  - Supports Document 2 ("settlement") showing original date, principal, interest, waiver, paid & remaining balance!
 */
export function printDepotDebtAgreement(account, depotSettings = null, customOptions = null) {
  if (!account) return;
  const opts = customOptions && typeof customOptions === "object" ? customOptions : {};
  if (opts.docMode === "settlement") {
    printDepotDebtSettlementDoc(account, depotSettings, opts);
    return;
  }

  const mode = normalizeAgreementAmountMode(opts.amountDisplayMode);
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const principalUsd = round2(Number(account.balanceDueUsd || account.totalDebitUsd || 0));
  const accruedInterestUsd = round2(Number(account.accruedInterestUsd || 0));
  const hasInterest = accruedInterestUsd > 0.009;
  const bal = round2(Number(account.totalPayableWithInterestUsd ?? principalUsd + accruedInterestUsd));
  const intRule = formatKhmerInterestRule(account);
  const graceDays = Math.max(0, Math.floor(Number(account.gracePeriodDays || 0)));
  const nationalId = String(opts.nationalId ?? account.nationalId ?? "").trim();
  const witnessName = String(opts.guarantorName ?? account.guarantorName ?? "").trim();
  const witnessPhone = String(opts.guarantorPhone ?? account.guarantorPhone ?? "").trim();
  const creditTermLabel = String(account.creditTermLabel || "").trim();
  const todayKh = formatKhmerDateTime(new Date().toISOString(), false);
  const origMeta = resolveAccountOriginalPurchaseDate(account);
  const startDateKh = origMeta.khmerDate || todayKh;
  const dueDateKh =
    String(opts.dueDateText || "").trim() ||
    (account.nextDueDate
      ? formatKhmerDateTime(`${account.nextDueDate}T05:00:00Z`, false)
      : "ថ្ងៃទី ........ ខែ ................ ឆ្នាំ ២០........");
  const docTitleText =
    String(opts.docTitle || "").trim() || "លិខិតទទួលស្គាល់បំណុល និងកិច្ចសន្យាសងប្រាក់";
  const placeDateText =
    String(opts.placeDateLine || "").trim() || `ធ្វើនៅខេត្តព្រៃវែង ${todayKh}`;
  const agreementRef = `AGR-${String(account.unpaidOrders?.[0]?.id || account.allOrders?.[0]?.id || Date.now().toString().slice(-6))}`;

  const sourceOrders =
    (account.unpaidOrders || []).length > 0 ? account.unpaidOrders : account.allOrders || [];

  let totalOrigRow = 0;
  let totalPaidRow = 0;
  const hideTotals = mode === "no_total_no_interest";
  const tableRowsHtml = sourceOrders
    .slice(0, 10)
    .map((o, i) => {
      const orig = round2(Number(o.total_usd || 0));
      const paid = round2(Number(o.paid_usd || 0));
      const rem = round2(Math.max(0, orig - paid));
      totalOrigRow = round2(totalOrigRow + orig);
      totalPaidRow = round2(totalPaidRow + paid);
      const itemDesc =
        (o.items || []).map((it) => khName(it.name)).filter(Boolean).join(", ").slice(0, 96) ||
        "សម្ភារៈសំណង់ / កសិកម្ម";
      if (hideTotals) {
        return `
        <tr>
          <td class="center">${i + 1}</td>
          <td style="white-space:nowrap">${escapePrintHtml(formatKhmerDateTime(o.created_at, false) || String(o.created_at || "").slice(0, 10))}</td>
          <td style="font-family:ui-monospace,monospace;font-size:9.5px;white-space:nowrap">${escapePrintHtml(o.id)}</td>
          <td>${escapePrintHtml(itemDesc)}</td>
        </tr>`;
      }
      return `
      <tr>
        <td class="center">${i + 1}</td>
        <td style="white-space:nowrap">${escapePrintHtml(formatKhmerDateTime(o.created_at, false) || String(o.created_at || "").slice(0, 10))}</td>
        <td style="font-family:ui-monospace,monospace;font-size:9.5px;white-space:nowrap">${escapePrintHtml(o.id)}</td>
        <td>${escapePrintHtml(itemDesc)}</td>
        <td class="num">${fmt(orig)}</td>
        <td class="num" style="color:#047857">${paid > 0.009 ? fmt(paid) : "—"}</td>
        <td class="num"><strong>${fmt(rem)}</strong></td>
      </tr>`;
    })
    .join("");

  const activeRules =
    Array.isArray(opts.rules) && opts.rules.length > 0
      ? opts.rules.filter((r) => r && (String(r.title || "").trim() || String(r.body || "").trim()))
      : buildDefaultDebtAgreementRules(account, depotSettings, {
          dueDateText: dueDateKh,
          amountDisplayMode: mode,
          guarantorName: witnessName,
        });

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
  const agreementCss = buildOfficialAgreementCss(fontScale, {
    compactMode: sourceOrders.length > 4 || activeRules.length > 4,
  });

  // Amount card changes cleanly based on amountDisplayMode
  let amountCardHtml = "";
  if (mode === "no_total_no_interest") {
    amountCardHtml = `
      <div class="party-box" style="border-color:#0f172a;background:#f8fafc;text-align:center;">
        <div style="font-weight:700;color:#0f172a;">
          លិខិតទទួលស្គាល់បំណុលដំបូង — កំណត់ត្រាតម្លៃ និងការប្រាក់នឹងគណនាលើលិខិតសងប្រាក់នៅថ្ងៃទូទាត់
        </div>
        <div class="amount-breakdown" style="margin-top:3px;">
          <span>កាលបរិច្ឆេទជំពាក់ដំបូង៖ <strong>${escapePrintHtml(startDateKh)}</strong></span>
          <span>• កំណត់ត្រូវសង៖ <strong>${escapePrintHtml(dueDateKh)}</strong>${creditTermLabel ? ` (${escapePrintHtml(creditTermLabel)})` : ""}</span>
        </div>
      </div>
    `;
  } else if (mode === "principal_only") {
    amountCardHtml = `
      <div class="amount-card">
        <div style="font-size:${px(11)};font-weight:700;color:#475569;margin-bottom:1px">
          ទឹកប្រាក់ដើមជំពាក់ជូន ${escapePrintHtml(info.nameKm)} (មិនទាន់គិតការប្រាក់)
        </div>
        <div class="amount-main">${fmt(principalUsd)}  (ស្មើនឹង ${fmtKHR(principalUsd, rate)})</div>
        <div class="amount-breakdown">
          <span>អត្រាការប្រាក់ព្រមព្រៀង៖ <strong>${intRule ? `${escapePrintHtml(intRule)} (គិតនៅថ្ងៃសង)` : "0% (គ្មានការប្រាក់)"}</strong></span>
          ${graceDays > 0 ? `<span>• អនុគ្រោះ៖ <strong>${graceDays} ថ្ងៃដំបូង</strong></span>` : ""}
          <span>• កំណត់ត្រូវសង៖ <strong>${escapePrintHtml(dueDateKh)}</strong>${creditTermLabel ? ` (${escapePrintHtml(creditTermLabel)})` : ""}</span>
        </div>
      </div>
    `;
  } else {
    amountCardHtml = `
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
    `;
  }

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
            witnessName
              ? `<div style="margin-top:3px;border-top:1px dashed #cbd5e1;padding-top:3px">
                   <strong>អ្នកធានារួមគ្នា / សាក្សី៖</strong> ${escapePrintHtml(witnessName)}
                   ${witnessPhone ? ` • <strong>ទូរស័ព្ទ៖</strong> ${escapePrintHtml(witnessPhone)}` : ""}
                 </div>`
              : ""
          }
        </div>

        ${amountCardHtml}

        ${
          tableRowsHtml
            ? `<div style="font-size:${px(11.3)};font-weight:700;margin-bottom:2px">${
                hideTotals
                  ? "តារាងបញ្ជីវិក្កយបត្រ / មុខសម្ភារៈទិញជំពាក់៖"
                  : "តារាងបញ្ជីវិក្កយបត្រ / បំណុលលម្អិតដែលនៅជំពាក់៖"
              }</div>
               <table class="legal-table">
                 <thead>
                   <tr>
                     <th class="center" style="width:24px">ល.រ</th>
                     <th>កាលបរិច្ឆេទ</th>
                     <th>លេខកូដ</th>
                     <th>បរិយាយសម្ភារៈ</th>
                     ${
                       hideTotals
                         ? ""
                         : `<th class="num">ដើម ($)</th><th class="num">បានសង</th><th class="num">នៅខ្វះ ($)</th>`
                     }
                   </tr>
                 </thead>
                 <tbody>${tableRowsHtml}</tbody>
                 ${
                   hideTotals
                     ? ""
                     : `<tfoot>
                          <tr>
                            <td colspan="4" class="num">សរុបបំណុលប្រាក់ដើម</td>
                            <td class="num">${fmt(totalOrigRow)}</td>
                            <td class="num" style="color:#047857">${fmt(totalPaidRow)}</td>
                            <td class="num" style="color:#991b1b">${fmt(principalUsd)}</td>
                          </tr>
                        </tfoot>`
                 }
               </table>`
            : ""
        }

        <div class="clauses">
          ${clausesHtml}
        </div>

        ${renderOfficialThumbprintBlockHtml({
          account,
          info,
          witnessName,
          witnessPhone,
          placeDateText,
        })}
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
 * Document 2 — Official 1-Page A4 Cambodian Debt Settlement & Remaining Balance / Full Payoff Certificate
 * (លិខិតទូទាត់សងបំណុល និងបញ្ជាក់សមតុល្យនៅសល់ / លិខិតបញ្ជាក់ការសងផ្តាច់បំណុល ១០០%)
 * Shows Original Purchase Date, Original Principal, Interest + Optional Waiver, Payment History,
 * Updated Remaining Balance (or 100% Paid Off), editable legal articles, and generous open thumbprint block.
 */
export function printDepotDebtSettlementDoc(account, depotSettings = null, customOptions = null) {
  if (!account) return;
  const opts = customOptions && typeof customOptions === "object" ? customOptions : {};
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const snap = computeDebtSettlementSnapshot(account, opts);
  const intRule = formatKhmerInterestRule(account);
  const nationalId = String(opts.nationalId ?? account.nationalId ?? "").trim();
  const witnessName = String(opts.guarantorName ?? account.guarantorName ?? "").trim();
  const witnessPhone = String(opts.guarantorPhone ?? account.guarantorPhone ?? "").trim();
  const dueDateKh =
    String(opts.dueDateText || "").trim() ||
    (account.nextDueDate
      ? formatKhmerDateTime(`${account.nextDueDate}T05:00:00Z`, false)
      : "ថ្ងៃទី ........ ខែ ................ ឆ្នាំ ២០........");
  const defaultTitle = snap.isFullPayoff
    ? "លិខិតបញ្ជាក់ការទូទាត់សងផ្តាច់បំណុល"
    : "លិខិតទូទាត់សងបំណុល និងបញ្ជាក់សមតុល្យនៅសល់";
  const docTitleText = String(opts.docTitle || "").trim() || defaultTitle;
  const placeDateText =
    String(opts.placeDateLine || "").trim() || `ធ្វើនៅខេត្តព្រៃវែង ${snap.settlementDateKh}`;

  const activeRules =
    Array.isArray(opts.rules) && opts.rules.length > 0
      ? opts.rules.filter((r) => r && (String(r.title || "").trim() || String(r.body || "").trim()))
      : buildDefaultDebtSettlementRules(account, depotSettings, {
          ...opts,
          dueDateText: dueDateKh,
          guarantorName: witnessName,
        });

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

  // Build compact history rows (original credit invoices + recorded repayments, capped to fit 1 page A4)
  const historyRows = [];
  for (const o of (account.allOrders || []).slice(0, 5)) {
    const desc =
      (o.items || []).map((it) => khName(it.name)).filter(Boolean).join(", ").slice(0, 68) ||
      "ទិញជំពាក់សម្ភារៈ";
    historyRows.push({
      date: formatKhmerDateTime(o.created_at, false) || String(o.created_at || "").slice(0, 10),
      ref: o.id,
      typeKm: "ទិញជំពាក់ (+)",
      desc,
      debit: round2(Number(o.total_usd || 0)),
      credit: 0,
    });
  }
  for (const p of (account.accountPayments || []).filter((x) => Number(x?.amount_usd || 0) > 0).slice(-5)) {
    historyRows.push({
      date: formatKhmerDateTime(p.created_at, false) || String(p.created_at || "").slice(0, 10),
      ref: p.order_id || "PAY",
      typeKm: p.payment_method === "bank" ? "សងតាម ABA (−)" : "សងសាច់ប្រាក់ (−)",
      desc: String(p.reference_note || "បង់សងបំណុល").slice(0, 68),
      debit: 0,
      credit: round2(Number(p.amount_usd || 0)),
    });
  }
  if (snap.isDraftUnrecordedPayment) {
    historyRows.push({
      date: snap.settlementDateKh,
      ref: "PAY-NOW",
      typeKm: "ទូទាត់លើកនេះ (−)",
      desc:
        snap.draftInterestAppliedUsd > 0.009 && snap.draftPrincipalAppliedUsd > 0.009
          ? `ការប្រាក់ ${fmt(snap.draftInterestAppliedUsd)} + ប្រាក់ដើម ${fmt(snap.draftPrincipalAppliedUsd)}`
          : snap.draftInterestAppliedUsd > 0.009
            ? "បង់សងការប្រាក់"
            : "បង់សងប្រាក់ដើម",
      debit: 0,
      credit: snap.thisPaymentUsd,
    });
  }

  const historyRowsHtml = historyRows
    .map(
      (r, idx) => `
      <tr>
        <td class="center">${idx + 1}</td>
        <td style="white-space:nowrap">${escapePrintHtml(r.date)}</td>
        <td style="font-family:ui-monospace,monospace;font-size:9.3px;white-space:nowrap">${escapePrintHtml(r.ref)}</td>
        <td><strong>${escapePrintHtml(r.typeKm)}</strong> — ${escapePrintHtml(r.desc)}</td>
        <td class="num">${r.debit > 0 ? fmt(r.debit) : "—"}</td>
        <td class="num" style="color:#047857;font-weight:700">${r.credit > 0 ? fmt(r.credit) : "—"}</td>
      </tr>`,
    )
    .join("");

  const fontScale = resolvePrintFontScale(depotSettings, opts.fontScale);
  const px = (base) => `${Math.round(base * fontScale * 10) / 10}px`;
  const css = buildOfficialAgreementCss(fontScale, {
    compactMode: historyRows.length > 4 || activeRules.length > 4,
  });

  const html = `
    <div class="legal-page">
      <div class="legal-border">
        <div class="kingdom-head">
          <div class="moul kingdom-main">ព្រះរាជាណាចក្រកម្ពុជា</div>
          <div class="moul kingdom-motto">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
          <div class="title-band">
            <div class="moul">${escapePrintHtml(docTitleText)}</div>
            <div class="status-pill ${snap.isFullPayoff ? "full" : "partial"}">
              ${
                snap.isFullPayoff
                  ? "ស្ថានភាព៖ បានទូទាត់សងផ្តាច់ ១០០% — បិទបំណុលរួចរាល់"
                  : "ស្ថានភាព៖ សងប្រាក់ជាដំណាក់កាល — បញ្ជាក់សមតុល្យនៅជំពាក់បន្ត"
              }
            </div>
          </div>
        </div>

        <div class="ref-strip">
          <span><strong>ម្ចាស់បំណុល៖</strong> ${escapePrintHtml(info.nameKm)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</span>
          <span style="font-family:ui-monospace,monospace">លេខ៖ ${escapePrintHtml(snap.settlementRef)} (យោង ${escapePrintHtml(snap.agreementRef)})</span>
        </div>

        <div class="party-box">
          <div class="party-grid">
            <div><strong>កូនបំណុល៖</strong> ${escapePrintHtml(account.name)}</div>
            <div><strong>លេខអត្តសញ្ញាណប័ណ្ណ៖</strong> ${escapePrintHtml(nationalId || "........................................")}</div>
            <div><strong>លេខទូរស័ព្ទ៖</strong> ${escapePrintHtml(account.phone || "........................................")}</div>
            <div><strong>កាលបរិច្ឆេទជំពាក់ដំបូង៖</strong> ${escapePrintHtml(snap.originalDateKh)}</div>
            <div><strong>កាលបរិច្ឆេទទូទាត់សង៖</strong> ${escapePrintHtml(snap.settlementDateKh)}</div>
            <div><strong>រយៈពេលជំពាក់សរុប៖</strong> ${escapePrintHtml(snap.durationKm)}${intRule ? ` (${escapePrintHtml(intRule)})` : ""}</div>
          </div>
          <div style="margin-top:3px">
            <strong>អាសយដ្ឋានបច្ចុប្បន្ន៖</strong> ${escapePrintHtml(account.siteLocation || "ភូមិ........................ ឃុំ........................ ស្រុក........................ ខេត្តព្រៃវែង")}
          </div>
          ${
            witnessName
              ? `<div style="margin-top:3px;border-top:1px dashed #cbd5e1;padding-top:3px">
                   <strong>អ្នកធានា / សាក្សី៖</strong> ${escapePrintHtml(witnessName)}
                   ${witnessPhone ? ` • <strong>ទូរស័ព្ទ៖</strong> ${escapePrintHtml(witnessPhone)}` : ""}
                 </div>`
              : ""
          }
        </div>

        <div class="amount-card ${snap.isFullPayoff ? "settled" : ""}">
          <div style="font-size:${px(10.8)};font-weight:700;color:${snap.isFullPayoff ? "#065f46" : "#475569"};margin-bottom:1px">
            ${
              snap.isFullPayoff
                ? "សមតុល្យបំណុលបច្ចុប្បន្ន (បានទូទាត់សងផ្តាច់គ្រប់ចំនួន)"
                : `សមតុល្យនៅជំពាក់បន្តត្រូវសងជូន ${escapePrintHtml(info.nameKm)}`
            }
          </div>
          <div class="amount-main">
            ${
              snap.isFullPayoff
                ? "$0.00 — សងផ្តាច់ ១០០% រួចរាល់"
                : `${fmt(snap.remainingTotalDueUsd)}  (ស្មើនឹង ${fmtKHR(snap.remainingTotalDueUsd, rate)})`
            }
          </div>
          <div class="settle-grid">
            <div>
              <div class="settle-cell-lbl">ប្រាក់ដើមជំពាក់ដំបូង</div>
              <div class="settle-cell-val">${fmt(snap.originalPrincipalUsd)}</div>
            </div>
            <div>
              <div class="settle-cell-lbl">ការប្រាក់ព្រមព្រៀង${snap.interestWaiverUsd > 0.009 ? " (ក្រោយបញ្ចុះ)" : ""}</div>
              <div class="settle-cell-val" style="color:#b45309">+${fmt(snap.totalInterestAgreedUsd)}</div>
            </div>
            <div>
              <div class="settle-cell-lbl">សរុបរួម (ដើម+ការប្រាក់)</div>
              <div class="settle-cell-val">${fmt(snap.grandTotalWithInterestUsd)}</div>
            </div>
            <div>
              <div class="settle-cell-lbl">បានទូទាត់សងសរុប</div>
              <div class="settle-cell-val" style="color:#047857">-${fmt(snap.totalPaidAllUsd)}</div>
            </div>
          </div>
          ${
            snap.thisPaymentUsd > 0.009 || snap.interestWaiverUsd > 0.009 || !snap.isFullPayoff
              ? `<div class="amount-breakdown" style="margin-top:4px;">
                   ${snap.thisPaymentUsd > 0.009 ? `<span>បង់សងលើកនេះ៖ <strong style="color:#047857">${fmt(snap.thisPaymentUsd)} (${fmtKHR(snap.thisPaymentUsd, rate)})</strong></span>` : ""}
                   ${snap.interestWaiverUsd > 0.009 ? `<span>• អនុគ្រោះ/បញ្ចុះការប្រាក់៖ <strong style="color:#047857">-${fmt(snap.interestWaiverUsd)}</strong></span>` : ""}
                   ${!snap.isFullPayoff ? `<span>• កំណត់សងនៅសល់៖ <strong>${escapePrintHtml(dueDateKh)}</strong></span>` : ""}
                 </div>`
              : ""
          }
        </div>

        ${
          historyRowsHtml
            ? `<div style="font-size:${px(11.2)};font-weight:700;margin-bottom:2px">តារាងសង្ខេបបំណុលដើម និងប្រវត្តិការបង់សង៖</div>
               <table class="legal-table">
                 <thead>
                   <tr>
                     <th class="center" style="width:24px">ល.រ</th>
                     <th>កាលបរិច្ឆេទ</th>
                     <th>លេខកូដ</th>
                     <th>ប្រតិបត្តិការ / បរិយាយ</th>
                     <th class="num">ជំពាក់ ($)</th>
                     <th class="num">បានសង ($)</th>
                   </tr>
                 </thead>
                 <tbody>${historyRowsHtml}</tbody>
               </table>`
            : ""
        }

        <div class="clauses">
          ${clausesHtml}
        </div>

        ${renderOfficialThumbprintBlockHtml({
          account,
          info,
          witnessName,
          witnessPhone,
          placeDateText,
        })}
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 0; }",
    bodyCss: css,
    html,
    docTitle: snap.isFullPayoff
      ? `លិខិតសងផ្តាច់បំណុល-${account.name || ""}`
      : `លិខិតសងបំណុល-${account.name || ""}`,
  });
}

/**
 * Generates a crisp high-DPI Pure-Khmer Cambodian Thumbprint PNG for BOTH:
 *  - Document 1: Initial Debt Acknowledgment Agreement (honoring no_total_no_interest / principal_only / full_with_interest)
 *  - Document 2: Partial Settlement / Full Payoff Certificate (with original date, principal, interest, paid & remaining!)
 * Uses the upgraded open solid-line thumbprint area with generous space for big thumbprints.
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
  const isSettlement = opts.docMode === "settlement";
  const mode = normalizeAgreementAmountMode(opts.amountDisplayMode);
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const snap = computeDebtSettlementSnapshot(account, opts);
  const principalUsd = round2(Number(account.balanceDueUsd || account.totalDebitUsd || 0));
  const accruedInterestUsd = round2(Number(account.accruedInterestUsd || 0));
  const hasInterest = accruedInterestUsd > 0.009;
  const totalPayable = round2(
    Number(account.totalPayableWithInterestUsd ?? principalUsd + accruedInterestUsd),
  );
  const intRule = formatKhmerInterestRule(account);
  const sourceOrders = (
    (account.unpaidOrders || []).length > 0 ? account.unpaidOrders : account.allOrders || []
  ).slice(0, 7);
  const todayKh = formatKhmerDateTime(new Date().toISOString(), false);
  const nationalId = String(opts.nationalId ?? account.nationalId ?? "").trim();
  const witnessName = String(opts.guarantorName ?? account.guarantorName ?? "").trim();
  const witnessPhone = String(opts.guarantorPhone ?? account.guarantorPhone ?? "").trim();
  const dueDateText =
    String(opts.dueDateText || "").trim() ||
    account.nextDueDate ||
    "........ / ........ / 20........";
  const defaultTitle = isSettlement
    ? snap.isFullPayoff
      ? "លិខិតបញ្ជាក់ការទូទាត់សងផ្តាច់បំណុល"
      : "លិខិតទូទាត់សងបំណុល និងបញ្ជាក់សមតុល្យនៅសល់"
    : "លិខិតទទួលស្គាល់បំណុល និងកិច្ចសន្យាសងប្រាក់";
  const docTitleText = String(opts.docTitle || "").trim() || defaultTitle;
  const placeDateText =
    String(opts.placeDateLine || "").trim() || `ធ្វើនៅខេត្តព្រៃវែង ${isSettlement ? snap.settlementDateKh : todayKh}`;
  const customRules =
    Array.isArray(opts.rules) && opts.rules.length > 0
      ? opts.rules.filter((r) => r && (String(r.title || "").trim() || String(r.body || "").trim()))
      : isSettlement
        ? buildDefaultDebtSettlementRules(account, depotSettings, {
            ...opts,
            dueDateText,
            guarantorName: witnessName,
          })
        : buildDefaultDebtAgreementRules(account, depotSettings, {
            dueDateText,
            amountDisplayMode: mode,
            guarantorName: witnessName,
          });

  const fs = Math.min(1.26, Math.max(0.9, resolvePrintFontScale(depotSettings, opts.fontScale)));
  const fpx = (b) => Math.round(b * fs * 10) / 10;
  const W = 800;
  const PAD = 40;
  const rowH = Math.round(40 * Math.max(1, fs * 0.96));
  const clauseLineH = Math.round(23 * fs);
  const maxTextW = W - PAD * 2;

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
  const clausesH = totalClauseLines * clauseLineH + wrappedClauses.length * 10 + 24;

  const tableH = sourceOrders.length > 0 ? 74 + sourceOrders.length * rowH : 0;
  const amountBoxH = isSettlement
    ? 124
    : mode === "no_total_no_interest"
      ? 62
      : mode === "principal_only"
        ? 86
        : hasInterest
          ? 96
          : 68;
  const H = 610 + amountBoxH + tableH + clausesH;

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
  let y = 52;
  ctx.textAlign = "center";
  ctx.fillStyle = "#0f172a";
  ctx.font = '800 20px "Moul", "Noto Sans Khmer", serif';
  ctx.fillText("ព្រះរាជាណាចក្រកម្ពុជា", W / 2, y);
  y += 26;
  ctx.font = '700 16px "Moul", "Noto Sans Khmer", serif';
  ctx.fillText("ជាតិ  សាសនា  ព្រះមហាក្សត្រ", W / 2, y);
  y += 16;

  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();

  y += 32;
  ctx.font = '800 20px "Moul", "Noto Sans Khmer", serif';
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
  ctx.font = '600 14.5px "Battambang", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `កូនបំណុល៖ ${account.name || "—"}   •   អត្តសញ្ញាណប័ណ្ណ៖ ${nationalId || ".................."}   •   ទូរស័ព្ទ៖ ${account.phone || ".................."}`,
    PAD,
    y,
    maxTextW,
  );
  y += 24;
  ctx.fillStyle = "#334155";
  ctx.font = '500 14px "Battambang", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `អាសយដ្ឋាន៖ ${account.siteLocation || "................................................................"}`,
    PAD,
    y,
    maxTextW,
  );
  y += 22;
  ctx.fillStyle = "#475569";
  ctx.font = '600 13.5px "Battambang", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    isSettlement
      ? `ថ្ងៃជំពាក់ដំបូង៖ ${snap.originalDateKh}   •   ថ្ងៃទូទាត់សង៖ ${snap.settlementDateKh}   •   រយៈពេល៖ ${snap.durationKm}`
      : `កាលបរិច្ឆេទជំពាក់ដំបូង៖ ${snap.originalDateKh}   •   កំណត់ត្រូវសង៖ ${dueDateText}`,
    PAD,
    y,
    maxTextW,
  );
  y += 18;

  // Highlighted Summary Box (adapts cleanly to Doc 1 mode or Doc 2 Settlement)
  ctx.fillStyle = isSettlement && snap.isFullPayoff ? "#ecfdf5" : "#f8fafc";
  ctx.strokeStyle = isSettlement && snap.isFullPayoff ? "#059669" : "#0f172a";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(PAD, y, maxTextW, amountBoxH, 10);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  if (isSettlement) {
    ctx.fillStyle = snap.isFullPayoff ? "#065f46" : "#991b1b";
    ctx.font = '900 22px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      snap.isFullPayoff
        ? "$0.00 — បានទូទាត់សងផ្តាច់ ១០០% រួចរាល់"
        : `នៅជំពាក់បន្ត៖ ${fmt(snap.remainingTotalDueUsd)} (${fmtKHR(snap.remainingTotalDueUsd, rate)})`,
      W / 2,
      y + 38,
      maxTextW - 24,
    );
    ctx.fillStyle = "#334155";
    ctx.font = '700 13.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      `ប្រាក់ដើម៖ ${fmt(snap.originalPrincipalUsd)}  +  ការប្រាក់៖ ${fmt(snap.totalInterestAgreedUsd)}  =  សរុប ${fmt(snap.grandTotalWithInterestUsd)}`,
      W / 2,
      y + 72,
      maxTextW - 24,
    );
    ctx.fillStyle = "#047857";
    ctx.font = '700 13.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      `បានទូទាត់សងសរុប៖ -${fmt(snap.totalPaidAllUsd)}${snap.thisPaymentUsd > 0.009 ? ` (បង់លើកនេះ ${fmt(snap.thisPaymentUsd)})` : ""}${snap.interestWaiverUsd > 0.009 ? ` • បញ្ចុះការប្រាក់ -${fmt(snap.interestWaiverUsd)}` : ""}`,
      W / 2,
      y + 102,
      maxTextW - 24,
    );
  } else if (mode === "no_total_no_interest") {
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 15px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      "លិខិតទទួលស្គាល់បំណុលដំបូង — តម្លៃសរុប និងការប្រាក់គណនានៅថ្ងៃទូទាត់សង",
      W / 2,
      y + 37,
      maxTextW - 24,
    );
  } else if (mode === "principal_only") {
    ctx.fillStyle = "#991b1b";
    ctx.font = '900 22px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      `ប្រាក់ដើម៖ ${fmt(principalUsd)}  (ស្មើនឹង ${fmtKHR(principalUsd, rate)})`,
      W / 2,
      y + 38,
      maxTextW - 24,
    );
    ctx.fillStyle = "#475569";
    ctx.font = '700 13.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      `អត្រាការប្រាក់ព្រមព្រៀង៖ ${intRule ? `${intRule} (គិតនៅថ្ងៃមកទូទាត់សង)` : "0% (គ្មានការប្រាក់)"}`,
      W / 2,
      y + 68,
      maxTextW - 24,
    );
  } else {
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
  }
  ctx.textAlign = "left";
  y += amountBoxH + 18;

  // Entries Table
  if (sourceOrders.length > 0) {
    const hideTablePrices = !isSettlement && mode === "no_total_no_interest";
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 14px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      hideTablePrices
        ? "បញ្ជីវិក្កយបត្រ / មុខសម្ភារៈទិញជំពាក់៖"
        : "បញ្ជីវិក្កយបត្រ / បំណុលដើម៖",
      PAD,
      y + 8,
    );
    y += 18;

    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(PAD, y, maxTextW, 34);
    ctx.fillStyle = "#475569";
    ctx.font = '700 13.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("ល.រ   លេខកូដ / បរិយាយសម្ភារៈ", PAD + 10, y + 22);
    ctx.textAlign = "right";
    ctx.fillText("កាលបរិច្ឆេទ", hideTablePrices ? W - PAD - 10 : W - PAD - 125, y + 22);
    if (!hideTablePrices) ctx.fillText(isSettlement ? "ដើម ($)" : "នៅខ្វះ", W - PAD - 10, y + 22);
    ctx.textAlign = "left";
    y += 34;

    sourceOrders.forEach((o, idx) => {
      const orig = round2(Number(o.total_usd || 0));
      const rem = round2(Math.max(0, orig - Number(o.paid_usd || 0)));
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
        hideTablePrices ? maxTextW - 180 : maxTextW - 260,
      );
      ctx.textAlign = "right";
      ctx.fillStyle = "#64748b";
      ctx.font = '500 12.5px "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(
        formatKhmerDateTime(o.created_at, false) || String(o.created_at || "").slice(0, 10),
        hideTablePrices ? W - PAD - 10 : W - PAD - 125,
        y + 24,
      );
      if (!hideTablePrices) {
        ctx.fillStyle = isSettlement ? "#0f172a" : "#991b1b";
        ctx.font = "800 14px system-ui, sans-serif";
        ctx.fillText(fmt(isSettlement ? orig : rem), W - PAD - 10, y + 24);
      }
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

  // Upgraded Open Solid-Line Thumbprint & Signature Block
  drawOfficialThumbprintBlockCanvas(ctx, {
    W,
    PAD,
    yStart: y + 24,
    account,
    info,
    witnessName,
    witnessPhone,
    placeDateText,
  });

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return { shared: false, downloaded: false };
  const safeName = String(account.name || "debtor")
    .replace(/[^a-zA-Z0-9\u1780-\u17FF_-]+/g, "-")
    .slice(0, 32);
  const fileName = isSettlement
    ? `debt-settlement-${safeName}.png`
    : `debt-agreement-${safeName}.png`;

  try {
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `${docTitleText} — ${account.name}`,
        text: isSettlement
          ? `${docTitleText} ${account.name} • នៅជំពាក់ ${fmt(snap.remainingTotalDueUsd)}`
          : `${docTitleText} ${account.name}`,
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
  const interestPaidUsd = round2(Math.max(0, Number(receipt.interestPaidUsd || 0)));
  const principalPaidUsd = round2(Math.max(0, Number(receipt.principalPaidUsd || 0)));
  const interestWaivedUsd = round2(Math.max(0, Number(receipt.interestWaivedUsd || 0)));
  const hasSplit = interestPaidUsd > 0.009 || principalPaidUsd > 0.009;
  const remBal = round2(Math.max(0, Number(receipt.remainingBalanceUsd ?? prevBal - paidUsd)));
  const remPrin =
    receipt.remainingPrincipalUsd !== undefined
      ? round2(Math.max(0, Number(receipt.remainingPrincipalUsd || 0)))
      : null;
  const remInt =
    receipt.remainingInterestUsd !== undefined
      ? round2(Math.max(0, Number(receipt.remainingInterestUsd || 0)))
      : null;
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
          ${
            hasSplit
              ? `<div class="t-row" style="font-size:10.5px;color:#475569"><span>• កាត់ការប្រាក់៖ ${fmt(interestPaidUsd)} | កាត់ប្រាក់ដើម៖ ${fmt(principalPaidUsd)}</span><span></span></div>`
              : ""
          }
          ${
            interestWaivedUsd > 0.009
              ? `<div class="t-row" style="font-size:10.5px;color:#047857"><span>• អនុគ្រោះ/បញ្ចុះការប្រាក់</span><span>-${fmt(interestWaivedUsd)}</span></div>`
              : ""
          }
          <div class="t-row"><span>គិតជារៀល</span><span>${fmtKHR(paidUsd, rate)}</span></div>
          <div class="t-row ${isSettled ? "bold" : "due"}" style="${isSettled ? "color:#047857" : ""}">
            <span>${isSettled ? "ស្ថានភាពបំណុល" : "សមតុល្យនៅជំពាក់ថ្មី"}</span>
            <span>${isSettled ? "សងដាច់ ១០០% ✓" : fmt(remBal)}</span>
          </div>
          ${
            !isSettled && remPrin !== null && remInt !== null && remInt > 0.009
              ? `<div class="t-row" style="font-size:10.5px;color:#475569"><span>• ប្រាក់ដើមនៅសល់៖ ${fmt(remPrin)} | ការប្រាក់នៅសល់៖ ${fmt(remInt)}</span><span></span></div>`
              : ""
          }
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
      ${
        hasSplit
          ? `<div class="row" style="font-size:10px"><span>- កាត់ការប្រាក់ / កាត់ដើម៖</span><span>${fmt(interestPaidUsd)} / ${fmt(principalPaidUsd)}</span></div>`
          : ""
      }
      ${
        interestWaivedUsd > 0.009
          ? `<div class="row" style="font-size:10px"><span>- អនុគ្រោះការប្រាក់៖</span><span>-${fmt(interestWaivedUsd)}</span></div>`
          : ""
      }
      <div class="row" style="font-size:10.5px"><span>គិតជារៀល៖</span><span>${fmtKHR(paidUsd, rate)}</span></div>
      <div class="hr"></div>
      <div class="row big">
        <span>${isSettled ? "ស្ថានភាព៖" : "នៅជំពាក់ថ្មី៖"}</span>
        <span>${isSettled ? "សងដាច់ ១០០%" : fmt(remBal)}</span>
      </div>
      ${
        !isSettled && remPrin !== null && remInt !== null && remInt > 0.009
          ? `<div class="row" style="font-size:10px"><span>ដើមសល់ ${fmt(remPrin)}</span><span>ការប្រាក់ ${fmt(remInt)}</span></div>`
          : ""
      }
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

  const remIntBt = round2(Math.max(0, Number(receipt.remainingInterestUsd || 0)));
  const remPrinBt =
    receipt.remainingPrincipalUsd !== undefined
      ? round2(Math.max(0, Number(receipt.remainingPrincipalUsd || 0)))
      : remBal;

  await printReceiptBluetooth(
    {
      id: receipt.receiptId || `PAY-${Date.now().toString().slice(-6)}`,
      date: formatCambodiaDateTime(receipt.paidAt || new Date().toISOString(), "en"),
      storeName: info.nameKm,
      storeSub: `បង្កាន់ដៃសងបំណុល • ${info.phone}`,
      footerText:
        remBal <= 0.009
          ? "សងដាច់ 100% • សូមអរគុណ!"
          : remIntBt > 0.009
            ? `នៅជំពាក់ថ្មី៖ ${fmt(remBal)} (ដើម ${fmt(remPrinBt)} + ការប្រាក់ ${fmt(remIntBt)})`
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
  const interestPaidUsd = round2(Math.max(0, Number(receipt.interestPaidUsd || 0)));
  const principalPaidUsd = round2(Math.max(0, Number(receipt.principalPaidUsd || 0)));
  const interestWaivedUsd = round2(Math.max(0, Number(receipt.interestWaivedUsd || 0)));
  const hasSplit = interestPaidUsd > 0.009 || principalPaidUsd > 0.009;
  const remBal = round2(Math.max(0, Number(receipt.remainingBalanceUsd ?? prevBal - paidUsd)));
  const remPrin =
    receipt.remainingPrincipalUsd !== undefined
      ? round2(Math.max(0, Number(receipt.remainingPrincipalUsd || 0)))
      : null;
  const remInt =
    receipt.remainingInterestUsd !== undefined
      ? round2(Math.max(0, Number(receipt.remainingInterestUsd || 0)))
      : null;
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
  const extraSplitH = (hasSplit ? 24 : 0) + (interestWaivedUsd > 0.009 ? 22 : 0);
  const H = 588 + extraSplitH + allocH + (qrAsset ? 120 : 0);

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
  const paidBoxH = 92 + extraSplitH;
  ctx.fillStyle = "#ecfdf5";
  ctx.strokeStyle = "#10b981";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, paidBoxH, 16);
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
  let splitLineY = y + 98;
  if (hasSplit) {
    ctx.fillStyle = "#065f46";
    ctx.font = '700 13.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      `• កាត់ចូលការប្រាក់៖ ${fmt(interestPaidUsd)}   |   កាត់ចូលប្រាក់ដើម៖ ${fmt(principalPaidUsd)}`,
      PAD + 20,
      splitLineY,
      W - PAD * 2 - 40,
    );
    splitLineY += 22;
  }
  if (interestWaivedUsd > 0.009) {
    ctx.fillStyle = "#b45309";
    ctx.font = '700 13px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      `• អនុគ្រោះ/បញ្ចុះការប្រាក់៖ -${fmt(interestWaivedUsd)}`,
      PAD + 20,
      splitLineY,
      W - PAD * 2 - 40,
    );
  }

  // Before -> Paid -> After Balance Card + Optional KHQR
  y += paidBoxH + 20;
  const qrSize = qrAsset ? 176 : 0;
  const leftW = qrAsset ? W - PAD * 2 - qrSize - 20 : W - PAD * 2;
  const boxH = qrAsset ? 202 : 176;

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
    if (remPrin !== null && remInt !== null && remInt > 0.009) {
      ctx.fillStyle = "#b45309";
      ctx.font = '700 12.5px "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(
        `ដើមសល់ ${fmt(remPrin)} + ការប្រាក់ ${fmt(remInt)}`,
        PAD + leftW - 18,
        y + 170,
        leftW - 36,
      );
    }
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
  ctx.fillText(`${info.nameKm} • ទូរស័ព្ទ៖ ${info.phone} • ${info.footer}`, W / 2, H - 22);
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
    .filter((a) => Number(a.totalPayableWithInterestUsd ?? a.balanceDueUsd ?? 0) > 0.009)
    .sort((a, b) => {
      if (a.isPromiseOverdue !== b.isPromiseOverdue) return a.isPromiseOverdue ? -1 : 1;
      return (
        Number(b.totalPayableWithInterestUsd ?? b.balanceDueUsd ?? 0) -
        Number(a.totalPayableWithInterestUsd ?? a.balanceDueUsd ?? 0)
      );
    })
    .slice(0, 8);

  if (topUnpaid.length > 0) {
    lines.push(`----------------------------------------`);
    lines.push(`📌 <b>បញ្ជីកូនបំណុលអាទិភាព (Top ${topUnpaid.length})៖</b>`);
    topUnpaid.forEach((a, idx) => {
      const flag = a.isPromiseOverdue ? "🔴 " : a.oldestUnpaidDays > 365 ? "🟠 " : "";
      const phoneStr = a.phone ? ` (${escTg(a.phone)})` : "";
      const ageStr = a.oldestUnpaidDays > 365 ? `${Math.floor(a.oldestUnpaidDays / 365)}ឆ្នាំ+` : `${a.oldestUnpaidDays}ថ្ងៃ`;
      const dueShow = Number(a.totalPayableWithInterestUsd ?? a.balanceDueUsd ?? 0);
      lines.push(
        `  ${idx + 1}. ${flag}<b>${escTg(a.name)}</b>${phoneStr} — <b>${fmt(dueShow)}</b> [${ageStr}]`,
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
    `➖ បានសងសរុប៖ ${fmt(acc.totalAllPaidUsd ?? acc.totalCreditPaidUsd)}${Number(acc.totalInterestPaidUsd || 0) > 0.009 ? ` (ដើម ${fmt(acc.totalCreditPaidUsd)} + ការប្រាក់ ${fmt(acc.totalInterestPaidUsd)})` : ""}`,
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
