import { fmt, fmtKHR, getRuntimeExchangeRate } from "../../../shared/utils/currency.js";
import { buildDynamicKhqr, getCustomerKhqrPresentation } from "../../../shared/utils/khqr.js";
import { escapePrintHtml, printHtmlIsolated } from "../../../shared/utils/thermalPrinter.js";
import { loadLocalKhqrConfig } from "../../../shared/utils/storePrefs.js";
import { toCambodiaDateKey } from "./product.js";

const SHOP_NAME_KM = "សុភា ម៉ាត";
const SHOP_NAME_EN = "SOPHEA MART";
const SHOP_PHONE = "+855 61 470 636";
const SHOP_ADDRESS = "ភ្នំពេញ, កម្ពុជា";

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

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function formatMartKhmerDate(dateInput, includeTime = false) {
  try {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (Number.isNaN(d.getTime())) return String(dateInput || "").slice(0, 10);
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

export function buildMartReminderText(customerName, unpaidUsd, dueDate, overdueDays = 0) {
  const lines = [
    `សួស្តីបង ${customerName}!`,
    `សូមជម្រាបជូនសមតុល្យជំពាក់នៅ ${SHOP_NAME_KM} (${SHOP_NAME_EN} • ${SHOP_PHONE})៖`,
    `សរុបនៅជំពាក់៖ ${fmt(unpaidUsd)} (${fmtKHR(unpaidUsd)})`,
    dueDate ? `ថ្ងៃកំណត់សង៖ ${dueDate}` : null,
    overdueDays > 0 ? `ហួសថ្ងៃកំណត់៖ ${overdueDays} ថ្ងៃ` : null,
    `សូមអរគុណបងច្រើនដែលតែងតែគាំទ្រហាងយើងខ្ញុំ!`,
  ];
  return lines.filter(Boolean).join("\n");
}

async function resolveKhqrConfig(khqrConfig) {
  if (khqrConfig && (khqrConfig.static_qr_image || khqrConfig.bakong_account_id)) {
    return khqrConfig;
  }
  const local = loadLocalKhqrConfig();
  if (local && (local.static_qr_image || local.bakong_account_id)) {
    return local;
  }
  return null;
}

export async function buildMartQrCanvas(khqrCfg, { amountUsd, billNumber, customerName } = {}) {
  const cfg = await resolveKhqrConfig(khqrCfg);
  if (!cfg || typeof document === "undefined") return null;
  const display = getCustomerKhqrPresentation(cfg, SHOP_NAME_EN);

  // Option 1: Static uploaded bank QR image
  if (cfg.static_qr_image) {
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = cfg.static_qr_image;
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
      return {
        canvas: c,
        mode: "static",
        merchantName: display.merchantName,
        bankLabel: display.bankLabel,
        accountNumber: display.accountNumber,
        subtitle: display.subtitle,
      };
    } catch {
      // Fall through to dynamic KHQR
    }
  }

  // Option 2: Dynamic EMVCo Bakong KHQR rendered via lazy bwip-js
  if (!cfg.bakong_account_id) return null;
  const res = buildDynamicKhqr({
    bakongAccountID: cfg.bakong_account_id,
    accountType: cfg.account_type || "individual",
    merchantName: cfg.merchant_name || "ASYA KRI",
    merchantCity: cfg.merchant_city || "Phnom Penh",
    merchantID: cfg.merchant_id || "",
    accountInformation: cfg.account_information || "",
    usdAccountInformation: cfg.usd_account_information || "",
    khrAccountInformation: cfg.khr_account_information || "",
    acquiringBank: cfg.acquiring_bank || "",
    rawKhqrString: cfg.raw_khqr_string || "",
    qrMode: cfg.qr_mode || "",
    amount: round2(amountUsd),
    currency: "USD",
    billNumber: billNumber || "",
    storeLabel: cfg.store_label || SHOP_NAME_EN,
    mobileNumber: SHOP_PHONE.replace(/\D/g, ""),
    purposeOfTransaction: SHOP_NAME_EN,
    expirationMinutes: 10080, // 7 days validity for shared PNG credit statements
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
    return {
      canvas: c,
      mode: "dynamic",
      merchantName: display.merchantName,
      bankLabel: display.bankLabel,
      accountNumber: display.accountNumber,
      subtitle: display.subtitle,
    };
  } catch {
    return null;
  }
}

async function waitForDocumentFonts() {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 450)),
      ]);
    } catch {
      // Proceed cleanly
    }
  }
}

async function shareOrDownloadCanvasPng(canvas, fileName, title) {
  const blob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
  if (!blob) throw new Error("Unable to export PNG image");

  try {
    if (
      typeof File !== "undefined" &&
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function"
    ) {
      const file = new File([blob], fileName, { type: "image/png" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ title, files: [file] });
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

/**
 * Standard Cambodia Mart Credit Statement / Invoice (A4 Portrait, zero browser print headers).
 */
export async function printMartCustomerStatement(group, { khqrConfig } = {}) {
  if (!group) return;
  const rate = getRuntimeExchangeRate();
  const todayKey = toCambodiaDateKey(new Date());
  const docCode = `SM-STM-${todayKey.replace(/-/g, "")}`;
  const unpaidTotal = round2(group.unpaidTotalUsd || 0);
  const paidTotal = round2(group.paidTotalUsd || 0);
  const billedTotal = round2(unpaidTotal + paidTotal);

  let qrDataUrl = "";
  let qrMeta = null;
  if (unpaidTotal > 0.009) {
    const qrAsset = await buildMartQrCanvas(khqrConfig, {
      amountUsd: unpaidTotal,
      billNumber: docCode,
      customerName: group.customerName,
    });
    if (qrAsset?.canvas) {
      qrMeta = qrAsset;
      try {
        qrDataUrl = qrAsset.canvas.toDataURL("image/png");
      } catch {
        qrDataUrl = "";
      }
    }
  }

  const records = Array.isArray(group.records) ? group.records : [];
  const rowsHtml = records
    .map((r, idx) => {
      const bought = r.created_at ? toCambodiaDateKey(r.created_at) : "-";
      const isPaid = r.status === "Paid";
      const isLate = !isPaid && r.overdueInfo?.isOverdue;
      const statusKm = isPaid
        ? "បានសងរួច"
        : isLate
          ? `ហួស ${r.overdueInfo.overdueDays} ថ្ងៃ`
          : "មិនទាន់សង";
      const statusStyle = isPaid
        ? "color:#047857;background:#ecfdf5;border:1px solid #a7f3d0;"
        : isLate
          ? "color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;"
          : "color:#1d4ed8;background:#eff6ff;border:1px solid #bfdbfe;";
      const rowBg = idx % 2 === 1 ? "background:#f8fafc;" : "";
      return `
        <tr style="${rowBg}">
          <td class="center">${idx + 1}</td>
          <td class="mono">${escapePrintHtml(bought)}</td>
          <td>${escapePrintHtml(r.cleanDesc || "ទំនិញផ្សេងៗ")}</td>
          <td class="mono">${escapePrintHtml(r.due_date || "—")}</td>
          <td class="num"><strong>${escapePrintHtml(fmt(r.total_usd))}</strong></td>
          <td class="center"><span class="badge" style="${statusStyle}">${escapePrintHtml(statusKm)}</span></td>
        </tr>
      `;
    })
    .join("");

  const html = `
    <div class="doc">
      <div class="banner">
        <div>
          <div class="brand-km">${SHOP_NAME_KM} — ${SHOP_NAME_EN}</div>
          <div class="brand-sub">${SHOP_ADDRESS} • ទូរស័ព្ទ៖ ${SHOP_PHONE}</div>
        </div>
        <div class="doc-right">
          <div class="doc-title">វិក្កយបត្រ / តារាងសរុបបំណុល</div>
          <div class="doc-code">លេខឯកសារ៖ ${escapePrintHtml(docCode)}</div>
          <div class="doc-date">${escapePrintHtml(formatMartKhmerDate(new Date().toISOString(), true))}</div>
        </div>
      </div>

      <div class="info-card">
        <div class="info-col">
          <div class="info-label">ព័ត៌មានអតិថិជន</div>
          <div class="info-name">${escapePrintHtml(group.customerName)}</div>
          ${group.phone ? `<div class="info-line">ទូរស័ព្ទ៖ <strong>${escapePrintHtml(group.phone)}</strong></div>` : ""}
          ${group.nearestDueDate && unpaidTotal > 0.009 ? `<div class="info-line">ថ្ងៃកំណត់សងបន្ទាប់៖ <strong>${escapePrintHtml(group.nearestDueDate)}</strong></div>` : ""}
        </div>
        <div class="info-col right">
          <div class="info-label">សមតុល្យបំណុលបច្ចុប្បន្ន</div>
          <div class="due-big" style="color:${unpaidTotal > 0.009 ? "#dc2626" : "#059669"};">
            ${unpaidTotal > 0.009 ? escapePrintHtml(fmt(unpaidTotal)) : "ទូទាត់រួច ១០០%"}
          </div>
          ${unpaidTotal > 0.009 ? `<div class="due-khr">ស្មើនឹង ${escapePrintHtml(fmtKHR(unpaidTotal, rate))}</div>` : ""}
          <div class="info-line">វិក្កយបត្រសរុប៖ ${records.length} • មិនទាន់សង៖ ${group.unpaidCount || 0}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="center" style="width:32px;">ល.រ</th>
            <th style="width:92px;">ថ្ងៃទិញ</th>
            <th>បរិយាយទំនិញ</th>
            <th style="width:92px;">ថ្ងៃកំណត់សង</th>
            <th class="num" style="width:94px;">ទឹកប្រាក់</th>
            <th class="center" style="width:98px;">ស្ថានភាព</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || `<tr><td colspan="6" class="center" style="padding:14px;color:#64748b;">គ្មានទិន្នន័យ</td></tr>`}
        </tbody>
      </table>

      <div class="bottom-grid">
        <div class="qr-col">
          ${
            qrDataUrl
              ? `
              <div class="qr-box">
                <div class="khqr-frame">
                  <div class="khqr-bar">KHQR</div>
                  <img src="${qrDataUrl}" alt="KHQR" class="qr-img" />
                </div>
                <div class="qr-caption">
                  <div class="qr-pill">ស្កេន KHQR ដើម្បីទូទាត់ប្រាក់</div>
                  <div class="qr-name">${escapePrintHtml(qrMeta?.merchantName || SHOP_NAME_EN)}</div>
                  <div class="qr-bank">${escapePrintHtml(qrMeta?.subtitle || "Bakong KHQR")}</div>
                  <div class="qr-amt">${escapePrintHtml(fmt(unpaidTotal))} • ${escapePrintHtml(fmtKHR(unpaidTotal, rate))}</div>
                </div>
              </div>
              `
              : `<div class="note-box">
                  <strong>កំណត់ចំណាំ៖</strong> សូមពិនិត្យតារាងបំណុលខាងលើឱ្យបានត្រឹមត្រូវ។ ប្រសិនបើមានចម្ងល់ សូមទំនាក់ទំនង ${SHOP_PHONE}។
                </div>`
          }
        </div>
        <div class="totals-box">
          <div class="t-row"><span>សរុបទិញទាំងអស់៖</span><span>${escapePrintHtml(fmt(billedTotal))}</span></div>
          <div class="t-row" style="color:#047857;"><span>បានសងសរុប៖</span><span>${escapePrintHtml(fmt(paidTotal))}</span></div>
          <div class="t-row grand" style="color:${unpaidTotal > 0.009 ? "#dc2626" : "#047857"};">
            <span>នៅជំពាក់សរុប (USD)៖</span>
            <span>${escapePrintHtml(fmt(unpaidTotal))}</span>
          </div>
          <div class="t-row khr-row">
            <span>គិតជារៀល (KHR)៖</span>
            <strong>${escapePrintHtml(fmtKHR(unpaidTotal, rate))}</strong>
          </div>
        </div>
      </div>

      <div class="sigs">
        <div>
          <div class="sig-role">អ្នកលក់ / គណនេយ្យ</div>
          <div class="sig-line">ហត្ថលេខា និងឈ្មោះ</div>
        </div>
        <div>
          <div class="sig-role">អតិថិជន / អ្នកទទួល</div>
          <div class="sig-line">ហត្ថលេខា និងឈ្មោះ</div>
        </div>
      </div>

      <div class="footer">
        សូមអរគុណដែលតែងតែគាំទ្រ ${SHOP_NAME_KM} (${SHOP_NAME_EN})!
      </div>
    </div>
  `;

  const bodyCss = `
    .doc { width: 100%; max-width: 210mm; margin: 0 auto; padding: 12mm 14mm; color: #0f172a; font-size: 11.5px; line-height: 1.48; }
    .banner { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; padding-bottom: 10px; border-bottom: 3px solid #1d4ed8; margin-bottom: 12px; }
    .brand-km { font-size: 18px; font-weight: 800; color: #0f172a; letter-spacing: 0.01em; }
    .brand-sub { font-size: 11px; color: #475569; margin-top: 2px; }
    .doc-right { text-align: right; }
    .doc-title { font-size: 15px; font-weight: 800; color: #1d4ed8; }
    .doc-code { font-size: 11px; font-weight: 700; font-family: ui-monospace, monospace; color: #334155; margin-top: 2px; }
    .doc-date { font-size: 10.5px; color: #64748b; }
    .info-card { display: flex; justify-content: space-between; gap: 16px; padding: 10px 12px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; margin-bottom: 12px; }
    .info-col.right { text-align: right; }
    .info-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b; }
    .info-name { font-size: 15px; font-weight: 800; color: #0f172a; margin-top: 2px; }
    .info-line { font-size: 11px; color: #334155; margin-top: 2px; }
    .due-big { font-size: 18px; font-weight: 800; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .due-khr { font-size: 11.5px; font-weight: 700; color: #475569; }
    table { width: 100%; border-collapse: collapse; margin-top: 4px; font-size: 11px; }
    th { background: #0f172a; color: #ffffff; font-weight: 700; padding: 7px 8px; border: 1px solid #0f172a; text-align: left; }
    td { padding: 7px 8px; border: 1px solid #cbd5e1; vertical-align: middle; }
    .center { text-align: center; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .mono { font-family: ui-monospace, monospace; font-size: 10.5px; white-space: nowrap; }
    .badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 10px; font-weight: 700; white-space: nowrap; }
    .bottom-grid { display: flex; justify-content: space-between; align-items: stretch; gap: 16px; margin-top: 14px; }
    .qr-col { flex: 1; }
    .qr-box { display: flex; align-items: center; gap: 13px; padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 10px; background: #ffffff; }
    .khqr-frame { width: 102px; border: 1.5px solid #e2e8f0; border-radius: 8px; overflow: hidden; background: #ffffff; flex-shrink: 0; }
    .khqr-bar { background: #e1232e; color: #ffffff; text-align: center; font-size: 10px; font-weight: 800; letter-spacing: 0.1em; padding: 3px 0; }
    .qr-img { width: 98px; height: 98px; object-fit: contain; padding: 4px; display: block; margin: 0 auto; background: #fff; }
    .qr-pill { display: inline-block; padding: 2px 7px; border-radius: 999px; background: #fef2f2; color: #b91c1c; font-size: 9.5px; font-weight: 800; }
    .qr-name { font-size: 13px; font-weight: 800; color: #0f172a; margin-top: 5px; }
    .qr-bank { font-size: 10.5px; font-weight: 600; color: #475569; margin-top: 2px; }
    .qr-amt { font-size: 11px; font-weight: 800; color: #1d4ed8; margin-top: 4px; font-variant-numeric: tabular-nums; }
    .note-box { padding: 10px 12px; border: 1px dashed #94a3b8; border-radius: 8px; font-size: 10.5px; color: #475569; height: 100%; display: flex; align-items: center; }
    .totals-box { width: 255px; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 8px; background: #f8fafc; }
    .t-row { display: flex; justify-content: space-between; gap: 8px; padding: 3px 0; font-size: 11.5px; }
    .t-row.grand { font-size: 13.5px; font-weight: 800; border-top: 1.5px solid #0f172a; margin-top: 5px; padding-top: 6px; }
    .t-row.khr-row { font-size: 11.5px; color: #334155; }
    .sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; margin-top: 26px; text-align: center; }
    .sig-role { font-size: 11.5px; font-weight: 700; color: #0f172a; }
    .sig-line { margin-top: 40px; border-top: 1px solid #64748b; padding-top: 5px; font-size: 10.5px; color: #475569; }
    .footer { margin-top: 16px; text-align: center; font-size: 11px; font-weight: 600; color: #475569; border-top: 1px dashed #cbd5e1; padding-top: 8px; }
  `;

  printHtmlIsolated({
    docTitle: `តារាងបំណុល - ${group.customerName || "អតិថិជន"}`,
    pageCss: "@page { size: A4 portrait; margin: 0; }",
    bodyCss,
    html,
  });
}

/**
 * Generates a crisp 2x Retina Khmer Statement PNG with embedded ABA/Bakong KHQR
 * so Sophea Mart staff can send it straight to customers via Telegram/Messenger in 1 tap.
 */
export async function shareOrDownloadMartStatementImage(group, { khqrConfig } = {}) {
  if (!group || typeof document === "undefined") {
    return { shared: false, downloaded: false };
  }
  await waitForDocumentFonts();

  const rate = getRuntimeExchangeRate();
  const todayKey = toCambodiaDateKey(new Date());
  const docCode = `SM-STM-${todayKey.replace(/-/g, "")}`;
  const unpaidTotal = round2(group.unpaidTotalUsd || 0);
  const paidTotal = round2(group.paidTotalUsd || 0);
  const billedTotal = round2(unpaidTotal + paidTotal);

  const visibleRecords = (Array.isArray(group.records) ? group.records : []).slice(0, 14);
  const qrAsset =
    unpaidTotal > 0.009
      ? await buildMartQrCanvas(khqrConfig, {
          amountUsd: unpaidTotal,
          billNumber: docCode,
          customerName: group.customerName,
        })
      : null;

  const W = 780;
  const PAD = 34;
  const rowH = 54;
  const summaryBoxH = qrAsset ? 206 : 156;
  const H = 356 + Math.max(1, visibleRecords.length) * rowH + summaryBoxH + 86;

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  // Clean White Paper
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Executive Navy Header + Sophea Mart Blue Accent Bar
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, 118);
  ctx.fillStyle = "#2563eb";
  ctx.fillRect(0, 118, W, 6);

  ctx.fillStyle = "#ffffff";
  ctx.font = '800 24px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`${SHOP_NAME_KM} — ${SHOP_NAME_EN}`, PAD, 46, 440);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = '600 14px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`អាសយដ្ឋាន៖ ${SHOP_ADDRESS}`, PAD, 74, 430);
  ctx.fillText(`ទូរស័ព្ទ៖ ${SHOP_PHONE}`, PAD, 98, 430);

  ctx.textAlign = "right";
  ctx.fillStyle = "#60a5fa";
  ctx.font = '800 18.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("វិក្កយបត្រ / តារាងសរុបបំណុល", W - PAD, 46);
  ctx.fillStyle = "#e2e8f0";
  ctx.font = '700 13px ui-monospace, monospace';
  ctx.fillText(docCode, W - PAD, 74);
  ctx.fillStyle = "#94a3b8";
  ctx.font = '500 12.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(formatMartKhmerDate(new Date().toISOString(), true), W - PAD, 98);
  ctx.textAlign = "left";

  // Customer Info Card
  let y = 144;
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 102, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = '800 19px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `អតិថិជន៖ ${group.customerName || ""}${group.phone ? `  •  ${group.phone}` : ""}`,
    PAD + 18,
    y + 34,
    W - PAD * 2 - 36,
  );

  const infoParts = [
    `បញ្ជីសរុប៖ ${(group.records || []).length}`,
    `មិនទាន់សង៖ ${group.unpaidCount || 0}`,
    group.nearestDueDate && unpaidTotal > 0.009 ? `ថ្ងៃកំណត់សង៖ ${group.nearestDueDate}` : null,
    group.maxOverdueDays > 0 ? `ហួសកំណត់៖ ${group.maxOverdueDays} ថ្ងៃ` : null,
  ].filter(Boolean);
  ctx.fillStyle = group.maxOverdueDays > 0 ? "#b91c1c" : "#475569";
  ctx.font = '600 14px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(infoParts.join("  •  "), PAD + 18, y + 66, W - PAD * 2 - 36);

  ctx.fillStyle = "#64748b";
  ctx.font = '500 12.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `អត្រាប្តូរប្រាក់៖ $1 = ${rate.toLocaleString("en-US")} ៛`,
    PAD + 18,
    y + 90,
  );

  // Table Header
  y += 124;
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 40, [10, 10, 0, 0]);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = '700 14px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("បរិយាយទំនិញ & ថ្ងៃទិញ", PAD + 14, y + 25);
  ctx.textAlign = "center";
  ctx.fillText("ស្ថានភាព", W - PAD - 155, y + 25);
  ctx.textAlign = "right";
  ctx.fillText("ទឹកប្រាក់", W - PAD - 16, y + 25);
  ctx.textAlign = "left";
  y += 40;

  if (visibleRecords.length === 0) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = '500 14.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("មិនទាន់មានកំណត់ត្រាទេ", PAD + 14, y + 32);
    y += rowH;
  } else {
    visibleRecords.forEach((rec, idx) => {
      if (idx % 2 === 1) {
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(PAD, y, W - PAD * 2, rowH);
      }
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD, y + rowH);
      ctx.lineTo(W - PAD, y + rowH);
      ctx.stroke();

      const bought = rec.created_at ? toCambodiaDateKey(rec.created_at) : "-";
      const isPaid = rec.status === "Paid";
      const isLate = !isPaid && rec.overdueInfo?.isOverdue;
      const statusText = isPaid
        ? "បានសងរួច"
        : isLate
          ? `ហួស ${rec.overdueInfo.overdueDays} ថ្ងៃ`
          : "មិនទាន់សង";

      ctx.fillStyle = "#0f172a";
      ctx.font = '700 14px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(
        `${idx + 1}. ${rec.cleanDesc || "ទំនិញផ្សេងៗ"}`,
        PAD + 14,
        y + 22,
        W - PAD * 2 - 260,
      );
      ctx.fillStyle = "#64748b";
      ctx.font = '500 12.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(
        `ថ្ងៃទិញ៖ ${bought}${rec.due_date ? `  •  ថ្ងៃកំណត់៖ ${rec.due_date}` : ""}`,
        PAD + 14,
        y + 42,
        W - PAD * 2 - 260,
      );

      // Status pill
      ctx.textAlign = "center";
      ctx.fillStyle = isPaid ? "#047857" : isLate ? "#dc2626" : "#1d4ed8";
      ctx.font = '700 12.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(statusText, W - PAD - 155, y + 32);

      // Amount
      ctx.textAlign = "right";
      ctx.fillStyle = isPaid ? "#64748b" : "#0f172a";
      ctx.font = "800 15px system-ui, sans-serif";
      ctx.fillText(fmt(rec.total_usd), W - PAD - 16, y + 32);
      ctx.textAlign = "left";
      y += rowH;
    });
  }

  // Totals + Embedded KHQR Card
  y += 22;
  const qrSize = qrAsset ? 192 : 0;
  const summaryW = qrAsset ? W - PAD * 2 - qrSize - 20 : W - PAD * 2;
  const summaryX = PAD;

  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = unpaidTotal > 0.009 ? "#fecaca" : "#bbf7d0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(summaryX, y, summaryW, summaryBoxH, 14);
  ctx.fill();
  ctx.stroke();

  const drawRow = (label, val, rowY, valColor = "#0f172a", bold = false, lblColor = "#475569") => {
    ctx.fillStyle = lblColor;
    ctx.font = `${bold ? "800 16px" : "600 14px"} "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif`;
    ctx.fillText(label, summaryX + 18, rowY, summaryW - 150);
    ctx.textAlign = "right";
    ctx.fillStyle = valColor;
    ctx.font = `${bold ? "800 20px" : "700 15px"} system-ui, sans-serif`;
    ctx.fillText(val, summaryX + summaryW - 18, rowY);
    ctx.textAlign = "left";
  };

  let ry = y + 36;
  drawRow("សរុបទិញទាំងអស់", fmt(billedTotal), ry);
  ry += 32;
  drawRow("បានសងសរុប", fmt(paidTotal), ry, "#059669");
  ry += 22;

  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(summaryX + 18, ry);
  ctx.lineTo(summaryX + summaryW - 18, ry);
  ctx.stroke();
  ry += 34;

  drawRow(
    unpaidTotal > 0.009 ? "នៅជំពាក់សរុប (USD)" : "ស្ថានភាពគណនី",
    unpaidTotal > 0.009 ? fmt(unpaidTotal) : "ទូទាត់រួច ១០០%",
    ry,
    unpaidTotal > 0.009 ? "#dc2626" : "#059669",
    true,
    unpaidTotal > 0.009 ? "#991b1b" : "#065f46",
  );
  if (unpaidTotal > 0.009) {
    ctx.textAlign = "right";
    ctx.fillStyle = "#475569";
    ctx.font = '700 14px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(
      `ស្មើនឹង ${fmtKHR(unpaidTotal, rate)}`,
      summaryX + summaryW - 18,
      ry + 26,
    );
    ctx.textAlign = "left";
  }

  if (qrAsset) {
    const qrX = W - PAD - qrSize;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(qrX, y, qrSize, summaryBoxH, 14);
    ctx.fill();
    ctx.stroke();

    // Official KHQR crimson top banner strip
    ctx.fillStyle = "#e1232e";
    ctx.beginPath();
    ctx.roundRect(qrX, y, qrSize, 26, [14, 14, 0, 0]);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = '900 12.5px system-ui, sans-serif';
    ctx.fillText("KHQR", qrX + qrSize / 2, y + 17);

    const imgSide = 128;
    const imgLeft = qrX + Math.floor((qrSize - imgSide) / 2);
    const imgTop = y + 32;
    ctx.drawImage(qrAsset.canvas, imgLeft, imgTop, imgSide, imgSide);

    ctx.fillStyle = "#0f172a";
    ctx.font = '800 12px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(qrAsset.merchantName || SHOP_NAME_EN, qrX + qrSize / 2, y + summaryBoxH - 26, qrSize - 16);
    ctx.fillStyle = "#475569";
    ctx.font = '600 10.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(qrAsset.subtitle || "Bakong KHQR", qrX + qrSize / 2, y + summaryBoxH - 10, qrSize - 16);
    ctx.textAlign = "left";
  }

  // Footer
  ctx.textAlign = "center";
  ctx.fillStyle = "#64748b";
  ctx.font = '600 13.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(
    `សូមអរគុណដែលតែងតែគាំទ្រ ${SHOP_NAME_KM} • ${SHOP_PHONE}`,
    W / 2,
    H - 26,
  );
  ctx.textAlign = "left";

  const safeCust =
    String(group.customerName || "customer")
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .slice(0, 24) || "customer";
  const fileName = `sophea-mart-statement-${safeCust}-${todayKey}.png`;

  return shareOrDownloadCanvasPng(
    canvas,
    fileName,
    `${SHOP_NAME_KM} — តារាងបំណុល ${group.customerName || ""}`,
  );
}

/**
 * Clean 80mm thermal payment receipt print (zero browser header/footer).
 */
export function printMartPaymentReceipt({
  customerName,
  paidUsd,
  remainingUsd,
  method,
  phone,
} = {}) {
  const rate = getRuntimeExchangeRate();
  const methodKm = method === "bank" ? "ABA KHQR / ធនាគារ" : "សាច់ប្រាក់";
  const nowStr = formatMartKhmerDate(new Date().toISOString(), true);
  const html = `
    <div class="rcpt">
      <div class="center head">
        <div class="brand">${SHOP_NAME_KM}</div>
        <div class="sub">${SHOP_NAME_EN} • ${SHOP_PHONE}</div>
        <div class="title">បង្កាន់ដៃទទួលប្រាក់សងបំណុល</div>
      </div>
      <div class="meta"><b>កាលបរិច្ឆេទ៖</b> ${escapePrintHtml(nowStr)}</div>
      <div class="meta"><b>អតិថិជន៖</b> ${escapePrintHtml(customerName || "-")}</div>
      ${phone ? `<div class="meta"><b>ទូរស័ព្ទ៖</b> ${escapePrintHtml(phone)}</div>` : ""}
      <div class="meta"><b>វិធីបង់ប្រាក់៖</b> ${escapePrintHtml(methodKm)}</div>

      <div class="box">
        <div class="row big">
          <span>ប្រាក់បានសង៖</span>
          <span>${escapePrintHtml(fmt(paidUsd))}</span>
        </div>
        <div class="khr">${escapePrintHtml(fmtKHR(paidUsd, rate))}</div>
        <div class="row rem">
          <span>នៅជំពាក់សល់៖</span>
          <span>${Number(remainingUsd || 0) <= 0.009 ? "ទូទាត់ដាច់ ($0.00)" : escapePrintHtml(fmt(remainingUsd))}</span>
        </div>
      </div>

      <div class="sig">ហត្ថលេខាអ្នកទទួល</div>
      <div class="center foot">សូមអរគុណដែលតែងតែគាំទ្រ ${SHOP_NAME_KM}!</div>
    </div>
  `;

  printHtmlIsolated({
    docTitle: `បង្កាន់ដៃសងប្រាក់ - ${customerName || ""}`,
    pageCss: "@page { size: 80mm auto; margin: 0; }",
    bodyCss: `
      .rcpt { width: 74mm; margin: 0 auto; padding: 4mm 2.5mm 8mm; color: #0f172a; font-size: 11.5px; line-height: 1.48; }
      .center { text-align: center; }
      .head { border-bottom: 1.5px dashed #0f172a; padding-bottom: 6px; margin-bottom: 7px; }
      .brand { font-size: 16px; font-weight: 800; }
      .sub { font-size: 10px; color: #334155; }
      .title { font-size: 12.5px; font-weight: 800; margin-top: 4px; }
      .meta { margin: 2px 0; font-size: 11px; }
      .box { border-top: 1.5px dashed #0f172a; border-bottom: 1.5px dashed #0f172a; margin: 8px 0; padding: 7px 0; }
      .row { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
      .row.big { font-size: 14px; font-weight: 800; }
      .khr { text-align: right; font-size: 10.5px; color: #334155; }
      .row.rem { margin-top: 5px; font-weight: 700; font-size: 11.5px; }
      .sig { margin-top: 24px; border-top: 1px solid #64748b; padding-top: 4px; text-align: center; font-size: 10px; color: #475569; }
      .foot { margin-top: 10px; font-size: 10.5px; font-weight: 600; }
    `,
    html,
  });
}

/**
 * Generates a crisp 2x Retina Payment Receipt PNG (ready to send to customer on Telegram/Messenger).
 */
export async function shareOrDownloadMartPaymentReceiptImage({
  customerName,
  paidUsd,
  remainingUsd,
  method,
  phone,
  khqrConfig,
} = {}) {
  if (typeof document === "undefined") return { shared: false, downloaded: false };
  await waitForDocumentFonts();

  const rate = getRuntimeExchangeRate();
  const todayKey = toCambodiaDateKey(new Date());
  const methodKm = method === "bank" ? "ABA KHQR / ធនាគារ" : "សាច់ប្រាក់";
  const rem = round2(Math.max(0, Number(remainingUsd || 0)));
  const isSettled = rem <= 0.009;

  const qrAsset = !isSettled
    ? await buildMartQrCanvas(khqrConfig, {
        amountUsd: rem,
        billNumber: `PAY-${todayKey.replace(/-/g, "")}`,
        customerName,
      })
    : null;

  const W = 580;
  const PAD = 32;
  const H = qrAsset ? 710 : 500;

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Header
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, 112);
  ctx.fillStyle = "#10b981";
  ctx.fillRect(0, 112, W, 6);

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = '800 22px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`${SHOP_NAME_KM} — ${SHOP_NAME_EN}`, W / 2, 42);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = '600 13.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`${SHOP_ADDRESS} • ${SHOP_PHONE}`, W / 2, 68);
  ctx.fillStyle = "#34d399";
  ctx.font = '800 15.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("បង្កាន់ដៃទទួលប្រាក់សងបំណុល", W / 2, 96);

  // Paid Badge
  let y = 138;
  ctx.fillStyle = "#ecfdf5";
  ctx.strokeStyle = "#a7f3d0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 92, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#047857";
  ctx.font = '700 13px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(isSettled ? "ទូទាត់បំណុលដាច់ ១០០%" : "បានទទួលប្រាក់សងបំណុល", W / 2, y + 28);
  ctx.fillStyle = "#065f46";
  ctx.font = "900 32px system-ui, sans-serif";
  ctx.fillText(fmt(paidUsd), W / 2, y + 64);
  ctx.fillStyle = "#047857";
  ctx.font = '700 13.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(fmtKHR(paidUsd, rate), W / 2, y + 84);

  // Details Card
  y += 114;
  ctx.textAlign = "left";
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#e2e8f0";
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 168, 14);
  ctx.fill();
  ctx.stroke();

  const drawDetail = (lbl, val, rowY, valColor = "#0f172a", bold = false) => {
    ctx.fillStyle = "#64748b";
    ctx.font = '600 13.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(lbl, PAD + 18, rowY);
    ctx.textAlign = "right";
    ctx.fillStyle = valColor;
    ctx.font = `${bold ? "800 16px" : "700 14px"} "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif`;
    ctx.fillText(val, W - PAD - 18, rowY);
    ctx.textAlign = "left";
  };

  drawDetail("អតិថិជន", `${customerName || "-"}${phone ? ` (${phone})` : ""}`, y + 32, "#0f172a", true);
  drawDetail("កាលបរិច្ឆេទ", formatMartKhmerDate(new Date().toISOString(), true), y + 66);
  drawDetail("វិធីបង់ប្រាក់", methodKm, y + 100, "#1d4ed8");
  drawDetail(
    "នៅជំពាក់សល់",
    isSettled ? "ទូទាត់ដាច់ ($0.00)" : `${fmt(rem)} (${fmtKHR(rem, rate)})`,
    y + 142,
    isSettled ? "#059669" : "#dc2626",
    true,
  );

  // Optional KHQR if customer still has remaining balance
  if (qrAsset) {
    y += 190;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#cbd5e1";
    ctx.beginPath();
    ctx.roundRect(PAD, y, W - PAD * 2, 190, 14);
    ctx.fill();
    ctx.stroke();

    // Mini KHQR card frame
    ctx.fillStyle = "#e1232e";
    ctx.beginPath();
    ctx.roundRect(PAD + 16, y + 14, 152, 22, [8, 8, 0, 0]);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 11.5px system-ui, sans-serif";
    ctx.fillText("KHQR", PAD + 16 + 76, y + 29);
    ctx.textAlign = "left";
    ctx.drawImage(qrAsset.canvas, PAD + 22, y + 38, 140, 140);

    ctx.fillStyle = "#0f172a";
    ctx.font = '800 15.5px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText("ស្កេន KHQR សងសមតុល្យសល់", PAD + 186, y + 54);
    ctx.fillStyle = "#dc2626";
    ctx.font = "900 22px system-ui, sans-serif";
    ctx.fillText(fmt(rem), PAD + 186, y + 88);
    ctx.fillStyle = "#475569";
    ctx.font = '600 13px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(fmtKHR(rem, rate), PAD + 186, y + 112);
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 13px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(qrAsset.merchantName || SHOP_NAME_EN, PAD + 186, y + 142);
    ctx.fillStyle = "#64748b";
    ctx.font = '600 12px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(qrAsset.subtitle || "Bakong KHQR", PAD + 186, y + 164);
  }

  ctx.textAlign = "center";
  ctx.fillStyle = "#64748b";
  ctx.font = '600 13px "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`សូមអរគុណដែលតែងតែគាំទ្រ ${SHOP_NAME_KM}!`, W / 2, H - 24);
  ctx.textAlign = "left";

  const safeCust =
    String(customerName || "customer")
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .slice(0, 24) || "customer";
  const fileName = `sophea-mart-payment-receipt-${safeCust}-${todayKey}.png`;

  return shareOrDownloadCanvasPng(
    canvas,
    fileName,
    `${SHOP_NAME_KM} — បង្កាន់ដៃទទួលប្រាក់ ${customerName || ""}`,
  );
}
