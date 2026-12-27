import { fmt } from "../../../../shared/utils/currency.js";
import { buildDynamicKhqr } from "../../../../shared/utils/khqr.js";
import { computeAccruedCreditInterest, extractDepotCreditMeta, formatDepotDisplayName, formatDepotUnitLabel, round2 } from "../depot.js";
import { clampPrintFontScale, loadLocalDepotSettings } from "../depotSettings.js";

export const KM_MONTHS = [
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

export function formatKhmerDateTime(dateInput, includeTime = true) {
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

export function khName(raw) {
  return formatDepotDisplayName(raw, true);
}

export function khUnit(raw) {
  return formatDepotUnitLabel(raw, true);
}

export function formatKhmerInterestRule(meta = {}) {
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

export function resolveOrderInterestInfo(order, opts = {}) {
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
          gracePeriodDays: meta.gracePeriodDays,
        })
      : 0;
  return {
    accruedInterestUsd: accrued,
    interestRuleLabel: formatKhmerInterestRule(meta),
    dueDate: meta.dueDate || String(opts.dueDate || ""),
  };
}

export const escTg = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export function resolvePrintFontScale(overrideSettings = null, overrideScale = null) {
  if (overrideScale !== null && overrideScale !== undefined && overrideScale !== "") {
    return clampPrintFontScale(overrideScale, 1.0);
  }
  const s = overrideSettings || loadLocalDepotSettings();
  return clampPrintFontScale(s?.print_font_scale, 1.0);
}

export function buildDepotDocCss(fontScale = 1.0) {
  const s = clampPrintFontScale(fontScale, 1.0);
  const px = (base) => `${Math.round(base * s * 10) / 10}px`;
  const padY = Math.round(5.5 * Math.min(1.18, s) * 10) / 10;
  const padX = Math.round(6 * Math.min(1.12, s) * 10) / 10;
  const totalsWidth = s >= 1.25 ? "310px" : s >= 1.1 ? "285px" : "255px";

  return `
  .doc { width: 100%; max-width: 196mm; margin: 0 auto; padding: ${s >= 1.2 ? "5mm" : "6mm"}; color: #0f172a; font-size: ${px(12)}; line-height: 1.48; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; gap: 12px; }
  .brand { font-size: ${px(18)}; font-weight: 800; letter-spacing: 0.02em; }
  .sub { font-size: ${px(11)}; color: #334155; }
  .doc-title { font-size: ${px(15.5)}; font-weight: 800; text-align: right; color: #0f172a; }
  .doc-code { font-family: ui-monospace, monospace; font-size: ${px(12)}; font-weight: 700; text-align: right; }
  .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 10px; padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; font-size: ${px(11.5)}; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: ${px(11.5)}; }
  th, td { border: 1px solid #94a3b8; padding: ${padY}px ${padX}px; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; font-weight: 700; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .center { text-align: center; }
  .check-box { display: inline-block; width: 13px; height: 13px; border: 1.5px solid #0f172a; border-radius: 2px; vertical-align: middle; }
  .totals { margin-top: 10px; margin-left: auto; width: ${totalsWidth}; max-width: 100%; font-size: ${px(12)}; }
  .t-row { display: flex; justify-content: space-between; gap: 10px; padding: 3px 0; }
  .t-row.bold { font-weight: 800; font-size: ${px(14)}; border-top: 1.5px solid #0f172a; padding-top: 5px; margin-top: 3px; }
  .t-row.due { font-weight: 800; font-size: ${px(13)}; color: #b91c1c; border-top: 1px dashed #94a3b8; padding-top: 4px; margin-top: 3px; }
  .note-box { margin-top: 10px; padding: 6px 8px; border: 1px dashed #94a3b8; border-radius: 4px; font-size: ${px(11)}; color: #334155; }
  .sigs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-top: 24px; text-align: center; font-size: ${px(11)}; }
  .sig-line { border-top: 1.2px solid #1e293b; margin-top: 56px; padding-top: 5px; font-weight: 600; }
  .foot-note { margin-top: 14px; text-align: center; font-size: ${px(10.5)}; color: #475569; }
`;
}

export const BASE_DOC_CSS = buildDepotDocCss(1.0);

export function getHeaderInfo(overrideSettings) {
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
    fontScale: resolvePrintFontScale(s),
  };
}

export async function buildQrCanvasForInvoice(khqrCfg, { amountUsd, billNumber, customerName, depotPhone }) {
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
    merchantName: khqrCfg.merchant_name || "ASYA KRI",
    merchantCity: khqrCfg.merchant_city || "Phnom Penh",
    merchantID: khqrCfg.merchant_id || "",
    accountInformation: khqrCfg.account_information || "",
    usdAccountInformation: khqrCfg.usd_account_information || "",
    khrAccountInformation: khqrCfg.khr_account_information || "",
    acquiringBank: khqrCfg.acquiring_bank || "",
    rawKhqrString: khqrCfg.raw_khqr_string || "",
    qrMode: khqrCfg.qr_mode || "",
    amount: amountUsd,
    currency: "USD",
    billNumber: billNumber || "",
    storeLabel: khqrCfg.store_label || "Sokleang Depot",
    mobileNumber: String(depotPhone || "012239140").replace(/\D/g, ""),
    purposeOfTransaction: "Sokleang Depot",
    expirationMinutes: 10080, // 7 days validity for shared PNG invoices & credit statements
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
