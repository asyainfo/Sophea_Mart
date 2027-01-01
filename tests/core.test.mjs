import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

import { fmt, fmtKHR, USD_TO_KHR, computeBillTotals } from "../src/shared/utils/currency.js";
import {
  buildDynamicKhqr,
  getCustomerKhqrPresentation,
  parseKhqrString,
} from "../src/shared/utils/khqr.js";
import {
  extractStorageObjectPath,
  findOrphanedStorageFiles,
} from "../src/shared/utils/storageAudit.js";
import {
  normalizeImageUrl,
  normalizeTagList,
  normalizeTagText,
  formatProductPayloadForDb,
  extractMartCreditPhone,
  stripMartCreditMeta,
  composeMartCreditDesc,
  getMartCreditOverdueInfo,
  groupMartCreditsByCustomer,
  getStockHealth,
  getProfitMetrics,
  getExpiryHealth,
  extractLinkedOrderId,
  computeClearancePrice,
  extractClearanceDiscount,
  stripClearanceMeta,
  attachClearanceMeta,
  reconcileClearanceDescription,
  computeMartExpiryAndSlowMovers,
  computeMartBulkPriceUpdates,
  formatCambodiaDateTime,
} from "../src/features/mart/utils/product.js";
import {
  getBackupReminderStatus,
  buildCombinedBackupPayload,
  inspectBackupJsonText,
  findArchivableOldRecords,
} from "../src/shared/utils/backupPrefs.js";
import {
  validateImageFile,
  sanitizeText,
  sanitizeCsvCell,
  downloadBlobFile,
} from "../src/shared/utils/security.js";
import {
  PRODUCT_CATEGORIES,
  getCategoryLabel,
  getCategorySearchString,
} from "../src/features/mart/data/categories.js";
import {
  escapePrintHtml,
  rgbaToEscPosRaster,
} from "../src/shared/utils/thermalPrinter.js";
import {
  getDepotTierUnitPrice,
  getMaterialSaleOptions,
  computeDepotLineItem,
  computeDepotOrderTotals,
  applyDeliveryTripToOrderItems,
  computeContractorAccountSummary,
  lookupDeliveryZoneFee,
  computeWeightedAverageCost,
  generateDepotDocId,
  DEFAULT_PREY_VENG_ZONE_FEES,
  computeDepotExpenseTotals,
  buildRepeatOrderItems,
  createCustomDepotLineItem,
  allocateFifoPayment,
  computeDepotAnalytics,
  computeDepotReturnPlan,
  isDepotRefundPayment,
  isDepotInterestPaymentNote,
  getSignedDepotPaymentAmount,
  isLegacyCreditOrder,
  extractDepotCreditMeta,
  CREDIT_AGING_BUCKETS,
  getCreditAgingBucket,
  formatDebtAgeHuman,
  computeAccruedCreditInterest,
  computeCreditRepaymentPlan,
  formatDepotDisplayName,
  formatDepotQtyWithUnit,
  formatDepotUnitLabel,
  guessDepotCategoryFromName,
  parseDepotNumber,
  reconcileBookingPackingState,
  buildDepotCreditBook,
  computeCreditBookMonthlyCollections,
  roundPriceStep,
  computeBulkMaterialPriceUpdates,
  buildSupplierPayablesBook,
  allocateSupplierFifoPayment,
  buildDriverCodSummary,
  computeDepotShiftDrawerSummary,
  computeCombinedOwnerSummary,
  DEFAULT_DEPOT_BUNDLES,
  DEPOT_DAMAGE_REASONS,
  buildContractorPriceMemory,
  lookupContractorRememberedPrice,
  resolveDepotBundleItems,
  computeDepotWriteOffPlan,
  DEPOT_BOOKING_TIME_SLOTS,
  isDepotBookingOrder,
  isActiveDepotBooking,
  stripDepotBookingMeta,
  appendDepotOrderNote,
  extractDepotBookingMeta,
  composeDepotBookingNotes,
  computeReservedStockByMaterial,
  getDepotBookingUrgency,
  getDepotBookingExpiryInfo,
  buildDepotBookingSummary,
  computeBookingDemandByMaterial,
} from "../src/features/depot/utils/depot.js";
import {
  formatDepotBookingDepositText,
  formatDepotBookingReadyNotifyText,
  formatDepotDailyBookingsDigestTelegram,
  formatDepotBookingDemandTelegram,
  formatDepotBookingDemandPlainText,
} from "../src/features/depot/utils/printer/bookings.js";
import {
  DEPOT_CATEGORIES,
  DEPOT_BASE_UNITS,
  DEPOT_CATEGORY_PRESETS,
  getDepotCategoryLabel,
  KH_WEIGHT_SECTION_TEMPLATE,
  DEPOT_QUICK_SECTION_TEMPLATES,
} from "../src/features/depot/data/depotCategories.js";
import { DEPOT_STARTER_CATALOG } from "../src/features/depot/data/depotStarterCatalog.js";
import {
  DEFAULT_DEPOT_SETTINGS,
  normalizeDepotSettings,
  getEffectiveDepotKhqrConfig,
  sanitizeInvoicePrefix,
} from "../src/features/depot/utils/depotSettings.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);

function readDepotPrinterBundle() {
  const dir = path.join(ROOT, "src/features/depot/utils/printer");
  const files = [
    "common.js",
    "posReceipts.js",
    "invoices.js",
    "bookings.js",
    "creditBook.js",
    "reportsAndCatalog.js",
  ];
  return files.map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n\n");
}

function offsetIsoDate(daysFromToday) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + daysFromToday);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test("currency helpers format USD and round KHR to nearest 100", () => {
  assert.equal(USD_TO_KHR, 4000);
  assert.equal(fmt(12.5), "$12.50");
  assert.equal(fmt("not-a-number"), "$0.00");
  assert.equal(fmtKHR(1), "៛4,000");
  assert.equal(fmtKHR(1.26, 4000), "៛5,000"); // 5040 -> 5000
  assert.equal(fmtKHR(1.27, 4000), "៛5,100"); // 5080 -> 5100
});

test("normalizeImageUrl blocks XSS protocols and keeps safe image paths", () => {
  assert.equal(normalizeImageUrl("javascript:alert(1)"), "");
  assert.equal(normalizeImageUrl("  JAVASCRIPT:alert(1) "), "");
  assert.equal(normalizeImageUrl("data:text/html,<script>alert(1)</script>"), "");
  assert.equal(normalizeImageUrl("vbscript:msgbox(1)"), "");
  assert.equal(
    normalizeImageUrl("https://cdn.example.com/item.webp"),
    "https://cdn.example.com/item.webp",
  );
  assert.equal(normalizeImageUrl("uploads/drink.png"), "/uploads/drink.png");
  assert.equal(normalizeImageUrl({ image_url: "/img/a.webp" }), "/img/a.webp");
});

test("tag normalization handles arrays, comma strings, and nulls", () => {
  assert.deepEqual(normalizeTagList("330ml, Cold , "), ["330ml", "Cold"]);
  assert.deepEqual(normalizeTagList(["500ml", "  New"]), ["500ml", "New"]);
  assert.equal(normalizeTagText(["S", "M", "L"]), "S, M, L");
});

test("getStockHealth accurately classifies hidden, out, low, and healthy", () => {
  assert.equal(getStockHealth({ stock: 20, in_stock: false }).status, "hidden");
  assert.equal(getStockHealth({ stock: 0, in_stock: true }).status, "out");
  assert.equal(getStockHealth({ stock: 4, in_stock: true }).status, "low");
  assert.equal(getStockHealth({ stock: 5, in_stock: true }).status, "healthy");
});

test("getProfitMetrics computes gross profit, margin %, and loss flags", () => {
  assert.equal(getProfitMetrics(5, null).hasCost, false);
  const profitable = getProfitMetrics(10, 7.5);
  assert.equal(profitable.hasCost, true);
  assert.equal(profitable.profit, 2.5);
  assert.equal(profitable.marginPct, 25);
  assert.equal(profitable.isLoss, false);

  const loss = getProfitMetrics(4, 5);
  assert.equal(loss.profit, -1);
  assert.equal(loss.isLoss, true);
});

test("getExpiryHealth classifies expired, expiring soon (<=30d), and ok", () => {
  assert.equal(getExpiryHealth("").status, "none");
  assert.equal(getExpiryHealth(offsetIsoDate(-1)).status, "expired");
  assert.equal(getExpiryHealth(offsetIsoDate(15)).status, "soon");
  assert.equal(getExpiryHealth(offsetIsoDate(60)).status, "ok");
});

test("security helpers enforce MIME/size limits and neutralize CSV formula injection", () => {
  assert.equal(
    validateImageFile({ type: "image/webp", size: 500_000 }).valid,
    true,
  );
  assert.equal(
    validateImageFile({ type: "image/svg+xml", size: 1000 }).valid,
    false,
  );
  assert.equal(
    validateImageFile({ type: "image/png", size: 11 * 1024 * 1024 }).valid,
    false,
  );

  assert.equal(sanitizeCsvCell("=cmd|'/C calc'!A0"), `"'=cmd|'/C calc'!A0"`);
  assert.equal(sanitizeCsvCell("+855123"), `"'+855123"`);
  assert.equal(sanitizeCsvCell('Pepsi "Max"'), `"Pepsi ""Max"""`);
  assert.equal(sanitizeText("  hi\u0007there  "), "hithere");
});

test("bilingual categories map DB values to EN and KM cleanly", () => {
  assert.equal(PRODUCT_CATEGORIES.length, 31);
  assert.equal(getCategoryLabel("ភេសជ្ជៈ", "en"), "Beverages");
  assert.equal(getCategoryLabel("ភេសជ្ជៈ", "km"), "ភេសជ្ជៈ");
  assert.ok(getCategorySearchString("ការ៉េម").includes("ice cream"));
});

test("locale files, Vercel security headers, and PWA assets are valid and aligned", () => {
  const en = JSON.parse(
    fs.readFileSync(path.join(ROOT, "src/locales/en.json"), "utf8"),
  );
  const km = JSON.parse(
    fs.readFileSync(path.join(ROOT, "src/locales/km.json"), "utf8"),
  );
  const vercel = JSON.parse(
    fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"),
  );

  const flattenKeys = (obj, prefix = "") =>
    Object.entries(obj).flatMap(([k, v]) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? flattenKeys(v, `${prefix}${k}.`)
        : [`${prefix}${k}`],
    );
  assert.deepEqual(flattenKeys(en).sort(), flattenKeys(km).sort());

  const cspHeader = vercel.headers
    .flatMap((h) => h.headers)
    .find((hdr) => hdr.key === "Content-Security-Policy");
  assert.ok(cspHeader?.value.includes("script-src 'self'"));
  assert.equal(cspHeader?.value.includes("script-src 'self' 'unsafe-inline'"), false);
  assert.ok(Array.isArray(vercel.crons) && vercel.crons[0]?.path === "/api/daily-report");

  for (const logo of ["Logo Light.png", "Logo Dark.jpeg"]) {
    assert.equal(
      fs.existsSync(path.join(ROOT, "public", logo)),
      true,
      `Missing public/${logo}`,
    );
  }
  assert.equal(
    fs.existsSync(path.join(ROOT, "public/sw.js")),
    true,
    "Missing public/sw.js",
  );

  // Guard against broken /public/ prefixes or deleted legacy text-logo filenames
  const logoFilesToCheck = [
    "index.html",
    "public/manifest.json",
    "public/manifest-dark.json",
    "public/sw.js",
    "public/theme-init.js",
    "src/shared/context/ThemeContext.jsx",
    "src/shared/components/ui/BrandLogo.jsx",
  ];
  for (const rel of logoFilesToCheck) {
    const txt = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.equal(txt.includes("/public/"), false, `Invalid /public/ URL in ${rel}`);
    assert.equal(txt.includes("Sophea Mart.png"), false, `Deleted logo referenced in ${rel}`);
    assert.equal(txt.includes("Sophea Mart no1.png"), false, `Deleted logo referenced in ${rel}`);
    assert.equal(txt.includes("Dark Mart.jpeg"), false, `Deleted logo referenced in ${rel}`);
  }

  // Verify exact PNG PWA icons exist & dark/light manifests reference them cleanly
  for (const iconRel of [
    "public/icons/apple-touch-icon-light.png",
    "public/icons/apple-touch-icon-dark.png",
    "public/icons/icon-light-192.png",
    "public/icons/icon-light-512.png",
    "public/icons/icon-dark-192.png",
    "public/icons/icon-dark-512.png",
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, iconRel)), true, `Missing ${iconRel}`);
  }
  const manifestDark = JSON.parse(
    fs.readFileSync(path.join(ROOT, "public/manifest-dark.json"), "utf8"),
  );
  assert.ok(
    manifestDark.icons.every((ic) => ic.src.startsWith("/icons/icon-dark-") && ic.type === "image/png"),
    "manifest-dark.json must reference dark PNG icons in /icons/",
  );
  for (const themeFile of ["public/theme-init.js", "src/shared/context/ThemeContext.jsx"]) {
    const txt = fs.readFileSync(path.join(ROOT, themeFile), "utf8");
    assert.ok(txt.includes("apple-touch-icon"), `${themeFile} must sync apple-touch-icon`);
    assert.ok(txt.includes("manifest-dark.json"), `${themeFile} must sync dark manifest`);
  }
  const themeCtx = fs.readFileSync(
    path.join(ROOT, "src/shared/context/ThemeContext.jsx"),
    "utf8",
  );
  assert.ok(
    themeCtx.includes("addEventListener") && themeCtx.includes("prefers-color-scheme: dark"),
    "ThemeContext must listen to live OS prefers-color-scheme changes",
  );

  // Ensure mobile anti-zoom 16px input guard & isolated mobile print CSS are present
  const baseCss = fs.readFileSync(path.join(ROOT, "src/style.css"), "utf8");
  assert.ok(
    baseCss.includes("font-size: 16px !important"),
    "Missing mobile 16px input anti-zoom rule in src/style.css",
  );
  assert.ok(
    baseCss.includes("sophea-printing-isolated"),
    "Missing isolated mobile print rule in src/style.css",
  );
  const thermalSrc = fs.readFileSync(
    path.join(ROOT, "src/shared/utils/thermalPrinter.js"),
    "utf8",
  );
  assert.ok(
    thermalSrc.includes("printHtmlSynchronousTopLevel") &&
      thermalSrc.includes("shareOrDownloadReceiptImage"),
    "thermalPrinter must expose mobile synchronous print & PNG share helpers",
  );
});

test("dynamic KHQR generator produces valid EMVCo CRC-16 payloads verified by bakong-khqr", () => {
  const { BakongKHQR } = require("bakong-khqr");

  const usdRes = buildDynamicKhqr({
    bakongAccountID: "sophea@aba",
    accountType: "individual",
    merchantName: "SOPHEA MART",
    merchantCity: "Phnom Penh",
    amount: 12.5,
    currency: "USD",
    billNumber: "POS-123456",
  });
  assert.equal(usdRes.error, null);
  assert.equal(BakongKHQR.verify(usdRes.qr).isValid, true);
  const decodedUsd = BakongKHQR.decode(usdRes.qr).data;
  assert.equal(decodedUsd.bakongAccountID, "sophea@aba");
  assert.equal(decodedUsd.transactionAmount, "12.50");
  assert.equal(decodedUsd.transactionCurrency, "840");

  const khrRes = buildDynamicKhqr({
    bakongAccountID: "sophea@aclb",
    accountType: "merchant",
    merchantName: "SOPHEA MART",
    merchantCity: "Phnom Penh",
    merchantID: "123456",
    acquiringBank: "ABA Bank",
    amount: 20000,
    currency: "KHR",
  });
  assert.equal(khrRes.error, null);
  assert.equal(BakongKHQR.verify(khrRes.qr).isValid, true);
  const decodedKhr = BakongKHQR.decode(khrRes.qr).data;
  assert.equal(decodedKhr.transactionCurrency, "116");
  assert.equal(decodedKhr.transactionAmount, "20000");

  const badRes = buildDynamicKhqr({ bakongAccountID: "invalid-id" });
  assert.equal(badRes.qr, "");
  assert.ok(badRes.error);

  const parsedMerchant = parseKhqrString(khrRes.qr);
  assert.equal(parsedMerchant.error, null);
  assert.equal(parsedMerchant.data.bakong_account_id, "sophea@aclb");
  assert.equal(parsedMerchant.data.account_type, "merchant");
  assert.equal(parsedMerchant.data.merchant_id, "123456");
  assert.equal(parsedMerchant.data.acquiring_bank, "ABA Bank");
  assert.equal(parsedMerchant.data.merchant_name, "SOPHEA MART");
});

test("serverless endpoints enforce HTTP method and Bearer auth checks", async () => {
  const sendTelegram = require("../api/send-telegram.js");
  const dailyReport = require("../api/daily-report.js");
  const khqrStatus = require("../api/khqr-status.js");

  const resMethod = createMockRes();
  await sendTelegram({ method: "GET", headers: {} }, resMethod);
  assert.equal(resMethod.statusCode, 405);

  const resNoAuth = createMockRes();
  await sendTelegram({ method: "POST", headers: {}, body: { checkOnly: true } }, resNoAuth);
  assert.equal(resNoAuth.statusCode, 401);

  const resKhqrMethod = createMockRes();
  await khqrStatus({ method: "GET", headers: {} }, resKhqrMethod);
  assert.equal(resKhqrMethod.statusCode, 405);

  const resKhqrNoAuth = createMockRes();
  await khqrStatus({ method: "POST", headers: {} }, resKhqrNoAuth);
  assert.equal(resKhqrNoAuth.statusCode, 401);

  const md5 = khqrStatus.computeKhqrMd5("000201010212");
  assert.match(md5, /^[a-f0-9]{32}$/);

  const resDailyMethod = createMockRes();
  await dailyReport({ method: "DELETE", headers: {} }, resDailyMethod);
  assert.equal(resDailyMethod.statusCode, 405);

  const prevEnv = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
    TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID,
  };
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "dummy-anon-key";
  process.env.TELEGRAM_BOT_TOKEN = "dummy-bot";
  process.env.TELEGRAM_CHAT_ID = "dummy-chat";
  try {
    const resDailyNoAuth = createMockRes();
    await dailyReport({ method: "POST", headers: {} }, resDailyNoAuth);
    assert.equal(resDailyNoAuth.statusCode, 401);
  } finally {
    Object.entries(prevEnv).forEach(([k, v]) => {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    });
  }
});

test("client src folder never references secret VITE_TELEGRAM env vars", () => {
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|jsx|ts|tsx)$/.test(entry.name)) {
        const text = fs.readFileSync(full, "utf8");
        assert.equal(
          text.includes("VITE_TELEGRAM"),
          false,
          `Found VITE_TELEGRAM in ${full}`,
        );
      }
    }
  };
  walk(path.join(ROOT, "src"));
});

test("computeBillTotals calculates retail, discounts, KHR rounding & exact Riel tender accurately", () => {
  const pctBill = computeBillTotals({
    items: [
      { price: 2.5, qty: 2 },
      { price: 1.25, qty: 1 },
    ],
    discountType: "pct",
    discountValue: 10,
    exchangeRate: 4000,
    tenderedUsd: 10,
  });
  assert.equal(pctBill.totalItems, 3);
  assert.equal(pctBill.subtotalUsd, 6.25);
  assert.equal(pctBill.discountUsd, 0.63);
  assert.equal(pctBill.totalUsd, 5.62);
  assert.equal(pctBill.totalKhr, 22500);
  assert.equal(pctBill.changeUsd, 4.38);
  assert.equal(pctBill.isEnoughCash, true);

  // Paying exact displayed rounded KHR at 4100 rate ($1.01 -> 4100៛) must pass!
  const exactRielBill = computeBillTotals({
    items: [{ price: 1.01, qty: 1 }],
    exchangeRate: 4100,
    tenderedUsd: 0,
    tenderedKhr: 4100,
  });
  assert.equal(exactRielBill.totalKhr, 4100);
  assert.equal(exactRielBill.isEnoughCash, true);
  assert.equal(exactRielBill.changeUsd, 0);
  assert.equal(exactRielBill.changeKhr, 0);

  // Insufficient cash blocks checkout
  const shortBill = computeBillTotals({
    items: [{ price: 5.0, qty: 1 }],
    exchangeRate: 4000,
    tenderedUsd: 3,
  });
  assert.equal(shortBill.isEnoughCash, false);

  // Mixed USD + KHR tender matching rounded Riel total ($1.26 -> 5,000៛ paid with $1 + 1,000៛)
  const mixedTenderBill = computeBillTotals({
    items: [{ price: 1.26, qty: 1 }],
    exchangeRate: 4000,
    tenderedUsd: 1,
    tenderedKhr: 1000,
  });
  assert.equal(mixedTenderBill.totalKhr, 5000);
  assert.equal(mixedTenderBill.isEnoughCash, true);
  assert.equal(mixedTenderBill.changeUsd, 0);
  assert.equal(mixedTenderBill.changeKhr, 0);

  // Riel remainder rollover prevents "$1.00 + 4,000៛" display when rounding hits $1.00
  const rolloverBill = computeBillTotals({
    items: [{ price: 3.01, qty: 1 }],
    exchangeRate: 4000,
    tenderedUsd: 5,
  });
  assert.equal(rolloverBill.changeUsd, 1.99);
  assert.equal(rolloverBill.wholeUsdChange, 2);
  assert.equal(rolloverBill.remainderKhrChange, 0);
});

test("extractLinkedOrderId finds linked POS order codes in customer credit descriptions", () => {
  assert.equal(
    extractLinkedOrderId("2× Angkor Beer 330ml, 1× Water [POS-1234567]"),
    "POS-1234567",
  );
  assert.equal(
    extractLinkedOrderId("1× Milk [POS-K9X4M2A8]"),
    "POS-K9X4M2A8",
  );
  assert.equal(
    extractLinkedOrderId("[Partial Pay] (KHQR) 1× Rice 5kg [POS-998811]"),
    "POS-998811",
  );
  assert.equal(extractLinkedOrderId("2× Rice 5kg (Walk-in)"), null);
  assert.equal(extractLinkedOrderId(null), null);
});

test("V1.0.0 version labels are consistently updated across UI locales & metadata", () => {
  const en = JSON.parse(fs.readFileSync(path.join(ROOT, "src/locales/en.json"), "utf8"));
  const km = JSON.parse(fs.readFileSync(path.join(ROOT, "src/locales/km.json"), "utf8"));
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "public/manifest.json"), "utf8"));

  assert.equal(en.nav.portal_tag, "V1.0.0");
  assert.equal(km.nav.portal_tag, "V1.0.0");
  assert.ok(en.admin_login.badge.includes("V1.0.0"));
  assert.ok(km.admin_login.badge.includes("V1.0.0"));
  assert.ok(html.includes("V1.0.0"));
  assert.ok(manifest.description.includes("V1.0.0"));
});

test("storageAudit safely detects unused Storage images without touching referenced assets", () => {
  const pathA = extractStorageObjectPath(
    "https://demo.supabase.co/storage/v1/object/public/product-images/drinks%2Fcoke.webp?t=123",
    "product-images",
  );
  assert.equal(pathA, "drinks/coke.webp");

  const audit = findOrphanedStorageFiles({
    bucketFiles: {
      "product-images": [
        { path: "drinks/coke.webp", sizeBytes: 15000 },
        { path: "old-removed.webp", sizeBytes: 42000 },
        { path: ".emptyFolderPlaceholder", sizeBytes: 0 },
      ],
      gifts: [
        { path: "active-gift.webp", sizeBytes: 8000 },
        { path: "unused-gift.webp", sizeBytes: 18000 },
      ],
      credit_images: [{ path: "receipt-1.webp", sizeBytes: 12000 }],
    },
    referencedUrls: [
      "https://demo.supabase.co/storage/v1/object/public/product-images/drinks/coke.webp",
      "https://demo.supabase.co/storage/v1/object/public/gifts/active-gift.webp",
      "https://demo.supabase.co/storage/v1/object/public/credit_images/receipt-1.webp",
    ],
  });

  assert.equal(audit.totalScanned, 5);
  assert.equal(audit.totalOrphanBytes, 60000);
  assert.deepEqual(
    audit.orphaned.map((o) => `${o.bucket}:${o.path}`),
    ["product-images:old-removed.webp", "gifts:unused-gift.webp"],
  );
});

test("thermalPrinter escapes HTML safely and encodes 1-bit ESC/POS GS v 0 raster bands", () => {
  assert.equal(
    escapePrintHtml('<script>"test" & \'1\'</script>'),
    "&lt;script&gt;&quot;test&quot; &amp; &#39;1&#39;&lt;/script&gt;",
  );

  // 8x2 pixels: row 0 = alternating black/white (10101010 = 0xAA), row 1 = all white (0x00)
  const pixels = new Uint8ClampedArray(8 * 2 * 4);
  for (let x = 0; x < 8; x += 1) {
    const black = x % 2 === 0 ? 0 : 255;
    pixels[x * 4] = black;
    pixels[x * 4 + 1] = black;
    pixels[x * 4 + 2] = black;
    pixels[x * 4 + 3] = 255;

    const r1 = (8 + x) * 4;
    pixels[r1] = 255;
    pixels[r1 + 1] = 255;
    pixels[r1 + 2] = 255;
    pixels[r1 + 3] = 255;
  }

  const esc = rgbaToEscPosRaster({
    data: pixels,
    width: 8,
    height: 2,
    feedLines: 3,
    cutPaper: true,
  });

  // Header ESC @ (2) + GS v 0 header (8) + 2 rows * 1 byte + feed (3) + cut (4) = 19 bytes
  assert.equal(esc.length, 19);
  assert.deepEqual(Array.from(esc.slice(0, 2)), [0x1b, 0x40]);
  assert.deepEqual(Array.from(esc.slice(2, 10)), [0x1d, 0x76, 0x30, 0x00, 1, 0, 2, 0]);
  assert.equal(esc[10], 0b10101010);
  assert.equal(esc[11], 0);
  assert.deepEqual(Array.from(esc.slice(12)), [0x1b, 0x64, 3, 0x1d, 0x56, 0x42, 0x00]);
});

test("Khmer spelling, promo removal, and Khmer Telegram templates stay clean", () => {
  const printerSrc = fs.readFileSync(
    path.join(ROOT, "src/shared/utils/thermalPrinter.js"),
    "utf8",
  );
  assert.ok(printerSrc.includes("សូមអរគុណ!"), "Receipt footer must spell សូមអរគុណ!");
  assert.equal(printerSrc.includes("សូមអរគុន"), false);
  assert.equal(printerSrc.includes("&#6035;"), false);
  assert.equal(printerSrc.includes("គ្រីក្រហម"), false);

  const kmRaw = fs.readFileSync(path.join(ROOT, "src/locales/km.json"), "utf8");
  assert.equal(kmRaw.includes("សូមអរគុន"), false);
  assert.equal(kmRaw.includes("ស្កែន"), false);
  assert.equal(kmRaw.includes("ត្រលប់"), false);
  assert.equal(kmRaw.includes("ទាញសាជាថ្មី"), false);
  assert.equal(kmRaw.includes("enable_promotions"), false);

  // Category DB value stays compatible while Khmer display label is properly spelled
  assert.equal(getCategoryLabel("សាប៊ូដុះខ្លួន", "km"), "សាប៊ូដុសខ្លួន");
  assert.equal(getCategoryLabel("សាប៊ូដុះខ្លួន", "en"), "Body Wash");

  // Promotions & free gifts feature removed from Settings & Dashboard
  for (const rel of [
    "src/features/mart/tabs/SettingsTab.jsx",
    "src/pages/AdminDashboard.jsx",
    "src/features/mart/services/adminApi.js",
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.equal(src.includes("enable_promotions"), false, `Leftover promo in ${rel}`);
    assert.equal(src.includes("free_gifts"), false, `Leftover free_gifts in ${rel}`);
  }

  // Telegram messages use Khmer across manual + scheduled reports
  for (const [rel, expectedKhmer] of [
    ["src/features/mart/modals/DailyClosingModal.jsx", "របាយការណ៍បិទបញ្ជីប្រចាំថ្ងៃ"],
    ["api/daily-report.js", "របាយការណ៍បិទបញ្ជីប្រចាំថ្ងៃ"],
    ["src/features/mart/modals/SupplierRestockModal.jsx", "បញ្ជីកុម្ម៉ង់ទិញស្តុក"],
    ["src/features/mart/modals/ShiftManagerModal.jsx", "របាយការណ៍បិទវេនគិតលុយ"],
    ["src/features/mart/tabs/SettingsTab.jsx", "សាកល្បងការភ្ជាប់ Telegram"],
    ["src/shared/services/telegram.js", "បច្ចុប្បន្នភាពការបញ្ជាទិញ"],
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.ok(src.includes(expectedKhmer), `Missing Khmer Telegram text in ${rel}`);
  }
});

test("Cambodian Construction Depot multi-unit pricing, partial deliveries & contractor credit logic", () => {
  assert.ok(DEPOT_CATEGORIES.length >= 17);
  assert.equal(getDepotCategoryLabel("ស៊ីម៉ង់ត៍ & កំបោរ", "en"), "Cement & Mortar");
  assert.equal(getDepotCategoryLabel("ស៊ីម៉ង់ត៍ & កំបោរ", "km"), "ស៊ីម៉ង់ត៍ & កំបោរ");

  const cement = {
    id: 101,
    name: "Camel Cement 50kg",
    base_unit: "បាវ",
    bulk_unit: "តោន",
    units_per_bulk: 20,
    cost_usd: 4.35,
    retail_price_usd: 4.85,
    contractor_price_usd: 4.65,
    wholesale_price_usd: 4.55,
    bulk_price_usd: 91,
  };

  // Tier prices + bulk ton conversion (1 Ton = 20 Bags)
  assert.equal(getDepotTierUnitPrice(cement, "retail", "base"), 4.85);
  assert.equal(getDepotTierUnitPrice(cement, "contractor", "base"), 4.65);
  assert.equal(getDepotTierUnitPrice(cement, "wholesale", "base"), 4.55);
  assert.equal(getDepotTierUnitPrice(cement, "wholesale", "bulk"), 91);
  assert.equal(getDepotTierUnitPrice(cement, "contractor", "bulk"), 93); // 4.65 * 20

  // Line item with 5 Tons (= 100 Bags) + cost-floor warning check
  const line = computeDepotLineItem({
    material: cement,
    unitMode: "bulk",
    qty: 5,
    priceTier: "contractor",
  });
  assert.equal(line.conversion, 20);
  assert.equal(line.base_qty_ordered, 100);
  assert.equal(line.line_total_usd, 465);
  assert.equal(line.is_below_cost, false);

  const lossLine = computeDepotLineItem({
    material: cement,
    unitMode: "base",
    qty: 10,
    priceTier: "contractor",
    customUnitPrice: 4.0, // below cost 4.35
  });
  assert.equal(lossLine.is_below_cost, true);

  // Order totals with delivery fee + 50% deposit + KHR rounding
  const totals = computeDepotOrderTotals({
    items: [line],
    discountUsd: 5,
    deliveryFeeUsd: 15,
    paidUsd: 200,
    exchangeRate: 4000,
  });
  assert.equal(totals.subtotalUsd, 465);
  assert.equal(totals.totalUsd, 475);
  assert.equal(totals.totalKhr, 1900000);
  assert.equal(totals.balanceDueUsd, 275);
  assert.equal(totals.grossProfitUsd, 25); // (465 - 5) - (100 * 4.35) = 25

  // Multi-trip partial deliveries: 5 Tons ordered -> Trip #1 sends 1.5 Tons (30 bags) -> Trip #2 capped at remaining 3.5 Tons (70 bags)
  const trip1 = applyDeliveryTripToOrderItems([line], { 0: 1.5 });
  assert.equal(trip1.deliveryStatus, "partial");
  assert.equal(trip1.tripItems[0].qty_sent, 1.5);
  assert.equal(trip1.tripItems[0].base_qty_sent, 30);
  assert.equal(trip1.stockDeductions[0].delta_base_qty, -30);
  assert.equal(trip1.totalRemainingAfter, 3.5);

  const trip2 = applyDeliveryTripToOrderItems(trip1.updatedItems, { 0: 10 }); // Over-request safely capped at 3.5
  assert.equal(trip2.deliveryStatus, "delivered");
  assert.equal(trip2.tripItems[0].qty_sent, 3.5);
  assert.equal(trip2.stockDeductions[0].delta_base_qty, -70);
  assert.equal(trip2.totalRemainingAfter, 0);

  // Contractor credit limit warning
  const custSummary = computeContractorAccountSummary(
    { id: 7, name: "Contractor Sok", credit_limit_usd: 250 },
    [
      {
        id: "DP-1",
        doc_type: "invoice",
        status: "confirmed",
        customer_id: 7,
        total_usd: 475,
        paid_usd: 200,
        delivery_status: "partial",
      },
    ],
  );
  assert.equal(custSummary.balanceDueUsd, 275);
  assert.equal(custSummary.isOverLimit, true);
  assert.equal(custSummary.heldDeliveryCount, 1);

  // Verify standalone Supabase migration SQL exists with RLS & atomic stock RPC
  const depotSql = fs.readFileSync(path.join(ROOT, "supabase/depot_v1.sql"), "utf8");
  assert.ok(depotSql.includes("CREATE TABLE IF NOT EXISTS public.depot_materials"));
  assert.ok(depotSql.includes("CREATE TABLE IF NOT EXISTS public.depot_deliveries"));
  assert.ok(depotSql.includes("price_sections"));
  assert.ok(depotSql.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(depotSql.includes("depot_adjust_material_stock"));

  // Custom measurement sections (e.g. Sand 1 m³, Small Truck 2.5 m³, Dump Truck 5 m³)
  const sand = {
    id: 202,
    name: "ខ្សាច់ចាក់បេតុង",
    base_unit: "ម៉ែត្រគូប",
    cost_usd: 11,
    retail_price_usd: 15,
    price_sections: [
      { id: "m3", label: "១ ម៉ែត្រគូប (1 m³)", factor: 1, retail_usd: 15, contractor_usd: 14, wholesale_usd: 13.5 },
      { id: "truck-sm", label: "១ ឡានតូច (2.5 m³)", factor: 2.5, retail_usd: 35, contractor_usd: 33, wholesale_usd: 32 },
      { id: "truck-lg", label: "១ ឡានបែន (5 m³)", factor: 5, retail_usd: 68, contractor_usd: 64, wholesale_usd: 62 },
    ],
  };
  const opts = getMaterialSaleOptions(sand);
  assert.equal(opts.length, 3);
  const truckLine = computeDepotLineItem({
    material: sand,
    sectionId: "truck-sm",
    qty: 2,
    priceTier: "contractor",
  });
  assert.equal(truckLine.sale_unit, "១ ឡានតូច (2.5 m³)");
  assert.equal(truckLine.unit_price_usd, 33);
  assert.equal(truckLine.base_qty_ordered, 5); // 2 × 2.5 m³
  assert.equal(truckLine.line_total_usd, 66);
  assert.equal(truckLine.is_below_cost, false);

  // Verify Sokleang Depot branding, phone 012 239 140, Mart/Depot Telegram tags & Prey Veng gazetteer
  const depotPrinterSrc = readDepotPrinterBundle();
  assert.ok(depotPrinterSrc.includes("សុខលាង") && depotPrinterSrc.includes("012 239 140"));
  assert.ok(depotPrinterSrc.includes("[ដេប៉ូ សុខលាង • SOKLEANG DEPOT]"));
  assert.equal(depotPrinterSrc.includes("សុភា"), false);

  const dailyApiSrc = fs.readFileSync(path.join(ROOT, "api/daily-report.js"), "utf8");
  assert.ok(dailyApiSrc.includes("[SOPHEA MART]"));
  assert.ok(dailyApiSrc.includes("[ដេប៉ូ សុខលាង • SOKLEANG DEPOT]"));

  const provinces = JSON.parse(
    fs.readFileSync(path.join(ROOT, "public/data/kh-geo/provinces.json"), "utf8"),
  );
  assert.equal(provinces.length, 25);
  const pv = provinces.find((p) => p.id === "prey_veng");
  assert.ok(pv && pv.d >= 12 && pv.cm >= 112 && pv.v >= 1100);
  const pvDistricts = JSON.parse(
    fs.readFileSync(path.join(ROOT, "public/data/kh-geo/prey_veng.json"), "utf8"),
  );
  assert.equal(pvDistricts.length, pv.d);
});

test("Sokleang Depot zone delivery fees, weighted average cost & stock-in schema", () => {
  // All 13 Prey Veng districts + other fallback exist
  assert.equal(Object.keys(DEFAULT_PREY_VENG_ZONE_FEES).length, 14);

  // Match by Prey Veng district code
  const baPhnum = lookupDeliveryZoneFee({}, { districtCode: "1401" });
  assert.equal(baPhnum.matchedKey, "1401");
  assert.equal(baPhnum.feeUsd, 10);

  // Custom store fee override takes precedence
  const customKrong = lookupDeliveryZoneFee(
    { "1410": { ...DEFAULT_PREY_VENG_ZONE_FEES["1410"], feeUsd: 7.5 } },
    { districtCode: "1410" },
  );
  assert.equal(customKrong.feeUsd, 7.5);

  // Match by Khmer address string (e.g., contractor saved address)
  const peamRo = lookupDeliveryZoneFee(
    {},
    { addressText: "ភូមិ១, ឃុំព្រែកខ្សាយ, ស្រុកពាមរក៍, ខេត្តព្រៃវែង" },
  );
  assert.equal(peamRo.matchedKey, "1407");
  assert.equal(peamRo.feeUsd, 12);

  // Fallback for other provinces
  const otherProv = lookupDeliveryZoneFee({}, { addressText: "រាជធានីភ្នំពេញ" });
  assert.equal(otherProv.matchedKey, "other");
  assert.equal(otherProv.feeUsd, 20);

  // Moving Weighted Average Cost on truckload stock-in
  assert.equal(
    computeWeightedAverageCost({
      currentStock: 100,
      currentCostUsd: 4.0,
      addedBaseQty: 100,
      newBaseUnitCostUsd: 5.0,
    }),
    4.5,
  );
  assert.equal(
    computeWeightedAverageCost({
      currentStock: 0,
      currentCostUsd: 3.5,
      addedBaseQty: 400,
      newBaseUnitCostUsd: 4.8,
    }),
    4.8,
  );
  assert.equal(
    computeWeightedAverageCost({
      currentStock: 50,
      currentCostUsd: 6.25,
      addedBaseQty: 0,
      newBaseUnitCostUsd: 9.0,
    }),
    6.25,
  );

  // Receipt document ID & SQL schema verification
  assert.ok(generateDepotDocId("receipt").startsWith("IN-"));
  const depotSql = fs.readFileSync(path.join(ROOT, "supabase/depot_v1.sql"), "utf8");
  assert.ok(depotSql.includes("CREATE TABLE IF NOT EXISTS public.depot_stock_receipts"));
  assert.ok(depotSql.includes("depot_stock_receipts_staff_select"));
  assert.ok(depotSql.includes("depot_stock_receipts_admin_delete"));
});

test("Sokleang Depot settings, dedicated KHQR, Driver Pick-List & clean workflow", () => {
  const normalized = normalizeDepotSettings({
    phone: "012 999 888",
    khqr: { bakong_account_id: "sokleang@aba", merchant_name: "SOKLEANG DEPOT" },
    drivers: [
      { id: "d1", name: "បង ធី", phone: "012 111 222", vehicle: "ឡាន 2.5T", telegram: "@thy_drv" },
      { id: "bad", name: "   " },
    ],
  });
  assert.equal(normalized.depot_name_km, DEFAULT_DEPOT_SETTINGS.depot_name_km);
  assert.equal(normalized.phone, "012 999 888");
  assert.equal(normalized.drivers.length, 1);
  assert.equal(normalized.drivers[0].telegram, "thy_drv");

  const effectiveKhqr = getEffectiveDepotKhqrConfig(normalized);
  assert.equal(effectiveKhqr.source, "depot");
  assert.equal(effectiveKhqr.bakong_account_id, "sokleang@aba");

  // Sidebar removed Deliveries & Held tab and added Depot Settings tab
  const layoutSrc = fs.readFileSync(
    path.join(ROOT, "src/shared/components/layout/AdminLayout.jsx"),
    "utf8",
  );
  assert.equal(layoutSrc.includes('id: "deliveries"'), false);
  assert.ok(layoutSrc.includes('id: "depot_settings"'));

  // Driver Pick-List & Customer Invoice PNG share exist
  const printerSrc = readDepotPrinterBundle();
  assert.ok(printerSrc.includes("shareOrDownloadDriverPickListImage"));
  assert.ok(printerSrc.includes("shareOrDownloadDepotOrderImage"));
  assert.ok(printerSrc.includes("formatDriverPickListTelegram"));
  assert.ok(printerSrc.includes("printDriverPickList"));

  // Operating expenses calculation & schema
  const expSummary = computeDepotExpenseTotals(
    [
      { category: "សាំងឡាន / ប្រេងម៉ាស៊ូត", amount_usd: 25, expense_date: "2026-12-17" },
      { category: "កម្មករលើកដាក់", amount_usd: 15, expense_date: "2026-12-17" },
      { category: "សាំងឡាន / ប្រេងម៉ាស៊ូត", amount_usd: 30, expense_date: "2026-12-16" },
    ],
    "2026-12-17",
  );
  assert.equal(expSummary.totalExpensesUsd, 70);
  assert.equal(expSummary.todayExpensesUsd, 40);
  assert.equal(expSummary.todayCount, 2);
  assert.equal(expSummary.byCategory["សាំងឡាន / ប្រេងម៉ាស៊ូត"], 55);

  const depotSql = fs.readFileSync(path.join(ROOT, "supabase/depot_v1.sql"), "utf8");
  assert.ok(depotSql.includes("CREATE TABLE IF NOT EXISTS public.depot_expenses"));
  assert.ok(depotSql.includes("depot_expenses_staff_select"));
  assert.ok(depotSql.includes("depot_expenses_admin_delete"));

  // Repeat-order refreshes live prices from current catalog while preserving qty & spec
  const repeatLines = buildRepeatOrderItems(
    [
      {
        material_id: 55,
        name: "Camel Cement",
        spec: "50kg",
        unit_mode: "base",
        qty_ordered: 10,
        unit_price_usd: 4.5, // old price
      },
      {
        material_id: 999,
        name: "Custom Deleted Item",
        qty_ordered: 2,
        unit_price_usd: 12,
      },
    ],
    [
      {
        id: 55,
        name: "Camel Cement",
        base_unit: "បាវ",
        cost_usd: 4.4,
        retail_price_usd: 5.0,
        contractor_price_usd: 4.8,
      },
    ],
    "contractor",
  );
  assert.equal(repeatLines.length, 2);
  assert.equal(repeatLines[0].unit_price_usd, 4.8);
  assert.equal(repeatLines[0].line_total_usd, 48);
  assert.equal(repeatLines[0].spec, "50kg");
  assert.equal(repeatLines[1].line_total_usd, 24);
});

test("Depot POS fractional weight pricing (1 Kham / 0.5kg / 1kg) & 12-category starter catalog", () => {
  assert.equal(KH_WEIGHT_SECTION_TEMPLATE.length, 4);

  // Every single one of the 12 categories has starter items with unique SKUs
  const coveredCats = new Set(DEPOT_STARTER_CATALOG.map((i) => i.category));
  assert.equal(coveredCats.size, DEPOT_CATEGORIES.length);
  const skus = new Set(DEPOT_STARTER_CATALOG.map((i) => i.sku));
  assert.equal(skus.size, DEPOT_STARTER_CATALOG.length);

  // Nails sold by 1 Kham (0.1kg) @ $0.25, Half Kilo (0.5kg) @ $1.00, Full Kilo (1kg) @ $1.75
  const nails7 = DEPOT_STARTER_CATALOG.find((i) => i.sku === "NL-07");
  assert.ok(nails7);

  const oneKham = computeDepotLineItem({
    material: nails7,
    sectionId: "kham1",
    qty: 1,
    priceTier: "retail",
  });
  assert.equal(oneKham.unit_price_usd, 0.25);
  assert.equal(oneKham.base_qty_ordered, 0.1);
  assert.equal(oneKham.line_total_usd, 0.25);
  assert.equal(oneKham.is_below_cost, false);

  const halfKilo = computeDepotLineItem({
    material: nails7,
    sectionId: "halfkg",
    qty: 1,
    priceTier: "retail",
  });
  assert.equal(halfKilo.unit_price_usd, 1.0);
  assert.equal(halfKilo.base_qty_ordered, 0.5);
  assert.equal(halfKilo.line_total_usd, 1.0);

  const fullKilo = computeDepotLineItem({
    material: nails7,
    sectionId: "kg1",
    qty: 2,
    priceTier: "retail",
  });
  assert.equal(fullKilo.unit_price_usd, 1.75);
  assert.equal(fullKilo.base_qty_ordered, 2);
  assert.equal(fullKilo.line_total_usd, 3.5);

  // Order total & fractional cost calculation check
  const posTotals = computeDepotOrderTotals({
    items: [oneKham, halfKilo],
    exchangeRate: 4000,
  });
  assert.equal(posTotals.totalUsd, 1.25);
  assert.equal(posTotals.totalKhr, 5000);
  // Cost = (0.1 + 0.5) * 1.30 = 0.78 -> gross profit = 1.25 - 0.78 = 0.47
  assert.equal(posTotals.totalCostUsd, 0.78);
  assert.equal(posTotals.grossProfitUsd, 0.47);

  // Depot POS nav & thermal receipt helper wired
  const layoutSrc = fs.readFileSync(
    path.join(ROOT, "src/shared/components/layout/AdminLayout.jsx"),
    "utf8",
  );
  assert.ok(layoutSrc.includes('id: "depot_pos"'));
  const printerSrc = readDepotPrinterBundle();
  assert.ok(printerSrc.includes("export function printDepotPosReceipt"));
  assert.ok(printerSrc.includes("export async function printDepotPosReceiptBluetooth"));

  // Quick Custom Item line has null material_id (skips stock deduction) & accurate line total
  const customLine = createCustomDepotLineItem({
    name: "កាត់ដែកពិសេស",
    unit: "កន្លះគីឡូ (0.5 Kg)",
    qty: 2,
    priceUsd: 1.25,
  });
  assert.equal(customLine.material_id, null);
  assert.equal(customLine.is_custom, true);
  assert.equal(customLine.line_total_usd, 2.5);

  const posSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotPosTab.jsx"),
    "utf8",
  );
  assert.ok(posSrc.includes("handleParkCart") && posSrc.includes("handleResumeHeldCart"));
  assert.ok(posSrc.includes("handlePrintBluetoothSale") && posSrc.includes("mobileView"));
});

test("Length presets (0.5m-20m), custom nearby delivery places, FIFO debt settlement, P&L analytics & POS barcode scanner", () => {
  // 1. Universal measurement templates include Length 0.5m / 1m / 2m / 5m / 10m / 20m for plumbing/pipes
  assert.ok(DEPOT_QUICK_SECTION_TEMPLATES.length);
  const lengthFactors = DEPOT_QUICK_SECTION_TEMPLATES.length.sections.map((s) => s.factor);
  assert.deepEqual(lengthFactors, [0.5, 1, 2, 5, 10, 20]);
  assert.equal(DEPOT_QUICK_SECTION_TEMPLATES.length.base_unit, "ម៉ែត្រ");
  assert.ok(DEPOT_QUICK_SECTION_TEMPLATES.weight && DEPOT_QUICK_SECTION_TEMPLATES.liquid);
  assert.ok(DEPOT_QUICK_SECTION_TEMPLATES.volume && DEPOT_QUICK_SECTION_TEMPLATES.count);

  // 2. Custom nearby commune matches BEFORE parent district & deleted districts fall back cleanly
  const customZones = {
    "cm-140201": { nameKm: "ឃុំដូនកឹង", nameEn: "Doun Koeng", feeUsd: 3 },
    "1402": { nameKm: "ស្រុកកំចាយមារ", nameEn: "Kamchay Mear", feeUsd: 15 },
    other: { nameKm: "តំបន់ផ្សេងៗ", nameEn: "Other", feeUsd: 20 },
  };
  const nearHit = lookupDeliveryZoneFee(customZones, {
    districtCode: "1402",
    addressText: "ភូមិខ្សាយផល់ហ៊ុប, ឃុំដូនកឹង, ស្រុកកំចាយមារ, ខេត្តព្រៃវែង",
  });
  assert.equal(nearHit.feeUsd, 3);
  assert.equal(nearHit.matchedKey, "cm-140201");

  // Deleted district ("1410" removed) should NOT silently match Prey Veng Krong default $5
  const deletedHit = lookupDeliveryZoneFee(customZones, {
    districtCode: "1410",
    addressText: "ក្រុងព្រៃវែង",
  });
  assert.equal(deletedHit.matchedKey, "other");
  assert.equal(deletedHit.feeUsd, 20);

  // 3. FIFO lump-sum contractor debt settlement pays oldest unpaid invoice first
  const fifo = allocateFifoPayment(
    [
      { id: "DP-NEW", created_at: "2026-12-18T10:00:00Z", total_usd: 100, paid_usd: 0 },
      { id: "DP-OLD", created_at: "2026-12-10T10:00:00Z", total_usd: 80, paid_usd: 30 },
    ],
    90,
  );
  assert.equal(fifo.appliedUsd, 90);
  assert.equal(fifo.allocations.length, 2);
  assert.equal(fifo.allocations[0].orderId, "DP-OLD");
  assert.equal(fifo.allocations[0].applyUsd, 50);
  assert.equal(fifo.allocations[0].willSettle, true);
  assert.equal(fifo.allocations[1].orderId, "DP-NEW");
  assert.equal(fifo.allocations[1].applyUsd, 40);
  assert.equal(fifo.allocations[1].remainingAfterUsd, 60);

  // 4. Period-aware Depot P&L analytics & Top Materials / Top Contractors ranking
  const an = computeDepotAnalytics({
    orders: [
      {
        id: "DP-1",
        doc_type: "invoice",
        status: "active",
        customer_id: 1,
        customer_name: "Asya",
        created_at: "2026-12-18T03:00:00Z",
        total_usd: 100,
        paid_usd: 60,
        items: [
          {
            material_id: 10,
            name: "PVC Pipe Ø27",
            base_unit: "ម៉ែត្រ",
            base_qty_ordered: 20,
            base_cost_usd: 2.5,
            line_total_usd: 100,
          },
        ],
      },
      {
        id: "DP-NOV",
        doc_type: "invoice",
        status: "active",
        customer_id: 2,
        customer_name: "Old Month",
        created_at: "2026-11-15T03:00:00Z",
        total_usd: 500,
        paid_usd: 500,
        items: [],
      },
    ],
    payments: [
      { amount_usd: 40, payment_method: "cash", created_at: "2026-12-18T03:00:00Z" },
      { amount_usd: 20, payment_method: "bank", created_at: "2026-12-18T03:05:00Z" },
    ],
    expenses: [
      { amount_usd: 80, expense_date: "2026-12-18", category: "Fuel" },
    ],
    period: "custom_month",
    selectedMonth: "2026-12",
    todayKey: "2026-12-18",
  });
  assert.equal(an.invoicesCount, 1);
  assert.equal(an.salesUsd, 100);
  assert.equal(an.costUsd, 50);
  assert.equal(an.grossProfitUsd, 50);
  assert.equal(an.grossMarginPct, 50);
  assert.equal(an.expensesUsd, 80);
  assert.equal(an.netProfitUsd, -30);
  assert.equal(an.cashUsd, 40);
  assert.equal(an.bankUsd, 20);
  assert.equal(an.topMaterials[0].name, "PVC Pipe Ø27");
  assert.equal(an.topMaterials[0].profitUsd, 50);
  assert.equal(an.topCustomers[0].name, "Asya");
  assert.equal(an.topCustomers[0].unpaidUsd, 40);

  // 5. BarcodeScanner is lazy-loaded in BOTH DepotPosTab & DepotMaterialFormModal
  const posSrc2 = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotPosTab.jsx"),
    "utf8",
  );
  const matFormSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/modals/DepotMaterialFormModal.jsx"),
    "utf8",
  );
  assert.ok(posSrc2.includes('import("../../../shared/components/scanner/BarcodeScanner")'));
  assert.ok(posSrc2.includes("handleBarcodeScanned"));
  assert.ok(matFormSrc.includes('import("../../../shared/components/scanner/BarcodeScanner")'));
  assert.ok(matFormSrc.includes("DEPOT_QUICK_SECTION_TEMPLATES"));
});

test("Material Return accounting (restock, debt credit & cash refund), Hardware Bin Barcodes & Daily Price List export", () => {
  // 1. Partial return reduces unpaid balance FIRST, then computes exact cash refund
  const order = {
    id: "DP-RET-1",
    subtotal_usd: 150,
    total_usd: 150,
    paid_usd: 100, // unpaid balance = $50
    items: [
      {
        material_id: 11,
        name: "Camel Cement 50kg",
        sale_unit: "បាវ",
        base_unit: "បាវ",
        conversion: 1,
        qty_ordered: 20,
        qty_delivered: 20,
        base_qty_ordered: 20,
        unit_price_usd: 5,
        base_cost_usd: 4.2,
        line_total_usd: 100,
      },
      {
        material_id: 22,
        name: "PVC Pipe Ø27",
        sale_unit: "៥ ម៉ែត្រ (5m)",
        base_unit: "ម៉ែត្រ",
        conversion: 5,
        qty_ordered: 5,
        qty_delivered: 5,
        base_qty_ordered: 25,
        unit_price_usd: 10,
        base_cost_usd: 1.5,
        line_total_usd: 50,
      },
    ],
  };

  // Return 10 bags cement ($50) + 2 sections of 5m pipe ($20, 10m base stock) = $70 total credit
  // Unpaid was $50 -> debtReducedUsd = $50, cashRefundUsd = $20, new total = $80, new paid = $80, new balance = $0
  const plan = computeDepotReturnPlan(order, { 0: 10, 1: 2 });
  assert.equal(plan.totalCreditUsd, 70);
  assert.equal(plan.debtReducedUsd, 50);
  assert.equal(plan.cashRefundUsd, 20);
  assert.equal(plan.nextTotalUsd, 80);
  assert.equal(plan.nextPaidUsd, 80);
  assert.equal(plan.nextBalanceDueUsd, 0);
  assert.equal(plan.isFullReturn, false);
  assert.deepEqual(plan.stockRestorations, [
    { material_id: 11, delta_base_qty: 10 },
    { material_id: 22, delta_base_qty: 10 },
  ]);

  // 1b. Sequential 2nd partial return works cleanly on the already-updated order (never double-subtracts qty_returned!)
  const orderAfterReturn1 = {
    ...order,
    items: plan.updatedItems,
    subtotal_usd: plan.nextSubtotalUsd,
    total_usd: plan.nextTotalUsd,
    paid_usd: plan.nextPaidUsd,
  };
  const plan2 = computeDepotReturnPlan(orderAfterReturn1, { 0: 4 });
  assert.equal(plan2.totalCreditUsd, 20);
  assert.equal(plan2.cashRefundUsd, 20);
  assert.equal(plan2.nextTotalUsd, 60);
  assert.equal(plan2.nextPaidUsd, 60);
  assert.equal(plan2.updatedItems[0].qty_ordered, 6);
  assert.equal(plan2.updatedItems[0].qty_returned, 14);
  assert.deepEqual(plan2.stockRestorations, [{ material_id: 11, delta_base_qty: 4 }]);

  // 1c. Positive [REFUND] payment rows satisfy Supabase CHECK (amount_usd > 0) and subtract in analytics
  const refundRow = {
    amount_usd: 20,
    payment_method: "cash",
    reference_note: "[REFUND] សងប្រាក់វិញ",
    created_at: "2026-12-21T05:00:00Z",
  };
  assert.equal(isDepotRefundPayment(refundRow), true);
  assert.equal(getSignedDepotPaymentAmount(refundRow), -20);
  const netColl = computeDepotAnalytics({
    orders: [],
    payments: [
      { amount_usd: 100, payment_method: "cash", reference_note: "Full", created_at: "2026-12-21T04:00:00Z" },
      refundRow,
    ],
    expenses: [],
    period: "today",
    todayKey: "2026-12-21",
  });
  assert.equal(netColl.collectedUsd, 80);
  assert.equal(netColl.cashUsd, 80);

  // 2. Over-return clamping never restores more than ordered qty and marks full return cleanly
  const overPlan = computeDepotReturnPlan(order, { 0: 999, 1: 999 });
  assert.equal(overPlan.totalCreditUsd, 150);
  assert.equal(overPlan.nextTotalUsd, 0);
  assert.equal(overPlan.nextPaidUsd, 0);
  assert.equal(overPlan.cashRefundUsd, 100);
  assert.equal(overPlan.isFullReturn, true);

  // 3. Depot printer uses valid printHtmlIsolated params (never stale bodyHtml) & exports Return Slip + Price List
  const printerSrc = readDepotPrinterBundle();
  assert.equal(printerSrc.includes("bodyHtml:"), false);
  assert.ok(printerSrc.includes("export function printDepotReturnSlip"));
  assert.ok(printerSrc.includes("export function printDepotPriceList"));
  assert.ok(printerSrc.includes("export async function shareOrDownloadDepotPriceListImage"));
  assert.ok(printerSrc.includes("export function formatDepotPriceListText"));

  // 4. Lazy-loaded modals wired cleanly in DepotMaterialsTab & DepotInvoicesTab
  const matTabSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotMaterialsTab.jsx"),
    "utf8",
  );
  const invTabSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotInvoicesTab.jsx"),
    "utf8",
  );
  assert.ok(matTabSrc.includes('import("../modals/DepotBarcodeLabelsModal")'));
  assert.ok(matTabSrc.includes('import("../modals/DepotPriceListModal")'));
  assert.ok(invTabSrc.includes('import("../modals/DepotReturnModal")'));

  // 5. Smooth Mart <-> Depot workspace switching: memCache init, Cmd+K scoped to mart, positive refund insert
  const wsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/DepotWorkspace.jsx"),
    "utf8",
  );
  const dashSrc = fs.readFileSync(path.join(ROOT, "src/pages/AdminDashboard.jsx"), "utf8");
  const apiSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/services/depotApi.js"), "utf8");
  assert.ok(wsSrc.includes("getDepotMemCache"));
  assert.ok(dashSrc.includes('if (workspace === "depot") setDepotPaletteSignal'));
  assert.equal(apiSrc.includes("amount_usd: -plan.cashRefundUsd"), false);
  assert.ok(apiSrc.includes("[REFUND]"));
});

test("Cambodian Multi-Year Credit Book (1-5yr+), Depot Quick Search, Stocktake, Offline POS & Daily Brief", () => {
  // 1. Multi-year aging buckets & human Khmer/English duration formatting
  assert.equal(CREDIT_AGING_BUCKETS.length, 5);
  assert.equal(getCreditAgingBucket(15).id, "0_30");
  assert.equal(getCreditAgingBucket(60).id, "31_90");
  assert.equal(getCreditAgingBucket(200).id, "3_12m");
  assert.equal(getCreditAgingBucket(500).id, "1_2y");
  assert.equal(getCreditAgingBucket(1100).id, "2_5y");
  assert.equal(formatDebtAgeHuman(800, true), "2 ឆ្នាំ 2 ខែ");
  assert.equal(formatDebtAgeHuman(800, false), "2y 2m");

  // 2. Optional agreed simple interest (default 0% interest-free!)
  assert.equal(
    computeAccruedCreditInterest({ principalUsd: 1000, daysElapsed: 730, monthlyRatePct: 0 }),
    0,
  );
  assert.equal(
    computeAccruedCreditInterest({ principalUsd: 1000, daysElapsed: 360, monthlyRatePct: 1.5 }),
    180,
  );

  // 3. Legacy paper-book detection & exclusion from current P&L sales revenue
  const legacyOrder = {
    id: "CR-20230515-0001",
    doc_type: "invoice",
    status: "confirmed",
    customer_id: 9,
    customer_name: "ពូ សុខា (មេជាង)",
    customer_phone: "012 888 999",
    site_location: "ភូមិព្រៃវែង, ស្រុកពាមរក៍",
    total_usd: 1500,
    paid_usd: 500,
    payment_method: "credit",
    delivery_status: "delivered",
    created_at: "2023-05-15T05:00:00.000Z",
    items: [
      {
        is_custom: true,
        is_legacy_credit: true,
        name: "បំណុលសៀវភៅចាស់ ២០២៣ (ដែក + ស៊ីម៉ង់ត៍)",
        qty_ordered: 1,
        unit_price_usd: 1500,
        line_total_usd: 1500,
        credit_meta: {
          dueDate: "2026-10-01",
          guarantorName: "មីង ស្រីមុំ",
          guarantorPhone: "096 555 444",
          interestRateMonthly: 1,
          repaymentNote: "សងពេលប្រមូលផលស្រូវ",
        },
      },
    ],
  };
  const recentOrder = {
    id: "DP-20261210-1002",
    doc_type: "invoice",
    status: "confirmed",
    customer_id: 9,
    customer_name: "ពូ សុខា (មេជាង)",
    customer_phone: "012 888 999",
    total_usd: 300,
    paid_usd: 100,
    payment_method: "credit",
    delivery_status: "delivered",
    created_at: "2026-12-10T05:00:00.000Z",
    items: [{ name: "ស៊ីម៉ង់ត៍", qty_ordered: 60, unit_price_usd: 5, base_cost_usd: 4.5, base_qty_ordered: 60, line_total_usd: 300 }],
  };
  const walkinOldCredit = {
    id: "CR-20250201-0003",
    doc_type: "invoice",
    status: "confirmed",
    customer_id: null,
    customer_name: "បង ដារ៉ា (ភូមិកណ្តាល)",
    customer_phone: "088 222 333",
    total_usd: 400,
    paid_usd: 0,
    payment_method: "credit",
    delivery_status: "delivered",
    created_at: "2025-02-01T05:00:00.000Z",
    items: [{ is_custom: true, is_legacy_credit: true, name: "បំណុលចាស់ ២០២៥", qty_ordered: 1, unit_price_usd: 400, line_total_usd: 400 }],
  };
  const payments = [
    { id: 1, order_id: "CR-20230515-0001", customer_id: 9, amount_usd: 500, payment_method: "cash", reference_note: "សងប្រាក់ដំណាក់ទី១", created_at: "2024-06-01T05:00:00.000Z" },
    { id: 2, order_id: "DP-20261210-1002", customer_id: 9, amount_usd: 100, payment_method: "bank", reference_note: "ប្រាក់កក់", created_at: "2026-12-10T05:01:00.000Z" },
  ];

  assert.equal(isLegacyCreditOrder(legacyOrder), true);
  assert.equal(isLegacyCreditOrder(recentOrder), false);
  assert.equal(extractDepotCreditMeta(legacyOrder).guarantorName, "មីង ស្រីមុំ");

  // 4. Full multi-year Credit Book: chronological Debit/Credit running balance + aging stats
  const book = buildDepotCreditBook({
    customers: [{ id: 9, name: "ពូ សុខា (មេជាង)", phone: "012 888 999", customer_type: "contractor", credit_limit_usd: 2000 }],
    orders: [legacyOrder, recentOrder, walkinOldCredit],
    payments,
    nowMs: Date.parse("2026-12-21T12:00:00+07:00"),
    todayKey: "2026-12-21",
  });

  assert.equal(book.accounts.length, 2); // Contractor #9 + Walk-in villager
  assert.equal(book.summary.totalReceivablesUsd, 1600); // (1500-500)+(300-100) + 400 = 1600
  assert.equal(book.summary.unpaidAccountsCount, 2);
  assert.equal(book.summary.longTerm1YrPlusCount, 2); // Both older than 365 days!
  assert.equal(book.summary.longTerm1YrPlusUsd, 1600);
  assert.equal(book.summary.overduePromiseCount, 1); // 2026-10-01 < 2026-12-21
  assert.deepEqual(book.summary.years, ["2026", "2025", "2023"]);

  const sokha = book.accounts.find((a) => a.customerId === 9);
  assert.ok(sokha);
  assert.equal(sokha.balanceDueUsd, 1200);
  assert.equal(sokha.agingBucket.id, "2_5y");
  assert.equal(sokha.isPromiseOverdue, true);
  assert.equal(sokha.hasLegacyDebt, true);
  assert.equal(sokha.guarantorName, "មីង ស្រីមុំ");
  assert.ok(sokha.accruedInterestUsd > 0);
  // Chronological ledger: +1500 -> -500 (=1000) -> +300 (=1300) -> -100 (=1200)
  assert.equal(sokha.ledgerEntries.length, 4);
  assert.equal(sokha.ledgerEntries[0].runningBalanceUsd, 1500);
  assert.equal(sokha.ledgerEntries[1].runningBalanceUsd, 1000);
  assert.equal(sokha.ledgerEntries[2].runningBalanceUsd, 1300);
  assert.equal(sokha.ledgerEntries[3].runningBalanceUsd, 1200);

  // 5. Legacy paper-book credits never inflate P&L Sales Revenue in computeDepotAnalytics
  const pnlAll = computeDepotAnalytics({
    orders: [legacyOrder, recentOrder],
    payments,
    expenses: [],
    period: "all",
    todayKey: "2026-12-21",
  });
  assert.equal(pnlAll.salesUsd, 300); // Only recentOrder ($300), NOT legacy $1500!
  assert.equal(pnlAll.invoicesCount, 1);
  assert.equal(pnlAll.collectedUsd, 600); // Both cash/bank payments still count as collected cash!

  // 6. Clean separation of Credit Book vs Contractors, Command Palette, Stocktake, Offline POS & Daily Brief
  const layoutSrc = fs.readFileSync(path.join(ROOT, "src/shared/components/layout/AdminLayout.jsx"), "utf8");
  assert.ok(layoutSrc.includes('id: "depot_credits"'));
  assert.ok(layoutSrc.includes('id: "contractors"'));
  assert.ok(layoutSrc.includes("depotUnpaidCreditsCount"));
  assert.ok(layoutSrc.includes("depotOfflinePosCount"));

  const wsSrc2 = fs.readFileSync(path.join(ROOT, "src/features/depot/DepotWorkspace.jsx"), "utf8");
  assert.ok(wsSrc2.includes('import("./tabs/DepotCreditBookTab")'));
  assert.ok(wsSrc2.includes('import("./modals/DepotCommandPalette")'));

  const matTabSrc2 = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotMaterialsTab.jsx"), "utf8");
  assert.ok(matTabSrc2.includes('import("../modals/DepotStocktakeModal")'));

  const posTabSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotPosTab.jsx"), "utf8");
  assert.ok(posTabSrc.includes("loadDepotOfflinePosQueue"));
  assert.ok(posTabSrc.includes("queueOfflinePosOrder"));
  assert.ok(posTabSrc.includes("flushOfflinePosQueue"));

  const repTabSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotReportsTab.jsx"), "utf8");
  assert.ok(repTabSrc.includes("isLegacyCreditOrder"));

  const printerSrc2 = readDepotPrinterBundle();
  assert.equal((printerSrc2.match(/export function formatKhmerCreditReminderText/g) || []).length, 1);
  assert.equal((printerSrc2.match(/export function printDepotRunningCreditLedger/g) || []).length, 1);
  assert.equal((printerSrc2.match(/export function printDepotDebtAgreement/g) || []).length, 1);

  const dailyReportSrc = fs.readFileSync(path.join(ROOT, "api/daily-report.js"), "utf8");
  assert.ok(dailyReportSrc.includes("[REFUND]"));
  assert.ok(dailyReportSrc.includes("depot_expenses"));
  assert.ok(dailyReportSrc.includes("longTermReceivablesUsd"));
  assert.ok(dailyReportSrc.includes("សរុបប្រាក់ចូលទាំង ២ ហាងថ្ងៃនេះ"));

  // 7. Invoices isolate manual Credit Book entries, mobile-safe pickers, and Credit Book supports full Edit/Delete/Undo
  const invSrc2 = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotInvoicesTab.jsx"), "utf8");
  assert.ok(invSrc2.includes("if (isLegacyCreditOrder(o)) return false;"));
  assert.ok(invSrc2.includes("grid grid-cols-1 sm:grid-cols-3"));

  const paletteSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/modals/DepotCommandPalette.jsx"), "utf8");
  assert.ok(paletteSrc.includes("!isLegacyCreditOrder(o)"));

  const creditTabSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotCreditBookTab.jsx"), "utf8");
  assert.ok(creditTabSrc.includes("openEditCreditEntry"));
  assert.ok(creditTabSrc.includes("openEditDebtorAction"));
  assert.ok(creditTabSrc.includes("requestDeleteAccountCard"));
  assert.ok(creditTabSrc.includes("requestDeletePayment"));
  assert.ok(creditTabSrc.includes("ConfirmModal"));

  const depotApiSrc2 = fs.readFileSync(path.join(ROOT, "src/features/depot/services/depotApi.js"), "utf8");
  assert.ok(depotApiSrc2.includes("async updateLegacyCreditEntry"));
  assert.ok(depotApiSrc2.includes("async updateDebtorProfileInfo"));
  assert.ok(depotApiSrc2.includes("async deleteCreditEntry"));
  assert.ok(depotApiSrc2.includes("async deleteCreditPayment"));

  // Ledger entries carry direct order/payment references for row-level edit & undo
  assert.ok(sokha.ledgerEntries[0].order && sokha.ledgerEntries[0].isLegacy === true);
  assert.ok(sokha.ledgerEntries[1].payment && sokha.ledgerEntries[1].payment.id === 1);

  // 8. Photo Proof extraction, Monthly Credit Collections & Payment Receipt / Telegram Summary wiring
  const withProofOrder = {
    ...legacyOrder,
    items: [
      {
        ...legacyOrder.items[0],
        credit_meta: {
          ...legacyOrder.items[0].credit_meta,
          proofPhotos: [
            { url: "https://example.supabase.co/storage/v1/object/public/credit_images/p1.webp", label: "សៀវភៅចាស់", addedAt: "2026-12-21" },
          ],
        },
      },
    ],
  };
  const proofBook = buildDepotCreditBook({
    customers: [{ id: 9, name: "ពូ សុខា (មេជាង)", phone: "012 888 999" }],
    orders: [withProofOrder],
    payments: [
      { id: 10, order_id: "CR-20230515-0001", amount_usd: 150, payment_method: "cash", created_at: "2026-12-05T04:00:00Z" },
      { id: 11, order_id: "CR-20230515-0001", amount_usd: 250, payment_method: "bank", created_at: "2026-12-18T04:00:00Z" },
      { id: 12, order_id: "CR-20230515-0001", amount_usd: 100, payment_method: "cash", created_at: "2026-11-10T04:00:00Z" },
    ],
  });
  assert.equal(proofBook.accounts[0].proofPhotos.length, 1);
  assert.equal(proofBook.accounts[0].proofPhotos[0].orderId, "CR-20230515-0001");

  const monthly = computeCreditBookMonthlyCollections({
    accounts: proofBook.accounts,
    payments: [
      { id: 10, order_id: "CR-20230515-0001", amount_usd: 150, payment_method: "cash", created_at: "2026-12-05T04:00:00Z" },
      { id: 11, order_id: "CR-20230515-0001", amount_usd: 250, payment_method: "bank", created_at: "2026-12-18T04:00:00Z" },
      { id: 12, order_id: "CR-20230515-0001", amount_usd: 100, payment_method: "cash", created_at: "2026-11-10T04:00:00Z" },
    ],
    monthKey: "2026-12",
  });
  assert.equal(monthly.totalUsd, 400);
  assert.equal(monthly.cashUsd, 150);
  assert.equal(monthly.bankUsd, 250);
  assert.equal(monthly.count, 2);

  assert.equal((printerSrc2.match(/export function printDepotCreditPaymentReceipt\(/g) || []).length, 1);
  assert.equal((printerSrc2.match(/export async function printDepotCreditPaymentReceiptBluetooth\(/g) || []).length, 1);
  assert.equal((printerSrc2.match(/export async function shareOrDownloadCreditPaymentReceiptImage\(/g) || []).length, 1);
  assert.equal((printerSrc2.match(/export function formatDepotCreditBookSummaryTelegram\(/g) || []).length, 1);

  assert.ok(depotApiSrc2.includes("async uploadCreditProofPhoto"));
  assert.ok(depotApiSrc2.includes("async deleteCreditProofPhotoFromStorage"));
  assert.ok(creditTabSrc.includes("handleSendMonthlyCreditSummaryTg"));
  assert.ok(creditTabSrc.includes("handleAttachProofToActiveAccount"));
  assert.ok(creditTabSrc.includes("shareOrDownloadCreditPaymentReceiptImage"));

  const analyticsApiSrc = fs.readFileSync(path.join(ROOT, "src/features/mart/services/analyticsApi.js"), "utf8");
  assert.ok(analyticsApiSrc.includes("credit_meta?.proofPhotos"));
});

test("Single-language formatting, flexible per-customer interest, print/PNG/Telegram fixes & responsive Depot UI", () => {
  // 1. Single-language display name & unit formatters (no mixed KM+EN clutter when switching language)
  assert.equal(
    formatDepotDisplayName("វីសបាញ់ស័ង្កសី 5–7 ហ៊ុន (Roofing Screws)", true),
    "វីសបាញ់ស័ង្កសី 5–7 ហ៊ុន",
  );
  assert.equal(
    formatDepotDisplayName("វីសបាញ់ស័ង្កសី 5–7 ហ៊ុន (Roofing Screws)", false),
    "Roofing Screws",
  );
  assert.equal(formatDepotDisplayName("ដែកគោល", false), "ដែកគោល");
  assert.equal(formatDepotUnitLabel("១ ខាំ (100g)", true), "១ ខាំ");
  assert.equal(formatDepotUnitLabel("១ ខាំ (100g)", false), "100g");
  assert.equal(formatDepotUnitLabel("កន្លះគីឡូ (0.5 Kg)", false), "0.5 Kg");
  assert.equal(formatDepotUnitLabel("គីឡូ", false), "Kg");
  assert.equal(formatDepotUnitLabel("ដើម", false), "Bar");
  assert.equal(formatDepotUnitLabel("ម៉ែត្រគូប", false), "m³");

  // 2. Flexible per-customer interest modes: percent, fixed_monthly, custom_usd
  assert.equal(
    computeAccruedCreditInterest({
      principalUsd: 1000,
      daysElapsed: 60,
      monthlyRatePct: 2,
      interestMode: "percent",
    }),
    40,
  );
  assert.equal(
    computeAccruedCreditInterest({
      principalUsd: 500,
      daysElapsed: 90,
      interestMode: "fixed_monthly",
      interestFixedUsd: 15,
    }),
    45,
  );
  assert.equal(
    computeAccruedCreditInterest({
      principalUsd: 35,
      daysElapsed: 5,
      interestMode: "custom_usd",
      interestFixedUsd: 8.5,
    }),
    8.5,
  );
  assert.equal(
    computeAccruedCreditInterest({
      principalUsd: 0,
      daysElapsed: 30,
      interestMode: "custom_usd",
      interestFixedUsd: 10,
    }),
    0,
  );

  // 3. Same-customer multi-credit merging (Asya $15 + $20 = $35) + custom interest once across account
  const multiCreditBook = buildDepotCreditBook({
    customers: [{ id: 12, name: "Asya", phone: "012 345 678" }],
    orders: [
      {
        id: "CR-20261117-60468",
        doc_type: "invoice",
        status: "confirmed",
        customer_id: 12,
        customer_name: "Asya",
        customer_phone: "012 345 678",
        total_usd: 15,
        paid_usd: 0,
        payment_method: "credit",
        created_at: "2026-11-17T05:00:00.000Z",
        items: [
          {
            is_legacy_credit: true,
            name: "សោ",
            credit_meta: { interestMode: "custom_usd", interestFixedUsd: 5 },
          },
        ],
      },
      {
        id: "CR-20261222-95064",
        doc_type: "invoice",
        status: "confirmed",
        customer_id: null,
        customer_name: "Asya",
        customer_phone: "012345678",
        total_usd: 20,
        paid_usd: 0,
        payment_method: "credit",
        created_at: "2026-12-22T05:00:00.000Z",
        items: [
          {
            is_legacy_credit: true,
            name: "កាវ",
            credit_meta: { interestMode: "custom_usd", interestFixedUsd: 5 },
          },
        ],
      },
      // Different villager with same first name but DIFFERENT phone stays separate!
      {
        id: "CR-20261222-99999",
        doc_type: "invoice",
        status: "confirmed",
        customer_id: null,
        customer_name: "Asya",
        customer_phone: "099 888 777",
        total_usd: 50,
        paid_usd: 0,
        payment_method: "credit",
        created_at: "2026-12-22T05:00:00.000Z",
        items: [{ is_legacy_credit: true, name: "ស៊ីម៉ង់ត៍" }],
      },
    ],
    payments: [],
    nowMs: Date.parse("2026-12-22T12:00:00+07:00"),
    todayKey: "2026-12-22",
  });
  assert.equal(multiCreditBook.accounts.length, 2);
  const savedAsya = multiCreditBook.accounts.find((a) => a.customerId === 12);
  assert.ok(savedAsya);
  assert.equal(savedAsya.balanceDueUsd, 35);
  assert.equal(savedAsya.allOrders.length, 2);
  assert.equal(savedAsya.interestMode, "custom_usd");
  assert.equal(savedAsya.accruedInterestUsd, 5); // Applied once across account, NOT $10!
  assert.equal(savedAsya.totalPayableWithInterestUsd, 40);

  // 4. Print, PNG download & Telegram Share fixes verified in source
  const thermalSrc = fs.readFileSync(path.join(ROOT, "src/shared/utils/thermalPrinter.js"), "utf8");
  const pageIdx = thermalSrc.indexOf("${pageCss}");
  const mediaPrintIdx = thermalSrc.indexOf("@media print {");
  assert.ok(pageIdx > -1 && mediaPrintIdx > pageIdx, "@page must sit outside @media print for iOS/Safari");
  assert.ok(thermalSrc.includes('iframe.style.width = "210mm"'), "Desktop print iframe must have real width");
  assert.equal(thermalSrc.includes('iframe.style.width = "0"'), false);

  const depotPrinterSrc = readDepotPrinterBundle();
  assert.ok(
    (depotPrinterSrc.match(/document\.body\.appendChild\(a\)/g) || []).length >= 5,
    "All PNG download anchors must attach to document.body for Safari/Firefox",
  );

  const pickListSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/modals/DriverPickListModal.jsx"),
    "utf8",
  );
  const openIdx = pickListSrc.indexOf("window.open(targetUrl");
  const tgBlockStart = pickListSrc.indexOf("handleDirectTelegramShare");
  const firstAwaitAfterTg = pickListSrc.indexOf("await ", tgBlockStart);
  assert.ok(
    tgBlockStart > -1 && openIdx > tgBlockStart && (firstAwaitAfterTg === -1 || openIdx < firstAwaitAfterTg),
    "Telegram window.open must fire synchronously before any await to avoid mobile popup blockers",
  );

  // 5. Responsive Materials, Clean POS, Paginated Invoices & Per-Customer Credit Book wiring
  const matSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotMaterialsTab.jsx"), "utf8");
  assert.ok(matSrc.includes("priceView") && matSrc.includes("xl:hidden") && matSrc.includes("hidden xl:block"));
  assert.ok(matSrc.includes("formatDepotDisplayName") && matSrc.includes("formatDepotUnitLabel"));

  const posSrc2 = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotPosTab.jsx"), "utf8");
  assert.ok(posSrc2.includes("formatDepotDisplayName") && posSrc2.includes("formatDepotUnitLabel"));

  const invSrc3 = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotInvoicesTab.jsx"), "utf8");
  assert.ok(invSrc3.includes("paginatedOrders") && invSrc3.includes("viewMode") && invSrc3.includes("sortBy"));
  assert.equal(invSrc3.includes("bg-blue-600"), false, "Invoice builder should stay clean monochrome");

  const apiSrc3 = fs.readFileSync(path.join(ROOT, "src/features/depot/services/depotApi.js"), "utf8");
  assert.ok(apiSrc3.includes("async updateAccountCreditTerms"));
  assert.ok(apiSrc3.includes("async recordCreditSettlementWithInterest"));

  const credSrc3 = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotCreditBookTab.jsx"), "utf8");
  assert.ok(credSrc3.includes("updateAccountCreditTerms"));
  assert.ok(credSrc3.includes("recordCreditSettlementWithInterest"));
  assert.ok(credSrc3.includes("includeInterestOnPay"));
});

test("Bulk category pricing, Supplier Payables Book, Contractor Monthly Pack & Driver COD reconciliation", () => {
  // 1. Bulk Price Update by Category (USD & Percent + Bulk Pack + Measurement Sections + Below-Cost Flag)
  assert.equal(roundPriceStep(4.73, 0.05), 4.75);
  assert.equal(roundPriceStep(4.73, 0.25), 4.75);

  const sampleMats = [
    {
      id: 1,
      name: "ស៊ីម៉ង់ត៍ SCG",
      category: "ស៊ីម៉ង់ត៍ & កំបោរ",
      base_unit: "បាវ",
      units_per_bulk: 20,
      cost_usd: 4.5,
      retail_price_usd: 5.0,
      contractor_price_usd: 4.8,
      wholesale_price_usd: 4.7,
      bulk_price_usd: 95.0,
      price_sections: [],
    },
    {
      id: 2,
      name: "ដែកគោល 5 ហ៊ុន",
      category: "សោ វីស & ដែកគោល",
      base_unit: "គីឡូ",
      units_per_bulk: 25,
      cost_usd: 1.3,
      retail_price_usd: 2.0,
      contractor_price_usd: 1.8,
      bulk_price_usd: 45.0,
      price_sections: [
        { id: "kham1", label: "១ ខាំ (100g)", factor: 0.1, retail_usd: 0.25, contractor_usd: 0.2 },
        { id: "halfkg", label: "កន្លះគីឡូ (0.5 Kg)", factor: 0.5, retail_usd: 1.0, contractor_usd: 0.9 },
      ],
    },
  ];

  const cementBump = computeBulkMaterialPriceUpdates(sampleMats, {
    category: "ស៊ីម៉ង់ត៍ & កំបោរ",
    mode: "amount_usd",
    value: 0.25,
    roundingStep: 0.05,
  });
  assert.equal(cementBump.affectedCount, 1);
  assert.equal(cementBump.updates[0].nextRetailUsd, 5.25);
  assert.equal(cementBump.updates[0].nextContractorUsd, 5.05);
  assert.equal(cementBump.updates[0].nextBulkUsd, 100.0); // 95 + 0.25 * 20
  assert.equal(cementBump.belowCostCount, 0);

  const nailsPct = computeBulkMaterialPriceUpdates(sampleMats, {
    category: "សោ វីស & ដែកគោល",
    mode: "percent",
    value: 10,
    roundingStep: 0.01,
  });
  assert.equal(nailsPct.affectedCount, 1);
  assert.equal(nailsPct.updates[0].nextRetailUsd, 2.2);
  assert.equal(nailsPct.updates[0].nextPriceSections[1].retail_usd, 1.1);

  const dropBelowCost = computeBulkMaterialPriceUpdates(sampleMats, {
    category: "ស៊ីម៉ង់ត៍ & កំបោរ",
    mode: "amount_usd",
    value: -1.0,
  });
  assert.equal(dropBelowCost.belowCostCount, 1);

  // 2. Supplier Payables Book (SCG / Chip Mong grouping, overdue/due-soon & FIFO settlement)
  const payables = buildSupplierPayablesBook(
    [
      {
        id: 101,
        receipt_code: "IN-20261201-1111",
        supplier_name: "SCG Cement",
        material_name: "ស៊ីម៉ង់ត៍ SCG 400 បាវ",
        total_cost_usd: 1800,
        paid_usd: 800,
        due_date: "2026-12-15",
        created_at: "2026-12-01T05:00:00.000Z",
      },
      {
        id: 102,
        receipt_code: "IN-20261218-2222",
        supplier_name: "scg cement",
        material_name: "ស៊ីម៉ង់ត៍ SCG 200 បាវ",
        total_cost_usd: 900,
        paid_usd: 0,
        due_date: "2026-12-28",
        created_at: "2026-12-18T05:00:00.000Z",
      },
      {
        id: 103,
        receipt_code: "IN-20261220-3333",
        supplier_name: "Chip Mong Steel",
        material_name: "ដែក 12mm",
        total_cost_usd: 1200,
        paid_usd: 200,
        due_date: "2026-12-26",
        created_at: "2026-12-20T05:00:00.000Z",
      },
    ],
    "2026-12-22",
  );
  assert.equal(payables.suppliers.length, 2);
  assert.equal(payables.summary.totalPayableUsd, 2900); // 1900 SCG + 1000 Chip Mong
  assert.equal(payables.summary.overdueSuppliersCount, 1);
  assert.equal(payables.summary.overduePayableUsd, 1000);
  assert.equal(payables.summary.dueSoonCount, 1);

  const scg = payables.suppliers.find((s) => s.supplierKey === "scg cement");
  assert.ok(scg && scg.isOverdue === true && scg.balancePayableUsd === 1900);
  const supFifo = allocateSupplierFifoPayment(scg.unpaidReceipts, 1300);
  assert.equal(supFifo.appliedUsd, 1300);
  assert.equal(supFifo.settledCount, 1); // Settles oldest $1000 bill fully + $300 on newer bill
  assert.equal(supFifo.allocations[0].receiptId, 101);
  assert.equal(supFifo.allocations[1].applyUsd, 300);

  // 3. Driver COD Reconciliation (explicit depot_deliveries + fallback partial orders)
  const cod = buildDriverCodSummary({
    deliveries: [
      {
        id: 1,
        delivery_code: "DL-20261222-01",
        order_id: "DP-1",
        driver_name: "បង ធី",
        vehicle_info: "ឡាន 2.5T",
        cod_amount_usd: 120,
        delivery_fee_usd: 10,
        status: "dispatched",
        created_at: "2026-12-22T02:00:00.000Z",
      },
      {
        id: 2,
        delivery_code: "DL-20261222-02",
        order_id: "DP-2",
        driver_name: "បង ធី",
        vehicle_info: "ឡាន 2.5T",
        cod_amount_usd: 80,
        delivery_fee_usd: 5,
        status: "delivered",
        created_at: "2026-12-22T03:00:00.000Z",
      },
    ],
    orders: [
      { id: "DP-1", doc_type: "invoice", status: "confirmed", customer_name: "ពូ សុខ", total_usd: 120, paid_usd: 0, delivery_status: "partial" },
      { id: "DP-2", doc_type: "invoice", status: "completed", customer_name: "មីង លី", total_usd: 80, paid_usd: 80, delivery_status: "delivered" },
      { id: "DP-3", doc_type: "invoice", status: "confirmed", customer_name: "មេជាង ដា", total_usd: 50, paid_usd: 0, delivery_status: "partial", notes: "អ្នកដឹក៖ បង សំណាង", updated_at: "2026-12-22T04:00:00.000Z" },
    ],
    payments: [
      { id: 50, order_id: "DP-2", amount_usd: 80, payment_method: "cash", reference_note: "[COD] អ្នកដឹក៖ បង ធី", created_at: "2026-12-22T05:00:00.000Z" },
    ],
    dateKey: "2026-12-22",
  });
  assert.equal(cod.summary.totalTrips, 3);
  assert.equal(cod.summary.pendingTrips, 2);
  assert.equal(cod.summary.deliveredTrips, 1);
  assert.equal(cod.summary.totalExpectedCodUsd, 250);
  assert.equal(cod.summary.totalCollectedCodUsd, 80);
  assert.equal(cod.summary.totalPendingCodUsd, 170);
  assert.equal(cod.drivers.length, 2);

  // 4. Wiring & single-definition verification across new components, API & printer
  const printerSrc4 = readDepotPrinterBundle();
  assert.equal((printerSrc4.match(/export function printSupplierPayableStatement\(/g) || []).length, 1);
  assert.equal((printerSrc4.match(/export function formatSupplierPayablesTelegram\(/g) || []).length, 1);
  assert.equal((printerSrc4.match(/export function printContractorMonthlyStatementPack\(/g) || []).length, 1);
  assert.equal((printerSrc4.match(/export function formatContractorMonthlyPackTelegram\(/g) || []).length, 1);
  assert.equal((printerSrc4.match(/export function printDriverCodClosingSheet\(/g) || []).length, 1);
  assert.equal((printerSrc4.match(/export function formatDriverCodClosingTelegram\(/g) || []).length, 1);

  const apiSrc4 = fs.readFileSync(path.join(ROOT, "src/features/depot/services/depotApi.js"), "utf8");
  assert.ok(apiSrc4.includes("async bulkUpdateMaterialPrices"));
  assert.ok(apiSrc4.includes("async recordManualSupplierBill"));
  assert.ok(apiSrc4.includes("async settleSupplierAccountFifo"));
  assert.ok(apiSrc4.includes("async logDriverDispatch"));
  assert.ok(apiSrc4.includes("async reconcileDriverCodTrip"));

  const matSrc4 = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotMaterialsTab.jsx"), "utf8");
  assert.ok(matSrc4.includes('import("../modals/DepotBulkPriceModal")'));
  const repSrc4 = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotReportsTab.jsx"), "utf8");
  assert.ok(repSrc4.includes('import("../components/DepotSupplierPayablesSection")'));
  assert.ok(repSrc4.includes('import("../modals/DepotDriverCodModal")'));
  const contSrc4 = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotContractorsTab.jsx"), "utf8");
  assert.ok(contSrc4.includes('import("../modals/DepotMonthlyPackModal")'));
  const invSrc4 = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotInvoicesTab.jsx"), "utf8");
  assert.ok(invSrc4.includes('import("../modals/DepotDriverCodModal")'));
});

test("Security CSP, lazy Depot tabs, safe downloads, daily-report ordering & emoji-free professional UI", () => {
  // 1. Strict CSP includes form-action 'self'
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  const globalHeaders = vercelCfg.headers.find((h) => h.source === "/(.*)")?.headers || [];
  const csp = globalHeaders.find((h) => h.key === "Content-Security-Policy")?.value || "";
  assert.ok(csp.includes("form-action 'self'"), "CSP must include form-action 'self'");
  assert.ok(csp.includes("frame-ancestors 'none'"));

  // 2. Daily report orders depot_orders newest-first, skips legacy credits in delivery count & tracks COD
  const dailySrc = fs.readFileSync(path.join(ROOT, "api/daily-report.js"), "utf8");
  assert.ok(dailySrc.includes("order=created_at.desc&limit=1000"));
  assert.ok(dailySrc.includes("!isLegacy && (o.delivery_status"));
  assert.ok(dailySrc.includes("pendingDriverCodUsd"));

  // 3. DepotWorkspace lazy-loads all 7 tabs for fast mobile startup
  const wsSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/DepotWorkspace.jsx"), "utf8");
  for (const tab of [
    "DepotMaterialsTab",
    "DepotInvoicesTab",
    "DepotContractorsTab",
    "DepotReportsTab",
    "DepotSettingsTab",
    "DepotPosTab",
    "DepotCreditBookTab",
  ]) {
    assert.ok(
      wsSrc.includes(`lazyWithRetry(() => import("./tabs/${tab}"))`),
      `${tab} should be lazy-loaded with retry recovery`,
    );
  }

  // 4. Safe cross-browser download helper wired into Depot exports
  assert.equal(typeof downloadBlobFile, "function");
  const matTab = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotMaterialsTab.jsx"), "utf8");
  const setTab = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotSettingsTab.jsx"), "utf8");
  assert.ok(matTab.includes("downloadBlobFile("));
  assert.ok(setTab.includes("downloadBlobFile("));

  // 5. Emoji-free professional UI across Mart & Depot components
  const emojiRe = /\p{Extended_Pictographic}/u;
  for (const rel of [
    "src/shared/components/layout/AdminLayout.jsx",
    "src/features/mart/tabs/PosCashierTab.jsx",
    "src/features/mart/modals/BarcodeLabelPrinter.jsx",
    "src/features/mart/modals/StockReceiveModal.jsx",
    "src/features/mart/modals/StocktakeModal.jsx",
    "src/shared/components/system/StorageAuditModal.jsx",
    "src/shared/components/auth/ForgotPasswordModal.jsx",
    "src/features/depot/tabs/DepotPosTab.jsx",
    "src/features/depot/tabs/DepotInvoicesTab.jsx",
    "src/features/depot/modals/DriverPickListModal.jsx",
    "src/features/depot/modals/DepotPriceListModal.jsx",
    "src/features/depot/modals/DepotMaterialFormModal.jsx",
    "src/features/depot/modals/DepotBarcodeLabelsModal.jsx",
    "src/features/depot/modals/DepotBulkPriceModal.jsx",
    "src/features/depot/modals/DepotReturnModal.jsx",
    "src/features/depot/modals/DepotStocktakeModal.jsx",
    "src/features/depot/tabs/DepotReportsTab.jsx",
    "src/features/depot/components/DepotSupplierPayablesSection.jsx",
    "src/features/depot/modals/DepotDriverCodModal.jsx",
    "src/features/depot/modals/DepotShiftDrawerModal.jsx",
    "src/features/depot/tabs/DepotSettingsTab.jsx",
    "src/features/depot/modals/DepotBundlesModal.jsx",
    "src/features/depot/modals/DepotDamageWriteOffModal.jsx",
    "src/features/depot/modals/DepotStarterCatalogModal.jsx",
    "src/features/depot/tabs/DepotMaterialsTab.jsx",
    "src/features/mart/modals/MartExpiryMarkdownModal.jsx",
    "src/shared/components/system/OwnerCombinedDashboardModal.jsx",
    "src/shared/components/system/SystemMaintenanceModal.jsx",
    "src/features/depot/data/depotCategories.js",
  ]) {
    const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.equal(emojiRe.test(content), false, `UI file ${rel} must not contain raw OS emojis`);
  }
});

test("Depot Shift Drawer, Mart Expiry Clearance Assistant, Owner Combined Dashboard & 30-Day Backup", () => {
  // 1. Depot Shift Drawer Reconciliation (Float + Cash - Expenses vs Mixed USD + KHR Count)
  const shift = {
    id: "DSH-100001",
    opened_at: "2026-12-23T01:00:00.000Z",
    opening_float_usd: 50,
    cashier_name: "Sokha",
  };
  const drawer = computeDepotShiftDrawerSummary({
    shift,
    orders: [
      { id: "DP-101", doc_type: "invoice", status: "completed", total_usd: 120, paid_usd: 120, created_at: "2026-12-23T02:00:00.000Z" },
      { id: "DP-102", doc_type: "invoice", status: "confirmed", total_usd: 80, paid_usd: 30, created_at: "2026-12-23T03:00:00.000Z" },
      { id: "DP-OLD", doc_type: "invoice", status: "completed", total_usd: 500, paid_usd: 500, created_at: "2026-12-22T09:00:00.000Z" },
    ],
    payments: [
      { amount_usd: 100, payment_method: "cash", created_at: "2026-12-23T02:01:00.000Z" },
      { amount_usd: 50, payment_method: "bank", created_at: "2026-12-23T03:01:00.000Z" },
      { amount_usd: 999, payment_method: "cash", created_at: "2026-12-22T09:01:00.000Z" },
    ],
    expenses: [
      { amount_usd: 15, created_at: "2026-12-23T04:00:00.000Z" },
    ],
    includeExpensesInDrawer: true,
    countedUsd: 125,
    countedKhr: 40000, // $10 at 4000 -> total $135
    exchangeRate: 4000,
  });
  assert.equal(drawer.ordersCount, 2);
  assert.equal(drawer.salesUsd, 200);
  assert.equal(drawer.creditIssuedUsd, 50);
  assert.equal(drawer.cashCollectedUsd, 100);
  assert.equal(drawer.bankCollectedUsd, 50);
  assert.equal(drawer.deductedExpensesUsd, 15);
  assert.equal(drawer.expectedCashInDrawerUsd, 135); // 50 + 100 - 15
  assert.equal(drawer.countedTotalUsd, 135);
  assert.equal(drawer.varianceUsd, 0);

  // Without deducting expenses from drawer -> expected is $150, counted $135 -> -$15 short
  const drawerNoExp = computeDepotShiftDrawerSummary({
    shift,
    orders: [],
    payments: [{ amount_usd: 100, payment_method: "cash", created_at: "2026-12-23T02:01:00.000Z" }],
    expenses: [{ amount_usd: 15, created_at: "2026-12-23T04:00:00.000Z" }],
    includeExpensesInDrawer: false,
    countedUsd: 135,
    countedKhr: 0,
    exchangeRate: 4000,
  });
  assert.equal(drawerNoExp.expectedCashInDrawerUsd, 150);
  assert.equal(drawerNoExp.varianceUsd, -15);

  // 2. Sophea Mart Expiry & Slow-Mover Clearance Assistant
  assert.equal(computeClearancePrice(4.0, 25, 0.05), 3.0);
  assert.equal(computeClearancePrice(1.33, 15, 0.05), 1.15);
  assert.equal(computeClearancePrice(0.1, 90, 0.05), 0.05);

  const martAnalysis = computeMartExpiryAndSlowMovers({
    products: [
      { id: 1, name: "Expired Milk", price: 2.5, cost_price: 1.8, stock: 5, in_stock: true, expiry_date: offsetIsoDate(-2) },
      { id: 2, name: "Urgent Yogurt", price: 1.5, cost_price: 1.0, stock: 8, in_stock: true, expiry_date: offsetIsoDate(4) },
      { id: 3, name: "Soon Snack", price: 3.0, cost_price: 2.0, stock: 12, in_stock: true, expiry_date: offsetIsoDate(20) },
      { id: 4, name: "Slow Shampoo", price: 6.0, cost_price: 4.0, stock: 15, in_stock: true, expiry_date: offsetIsoDate(180) },
      { id: 5, name: "Fast Water", price: 0.5, cost_price: 0.3, stock: 40, in_stock: true, expiry_date: offsetIsoDate(180) },
    ],
    recentSoldProductIds: new Set(["5"]),
    slowStockThreshold: 10,
  });
  assert.equal(martAnalysis.expired.length, 1);
  assert.equal(martAnalysis.urgent7d.length, 1);
  assert.equal(martAnalysis.soon30d.length, 1);
  assert.equal(martAnalysis.expiringSoon.length, 2);
  assert.equal(martAnalysis.slowMovers.length, 1);
  assert.equal(martAnalysis.slowMovers[0].id, 4);
  assert.equal(martAnalysis.actionableCount, 3);

  // 3. Owner Combined Executive Dashboard (Mart + Depot)
  const combined = computeCombinedOwnerSummary({
    martOrders: [
      { id: "M-1", status: "completed", payment_method: "cash", total_usd: 150, created_at: "2026-12-23T02:00:00.000Z" },
      { id: "M-2", status: "completed", payment_method: "bank", total_usd: 50, created_at: "2026-12-23T03:00:00.000Z" },
      { id: "M-3", status: "voided", payment_method: "cash", total_usd: 99, created_at: "2026-12-23T04:00:00.000Z" },
    ],
    martProducts: [{ id: 1, stock: 10, cost_price: 5, price: 8 }],
    martCredits: [
      { id: 1, status: "Unpaid", total_usd: 35 },
      { id: 2, status: "Paid", total_usd: 100 },
    ],
    depotOrders: [
      { id: "DP-1", doc_type: "invoice", status: "confirmed", total_usd: 300, paid_usd: 200, created_at: "2026-12-23T05:00:00.000Z", items: [] },
    ],
    depotPayments: [
      { amount_usd: 120, payment_method: "cash", created_at: "2026-12-23T05:01:00.000Z" },
      { amount_usd: 80, payment_method: "bank", created_at: "2026-12-23T05:02:00.000Z" },
    ],
    depotExpenses: [{ amount_usd: 25, expense_date: "2026-12-23" }],
    depotMaterials: [{ id: 10, stock_qty: 20, cost_usd: 4.5 }],
    depotStockReceipts: [{ id: 1, total_cost_usd: 500, paid_usd: 300 }],
    period: "today",
    todayKey: "2026-12-23",
  });
  assert.equal(combined.mart.revenueUsd, 200);
  assert.equal(combined.mart.receivablesUsd, 35);
  assert.equal(combined.mart.stockValueUsd, 50);
  assert.equal(combined.depot.salesUsd, 300);
  assert.equal(combined.depot.collectedUsd, 200);
  assert.equal(combined.depot.receivablesUsd, 100);
  assert.equal(combined.depot.supplierPayableUsd, 200);
  assert.equal(combined.depot.stockValueUsd, 90);
  assert.equal(combined.combined.salesUsd, 500);
  assert.equal(combined.combined.cashInUsd, 400);
  assert.equal(combined.combined.cashUsd, 270);
  assert.equal(combined.combined.bankUsd, 130);
  assert.equal(combined.combined.receivablesUsd, 135);
  assert.equal(combined.combined.inventoryUsd, 140);
  assert.equal(combined.combined.martSharePct, 50);
  assert.equal(combined.combined.depotSharePct, 50);

  // 4. 30-Day Combined Backup Payload & Reminder
  const backupStatus = getBackupReminderStatus();
  assert.equal(backupStatus.isDue, true); // no localStorage in Node test env
  const backupPayload = buildCombinedBackupPayload({
    martProducts: [{ id: 1 }],
    martOrders: [{ id: "M-1" }],
    martCredits: [],
    depotData: { materials: [{ id: 10 }, { id: 11 }], orders: [{ id: "DP-1" }] },
    exchangeRate: 4050,
  });
  assert.equal(backupPayload.schema_version, "V1.0.0-combined");
  assert.equal(backupPayload.counts.mart_products, 1);
  assert.equal(backupPayload.counts.depot_materials, 2);

  // 5. Orphan cleanup & single-definition printer / wiring verification
  assert.equal(
    fs.existsSync(path.join(ROOT, "src/components/depot/DepotDeliveriesTab.jsx")),
    false,
    "Unused orphan DepotDeliveriesTab.jsx must remain deleted",
  );
  const printerSrc5 = readDepotPrinterBundle();
  assert.equal((printerSrc5.match(/export function printDepotShiftHandoverSlip\(/g) || []).length, 1);
  assert.equal((printerSrc5.match(/export function formatDepotShiftClosingTelegram\(/g) || []).length, 1);
  assert.equal((printerSrc5.match(/export function printOwnerCombinedBrief\(/g) || []).length, 1);
  assert.equal((printerSrc5.match(/export function formatOwnerCombinedBriefTelegram\(/g) || []).length, 1);

  const martWsSrc5 = fs.readFileSync(path.join(ROOT, "src/features/mart/MartWorkspace.jsx"), "utf8");
  const dashSrc5 = fs.readFileSync(path.join(ROOT, "src/pages/AdminDashboard.jsx"), "utf8");
  assert.ok(martWsSrc5.includes('import("./modals/MartExpiryMarkdownModal")'));
  assert.ok(dashSrc5.includes('import("../shared/components/system/OwnerCombinedDashboardModal")'));
});

test("Expanded 84-item Cambodian Depot catalog, Material Bundles, Damage Write-Off, Contractor Rate Memory & Maintenance Archiver", () => {
  // 1. Expanded real Cambodian construction catalog (>=80 items, all 12 categories, unique SKUs)
  assert.ok(DEPOT_STARTER_CATALOG.length >= 80, `Expected >=80 catalog items, got ${DEPOT_STARTER_CATALOG.length}`);
  const catSet = new Set(DEPOT_STARTER_CATALOG.map((i) => i.category));
  assert.equal(catSet.size, DEPOT_CATEGORIES.length);
  const skuSet = new Set(DEPOT_STARTER_CATALOG.map((i) => i.sku));
  assert.equal(skuSet.size, DEPOT_STARTER_CATALOG.length);
  for (const item of DEPOT_STARTER_CATALOG) {
    assert.ok(item.name && item.sku && item.base_unit && item.retail_price_usd > 0);
  }

  // 2. Contractor Special Rate Memory (picks newest active invoice rate, ignores voided & CR- legacy)
  const mem = buildContractorPriceMemory([
    {
      id: "DP-OLD",
      doc_type: "invoice",
      status: "completed",
      customer_id: 7,
      created_at: "2026-11-01T00:00:00.000Z",
      items: [{ material_id: 101, section_id: "base", unit_price_usd: 4.8 }],
    },
    {
      id: "DP-NEW",
      doc_type: "invoice",
      status: "confirmed",
      customer_id: 7,
      created_at: "2026-12-20T00:00:00.000Z",
      items: [{ material_id: 101, section_id: "base", unit_price_usd: 4.55 }],
    },
    {
      id: "DP-VOID",
      doc_type: "invoice",
      status: "voided",
      customer_id: 7,
      created_at: "2026-12-23T00:00:00.000Z",
      items: [{ material_id: 101, section_id: "base", unit_price_usd: 1.0 }],
    },
  ]);
  const hit = lookupContractorRememberedPrice(mem, {
    customerId: 7,
    materialId: 101,
    sectionId: "base",
  });
  assert.ok(hit);
  assert.equal(hit.priceUsd, 4.55);
  assert.equal(hit.orderId, "DP-NEW");

  // 3. Material Bundles / Kits resolution with contractor rate memory + missing item reporting
  assert.ok(DEFAULT_DEPOT_BUNDLES.length >= 4);
  const resolvedKit = resolveDepotBundleItems({
    bundle: {
      id: "test-kit",
      name: "Test Masonry Kit",
      items: [
        { sku: "CM-CAMEL-50", fallbackName: "Camel", sectionId: "base", qty: 10 },
        { sku: "MISSING-ITEM", fallbackName: "NotInYard", sectionId: "base", qty: 2 },
      ],
    },
    materials: [
      {
        id: 101,
        sku: "CM-CAMEL-50",
        name: "Camel Cement",
        base_unit: "បាវ",
        cost_usd: 4.2,
        retail_price_usd: 4.9,
        contractor_price_usd: 4.7,
        is_active: true,
      },
    ],
    priceTier: "contractor",
    contractorId: 7,
    contractorPriceMemory: mem,
  });
  assert.equal(resolvedKit.resolvedLines.length, 1);
  assert.equal(resolvedKit.resolvedLines[0].unit_price_usd, 4.55); // Used contractor's remembered rate!
  assert.equal(resolvedKit.resolvedLines[0].line_total_usd, 45.5);
  assert.equal(resolvedKit.missingItems.length, 1);
  assert.equal(resolvedKit.estimatedTotalUsd, 45.5);

  // 4. Damaged / Broken Stock Write-Off plan
  assert.ok(DEPOT_DAMAGE_REASONS.length >= 4);
  const writeOff = computeDepotWriteOffPlan({
    material: { id: 55, name: "Porcelain Tile 60x60", base_unit: "ម៉ែត្រការ៉េ", stock_qty: 20, cost_usd: 6.2 },
    qtyDamaged: 3,
    reason: DEPOT_DAMAGE_REASONS[0].km,
    expenseDate: "2026-12-24",
  });
  assert.equal(writeOff.valid, true);
  assert.equal(writeOff.nextStockQty, 17);
  assert.equal(writeOff.costLossUsd, 18.6);
  assert.equal(writeOff.expensePayload.category, "ទំនិញខូច / បែកបាក់ (Write-Off)");
  assert.equal(writeOff.expensePayload.amount_usd, 18.6);

  // 5. JSON Backup Verifier & Safe Annual Archiver (>1 Year, protects unpaid & CR-* credit books)
  assert.equal(inspectBackupJsonText("{bad json").valid, false);
  const goodCombinedJson = JSON.stringify(
    buildCombinedBackupPayload({
      martProducts: [{ id: 1 }, { id: 2 }],
      martOrders: [{ id: "M-1" }],
      depotData: {
        materials: [{ id: 10 }],
        orders: [{ id: "DP-1" }],
        depotSettings: { phone: "012239140" },
      },
    }),
  );
  const inspected = inspectBackupJsonText(goodCombinedJson);
  assert.equal(inspected.valid, true);
  assert.equal(inspected.format, "combined");
  assert.equal(inspected.counts.martProducts, 2);
  assert.equal(inspected.counts.depotMaterials, 1);
  assert.equal(inspected.restorable.depotSettings.phone, "012239140");

  const nowMs = Date.parse("2026-12-24T00:00:00.000Z");
  const arch = findArchivableOldRecords({
    depotOrders: [
      { id: "DP-OLD-SETTLED", doc_type: "invoice", status: "completed", total_usd: 100, paid_usd: 100, delivery_status: "delivered", created_at: "2025-06-01T00:00:00.000Z" },
      { id: "DP-OLD-UNPAID", doc_type: "invoice", status: "confirmed", total_usd: 100, paid_usd: 50, delivery_status: "delivered", created_at: "2025-06-01T00:00:00.000Z" },
      { id: "CR-20230101-1", doc_type: "invoice", status: "confirmed", total_usd: 500, paid_usd: 500, delivery_status: "delivered", created_at: "2023-01-01T00:00:00.000Z", items: [{ is_legacy_credit: true }] },
      { id: "DP-RECENT", doc_type: "invoice", status: "completed", total_usd: 50, paid_usd: 50, delivery_status: "pickup", created_at: "2026-11-01T00:00:00.000Z" },
    ],
    martOrders: [
      { id: "M-OLD-DONE", status: "completed", total_usd: 12, created_at: "2025-05-01T00:00:00.000Z" },
      { id: "M-OLD-PEND", status: "pending", total_usd: 20, created_at: "2025-05-01T00:00:00.000Z" },
    ],
    olderThanDays: 365,
    nowMs,
  });
  assert.equal(arch.depotArchiveOrders.length, 1);
  assert.equal(arch.depotArchiveOrders[0].id, "DP-OLD-SETTLED");
  assert.equal(arch.martArchiveOrders.length, 1);
  assert.equal(arch.martArchiveOrders[0].id, "M-OLD-DONE");
  assert.equal(arch.skippedUnpaidCount, 3); // DP-OLD-UNPAID + CR-* + M-OLD-PEND protected!

  // 6. Lazy wiring check across Settings, POS, Invoices & Materials
  const posSrc6 = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotPosTab.jsx"), "utf8");
  const invSrc6 = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotInvoicesTab.jsx"), "utf8");
  const setSrc6 = fs.readFileSync(path.join(ROOT, "src/features/mart/tabs/SettingsTab.jsx"), "utf8");
  const dSetSrc6 = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotSettingsTab.jsx"), "utf8");
  assert.ok(posSrc6.includes('import("../modals/DepotBundlesModal")') && posSrc6.includes("buildContractorPriceMemory"));
  assert.ok(invSrc6.includes('import("../modals/DepotBundlesModal")') && invSrc6.includes("buildContractorPriceMemory"));
  assert.ok(setSrc6.includes('import("../../../shared/components/system/SystemMaintenanceModal")'));
  assert.ok(dSetSrc6.includes('import("../../../shared/components/system/SystemMaintenanceModal")'));
});

test("Real iPhone PWA fixes: starter catalog image column, pinned modal footer, iOS date containment, mobile print preview, pure-Khmer invoices + accrued interest & Button spinner", () => {
  // 1. Bidirectional Khmer unit translation (EN -> KM and KM -> EN)
  assert.equal(formatDepotUnitLabel("Set", true), "ឈុត");
  assert.equal(formatDepotUnitLabel("Pcs", true), "ដុំ");
  assert.equal(formatDepotUnitLabel("Bag", true), "បាវ");
  assert.equal(formatDepotUnitLabel("Kg", true), "គីឡូ");
  assert.equal(formatDepotUnitLabel("ដុំ/ឈុត", true), "ឈុត");
  assert.equal(formatDepotUnitLabel("បាវ", false), "Bag");

  // 2. Starter Catalog uses schema-valid `image` column (never `image_url`), pinned `footer`, and depotApi normalizes `image_url -> image`
  const starterSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/modals/DepotStarterCatalogModal.jsx"),
    "utf8",
  );
  assert.equal(starterSrc.includes("image_url:"), false, "Starter Catalog must never send non-existent image_url column");
  assert.ok(starterSrc.includes("image: \"\"") && starterSrc.includes("is_active: true"));
  assert.ok(starterSrc.includes("footer="), "Starter Catalog confirm bar must be pinned via Modal footer prop");

  const depotApiSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/services/depotApi.js"), "utf8");
  assert.ok(depotApiSrc.includes("image_url: legacyImgUrl"));

  // Every single key of all 84 DEPOT_STARTER_CATALOG items must match a real column in depot_materials SQL!
  const allowedCols = new Set([
    "name",
    "sku",
    "category",
    "spec",
    "brand",
    "supplier",
    "image",
    "base_unit",
    "bulk_unit",
    "units_per_bulk",
    "stock_qty",
    "low_stock_threshold",
    "cost_usd",
    "retail_price_usd",
    "contractor_price_usd",
    "wholesale_price_usd",
    "bulk_price_usd",
    "price_sections",
    "is_active",
    "notes",
  ]);
  for (const item of DEPOT_STARTER_CATALOG) {
    for (const k of Object.keys(item)) {
      assert.ok(
        allowedCols.has(k),
        `Starter catalog item "${item.sku || item.name}" has unknown column "${k}" not in depot_materials SQL!`,
      );
    }
  }

  // 3. Modal pinned footer & Button real loading spinner
  const modalSrc = fs.readFileSync(path.join(ROOT, "src/shared/components/ui/Modal.jsx"), "utf8");
  assert.ok(modalSrc.includes("footer,") && modalSrc.includes("{footer && (") && modalSrc.includes("maxWidth"));
  const buttonSrc = fs.readFileSync(path.join(ROOT, "src/shared/components/ui/Button.jsx"), "utf8");
  assert.ok(
    buttonSrc.includes("loading = false") &&
      buttonSrc.includes("FiLoader") &&
      buttonSrc.includes("animate-spin") &&
      buttonSrc.includes("aria-busy"),
  );

  // 4. Real iOS WebKit date input overflow containment (CSS + Credit Book wrappers)
  const cssSrc = fs.readFileSync(path.join(ROOT, "src/style.css"), "utf8");
  assert.ok(
    cssSrc.includes('input[type="date"]') &&
      cssSrc.includes("-webkit-appearance: none") &&
      cssSrc.includes("max-width: 100%") &&
      cssSrc.includes("min-width: 0"),
  );
  const creditBookSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotCreditBookTab.jsx"),
    "utf8",
  );
  assert.ok(creditBookSrc.includes("min-w-0 overflow-hidden"));
  assert.ok(creditBookSrc.includes("shareOrDownloadDebtAgreementImage"));
  assert.ok(creditBookSrc.includes("accruedInterestUsd: acc.accruedInterestUsd"));

  // 5. Mobile / iOS PWA interactive Print & Share Preview Sheet
  const thermalSrc = fs.readFileSync(path.join(ROOT, "src/shared/utils/thermalPrinter.js"), "utf8");
  assert.ok(
    thermalSrc.includes("sophea-preview-bar") &&
      thermalSrc.includes("sophea-mobile-print-root") &&
      thermalSrc.includes('data-sophea-act="print"') &&
      thermalSrc.includes('data-sophea-act="share"'),
  );

  // 6. Pure-Khmer Invoices & Credit Statements + Accrued Interest + String customer_id matching (fixes NaN === NaN!)
  const printerSrc = readDepotPrinterBundle();
  assert.equal(
    printerSrc.includes("Number(o.customer_id) === Number(customer.id)"),
    false,
    "Must use String(o.customer_id) comparison so manual string accountKeys like name:raa never fail NaN === NaN!",
  );
  assert.ok(printerSrc.includes("String(o.customer_id ?? \"\") === cid"));
  assert.ok(printerSrc.includes("resolveOrderInterestInfo"));
  assert.ok(printerSrc.includes("ការប្រាក់កើតឡើង"));
  assert.ok(printerSrc.includes("shareOrDownloadDebtAgreementImage"));
  assert.equal(printerSrc.includes("CONTRACTOR STATEMENT"), false);
  assert.equal(printerSrc.includes("DEBT ACKNOWLEDGMENT &amp; REPAYMENT AGREEMENT"), false);

  // 7. Zero raw OS emojis in any updated UI component
  const uiFilesToCheck = [
    "src/shared/components/ui/Button.jsx",
    "src/shared/components/ui/Modal.jsx",
    "src/features/depot/modals/DepotStarterCatalogModal.jsx",
    "src/features/depot/tabs/DepotCreditBookTab.jsx",
    "src/features/depot/tabs/DepotInvoicesTab.jsx",
    "src/features/depot/tabs/DepotReportsTab.jsx",
    "src/features/depot/tabs/DepotSettingsTab.jsx",
    "src/features/depot/modals/DriverPickListModal.jsx",
    "src/features/depot/tabs/DepotPosTab.jsx",
  ];
  const emojiRe = /\p{Extended_Pictographic}/u;
  for (const rel of uiFilesToCheck) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.equal(emojiRe.test(src), false, `Unexpected raw emoji found in ${rel}`);
  }
});

test("Custom invoice prefix, printed bank account line, 1-tap Khmer invoice text copy & Batch Photo Upload Assistant", () => {
  // 1. Invoice prefix sanitization & document ID generation
  assert.equal(sanitizeInvoicePrefix("sl"), "SL");
  assert.equal(sanitizeInvoicePrefix("skl-01!"), "SKL01");
  assert.equal(sanitizeInvoicePrefix("x"), "DP"); // Too short -> fallback DP
  assert.equal(sanitizeInvoicePrefix(""), "DP");

  assert.ok(generateDepotDocId("invoice", "SL").startsWith("SL-"));
  assert.ok(generateDepotDocId("invoice", "skl").startsWith("SKL-"));
  assert.ok(generateDepotDocId("invoice", "").startsWith("DP-"));
  assert.ok(generateDepotDocId("quotation", "SL").startsWith("QT-"));

  const norm = normalizeDepotSettings({
    invoice_prefix: "sl!",
    bank_account_text: "  ABA: 000 123 456 (SOK LEANG)  ",
  });
  assert.equal(norm.invoice_prefix, "SL");
  assert.equal(norm.bank_account_text, "ABA: 000 123 456 (SOK LEANG)");

  // 2. Printer exposes formatDepotOrderPlainText & renders bankAccountText on A4/A5/PNG/Statements
  const printerSrc = readDepotPrinterBundle();
  assert.ok(printerSrc.includes("export function formatDepotOrderPlainText("));
  assert.ok(printerSrc.includes("bankAccountText"));
  assert.ok(printerSrc.includes("គណនីធនាគារ៖"));

  // 3. DepotSettingsTab exposes invoice_prefix & bank_account_text, and depotApi reads invoice_prefix
  const settingsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotSettingsTab.jsx"),
    "utf8",
  );
  assert.ok(settingsSrc.includes("invoice_prefix") && settingsSrc.includes("bank_account_text"));
  const depotApiSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/services/depotApi.js"), "utf8");
  assert.ok(depotApiSrc.includes("invoice_prefix"));

  // 4. 1-Tap Khmer Invoice Text Copy wired in DepotInvoicesTab & DepotPosTab
  const invSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotInvoicesTab.jsx"),
    "utf8",
  );
  const posSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotPosTab.jsx"),
    "utf8",
  );
  assert.ok(invSrc.includes("formatDepotOrderPlainText") && invSrc.includes("handleCopyOrderText"));
  assert.ok(posSrc.includes("formatDepotOrderPlainText") && posSrc.includes("copiedSaleText"));

  // 5. Lazy-loaded Batch Photo Upload Assistant wired in DepotMaterialsTab with pinned footer, camera capture & zero emojis
  const matSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotMaterialsTab.jsx"),
    "utf8",
  );
  assert.ok(
    matSrc.includes('import("../modals/DepotQuickPhotoModal")') && matSrc.includes("quickPhotoOpen"),
  );

  const photoSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/modals/DepotQuickPhotoModal.jsx"),
    "utf8",
  );
  assert.ok(
    photoSrc.includes('capture="environment"') &&
      photoSrc.includes("depotApi.uploadMaterialImage") &&
      photoSrc.includes("{ image: url }") &&
      photoSrc.includes("footer={footer}"),
  );
  assert.equal(photoSrc.includes("image_url:"), false);
  assert.equal(/\p{Extended_Pictographic}/u.test(photoSrc), false, "DepotQuickPhotoModal must stay emoji-free");
});

test("Mobile POS floating checkout safe-area elevation, unclipped quantity badge & Depot Material Quick Inspector", () => {
  // 1. Safe-area bottom offset utility prevents floating checkout banner hiding behind iOS bottom nav bar
  const cssSrc = fs.readFileSync(path.join(ROOT, "src/style.css"), "utf8");
  assert.ok(
    cssSrc.includes(".bottom-above-nav") &&
      cssSrc.includes("env(safe-area-inset-bottom") &&
      cssSrc.includes(".pb-mobile-nav"),
  );

  const layoutSrc = fs.readFileSync(
    path.join(ROOT, "src/shared/components/layout/AdminLayout.jsx"),
    "utf8",
  );
  assert.ok(layoutSrc.includes("pb-mobile-nav"));

  const posSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotPosTab.jsx"),
    "utf8",
  );
  assert.ok(posSrc.includes("bottom-above-nav inset-x-3 z-30"));
  assert.equal(posSrc.includes("bottom-[68px]"), false, "Must not hardcode 68px which collides with iOS Home Indicator nav bar");
  assert.ok(posSrc.includes('import("../modals/DepotMaterialInspectorModal")'));
  assert.ok(posSrc.includes("setInspectingMatId(mat.id)"));

  // 2. DepotMaterialInspectorModal matches Mart ProductQuickInspector (zoom lightbox, quick photo snap, SKU copy, quick price/stock edit, visibility, pinned footer & zero emojis)
  const inspSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/modals/DepotMaterialInspectorModal.jsx"),
    "utf8",
  );
  assert.ok(
    inspSrc.includes("setZoomed(true)") &&
      inspSrc.includes("FiMaximize2") &&
      inspSrc.includes("handleQuickPhotoUpload") &&
      inspSrc.includes("commitPrice") &&
      inspSrc.includes("commitStock") &&
      inspSrc.includes("handleToggleActive") &&
      inspSrc.includes("footer={pinnedFooter}"),
  );
  assert.equal(/\p{Extended_Pictographic}/u.test(inspSrc), false, "DepotMaterialInspectorModal must stay emoji-free");
  assert.equal(inspSrc.includes("blue-"), false, "DepotMaterialInspectorModal must use Sokleang Depot monochrome slate + amber theme (zero blue-)");

  // 3. DepotMaterialsTab wires click-to-inspect on both mobile cards and desktop rows
  const matSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotMaterialsTab.jsx"),
    "utf8",
  );
  assert.ok(
    matSrc.includes('import("../modals/DepotMaterialInspectorModal")') &&
      matSrc.includes("setInspectingMatId(mat.id)"),
  );
});

test("Clean dual-system folder architecture (shared / mart / depot), resilience guards, clean deps & zero broken imports", () => {
  // 1. Key modular roots & config files exist
  for (const rel of [
    "src/package.json",
    "jsconfig.json",
    "README.md",
    "scripts/lint.mjs",
    "src/shared/services/supabase.js",
    "src/shared/utils/lazyWithRetry.js",
    "src/shared/components/ui/ErrorBoundary.jsx",
    "src/features/mart/MartWorkspace.jsx",
    "src/features/mart/tabs/PosCashierTab.jsx",
    "src/features/depot/DepotWorkspace.jsx",
    "src/features/depot/tabs/DepotPosTab.jsx",
    "src/features/depot/utils/printer/common.js",
    "src/features/depot/utils/printer/posReceipts.js",
    "src/features/depot/utils/printer/invoices.js",
    "src/features/depot/utils/printer/creditBook.js",
    "src/features/depot/utils/printer/reportsAndCatalog.js",
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `Missing required file ${rel}`);
  }

  // 2. Legacy flat directories & obsolete root artifacts stay cleaned up
  for (const oldRel of [
    "src/components",
    "src/context",
    "src/hooks",
    "src/lib",
    "src/services",
    "src/utils",
    "src/data",
    "src/shared/services/supabase.ts",
    "generate-pdf.js",
    "SOPHEA_MART_Barcodes.pdf",
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, oldRel)), false, `Legacy artifact should not exist: ${oldRel}`);
  }

  // 3. Unused legacy Express/PDF backend packages removed from package.json
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  for (const unused of ["express", "bcryptjs", "cors", "dotenv", "jsonwebtoken", "pdfkit", "buffer"]) {
    assert.equal(Boolean(pkg.dependencies?.[unused]), false, `Unused dependency ${unused} should stay removed`);
  }
  assert.equal(Boolean(pkg.devDependencies?.nodemon), false, "Unused devDependency nodemon should stay removed");
  assert.ok(pkg.devDependencies?.["bakong-khqr"], "bakong-khqr test verifier must remain installed");
  assert.equal(pkg.scripts?.lint, "node scripts/lint.mjs");

  // 3b. Versioned Service Worker shell cache + offline Cambodia geo caching + /sw.js no-cache header
  const swSrc = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
  assert.match(swSrc, /CACHE_NAME = "sophea-mart-shell-v\d+"/);
  assert.ok(swSrc.includes("/data/kh-geo/"));
  const vercelRaw = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  const swHeaderRule = vercelRaw.headers?.find((h) => h.source === "/sw.js");
  assert.ok(swHeaderRule?.headers?.some((x) => x.key === "Cache-Control" && x.value.includes("no-cache")));

  // 3c. AdminDashboard stays a slim dual-workspace coordinator (<260 lines) & depotPrinter is a clean barrel
  const dashLines = fs.readFileSync(path.join(ROOT, "src/pages/AdminDashboard.jsx"), "utf8").split("\n").length;
  assert.ok(dashLines < 260, `AdminDashboard.jsx should stay slim (<260 lines), got ${dashLines}`);
  const dashCode = fs.readFileSync(path.join(ROOT, "src/pages/AdminDashboard.jsx"), "utf8");
  assert.ok(dashCode.includes('import("../features/mart/MartWorkspace")'));
  assert.ok(dashCode.includes('import("../features/depot/DepotWorkspace")'));
  const barrelLines = fs.readFileSync(path.join(ROOT, "src/features/depot/utils/depotPrinter.js"), "utf8").split("\n").length;
  assert.ok(barrelLines < 25, `depotPrinter.js should stay a clean barrel (<25 lines), got ${barrelLines}`);

  // 4. ErrorBoundary & lazyWithRetry wired across App, AdminDashboard & DepotWorkspace + emoji-free ErrorBoundary
  const errBoundarySrc = fs.readFileSync(
    path.join(ROOT, "src/shared/components/ui/ErrorBoundary.jsx"),
    "utf8",
  );
  assert.equal(/\p{Extended_Pictographic}/u.test(errBoundarySrc), false, "ErrorBoundary must stay emoji-free");
  for (const rel of [
    "src/App.jsx",
    "src/pages/AdminDashboard.jsx",
    "src/features/depot/DepotWorkspace.jsx",
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.ok(src.includes("ErrorBoundary"), `${rel} must wrap views in ErrorBoundary`);
    assert.ok(src.includes("lazyWithRetry"), `${rel} must use lazyWithRetry for chunk recovery`);
  }

  // 5. Path aliases configured in both vite.config.js & jsconfig.json
  const viteCfg = fs.readFileSync(path.join(ROOT, "vite.config.js"), "utf8");
  const jsCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "jsconfig.json"), "utf8"));
  for (const alias of ["@shared", "@mart", "@depot"]) {
    assert.ok(viteCfg.includes(`"${alias}"`), `vite.config.js missing alias ${alias}`);
    assert.ok(jsCfg.compilerOptions?.paths?.[`${alias}/*`], `jsconfig.json missing path ${alias}/*`);
  }

  // 6. Zero broken relative imports across every single .js/.jsx file in src/
  const allSrcFiles = [];
  const walkSrc = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walkSrc(full);
      else if (/\.(js|jsx)$/.test(e.name)) allSrcFiles.push(full);
    }
  };
  walkSrc(path.join(ROOT, "src"));
  assert.ok(allSrcFiles.length >= 98, `Expected >=98 JS/JSX modules in src, found ${allSrcFiles.length}`);

  const importPatterns = [
    /\b(?:import|export)\b[\s\S]*?\bfrom\s*["'](\.\.?\/[^"']+)["']/g,
    /^\s*import\s*["'](\.\.?\/[^"']+)["']/gm,
    /\bimport\s*\(\s*["'](\.\.?\/[^"']+)["']\s*\)/g,
  ];
  for (const file of allSrcFiles) {
    const code = fs.readFileSync(file, "utf8");
    const dir = path.dirname(file);
    for (const re of importPatterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(code)) !== null) {
        const spec = m[1];
        const base = path.resolve(dir, spec);
        const candidates = [base, `${base}.js`, `${base}.jsx`, `${base}.json`, `${base}.css`];
        const exists = candidates.some((c) => fs.existsSync(c));
        assert.equal(
          exists,
          true,
          `Broken relative import "${spec}" in ${path.relative(ROOT, file)}`,
        );
      }
    }
  }
});

test("Mart Product text[] array payload guard, 400/404 console fixes, legacy alert sound removal & upgraded Mart Credit Book", () => {
  // 1. formatProductPayloadForDb prevents PostgreSQL 22P02 malformed array literal: "" on text[] columns
  const arrPayload = formatProductPayloadForDb(
    { name: "Apsara Tea", sizes: "500g", variants: "" },
    { sizes_is_array: true, variants_is_array: true },
  );
  assert.deepEqual(arrPayload.sizes, ["500g"]);
  assert.deepEqual(arrPayload.variants, []);

  const forcedArr = formatProductPayloadForDb(
    { name: "Drink", sizes: "330ml, 500ml", variants: "  " },
    {},
    true,
  );
  assert.deepEqual(forcedArr.sizes, ["330ml", "500ml"]);
  assert.deepEqual(forcedArr.variants, []);

  const textPayload = formatProductPayloadForDb(
    { name: "Snack", sizes: ["500g"], variants: "" },
    { sizes_is_array: false, variants_is_array: false },
  );
  assert.equal(textPayload.sizes, "500g");
  assert.equal(textPayload.variants, "");

  // adminApi auto-retries on malformed array literal (22P02) & ProductFormModal uses pinned footer
  const adminApiSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/services/adminApi.js"),
    "utf8",
  );
  assert.ok(adminApiSrc.includes("isMalformedArrayError") && adminApiSrc.includes("markProductTagArraysSupported"));
  const prodFormSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/modals/ProductFormModal.jsx"),
    "utf8",
  );
  assert.ok(prodFormSrc.includes('form="mart-product-form"') && prodFormSrc.includes("footer={"));

  // 2. Eliminated Mart 400/404 queries (order_items.created_at & missing optional Orders columns)
  const expModalSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/modals/MartExpiryMarkdownModal.jsx"),
    "utf8",
  );
  assert.equal(expModalSrc.includes('.select("product_id, created_at")'), false);

  const analyticsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/services/analyticsApi.js"),
    "utf8",
  );
  assert.ok(analyticsSrc.includes('.select("*", { count: "exact" })'));
  assert.ok(analyticsSrc.includes("sophea_rpc_dash_missing"));

  // 3. Obsolete online-storefront GlobalAudioAlerts & audio files removed cleanly
  for (const removed of [
    "src/shared/components/system/GlobalAudioAlerts.jsx",
    "public/admin-alert.wav",
    "public/customer-alert.mp3",
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, removed)), false, `Legacy audio file should stay removed: ${removed}`);
  }
  const appSrc = fs.readFileSync(path.join(ROOT, "src/App.jsx"), "utf8");
  assert.equal(appSrc.includes("GlobalAudioAlerts"), false);

  // 4. Upgraded Sophea Mart Credit Book helpers: phone metadata, overdue aging & customer grouping
  const descWithPhone = composeMartCreditDesc("2x Rice 5kg [POS-1001]", "012 345 678");
  assert.equal(extractMartCreditPhone(descWithPhone), "012 345 678");
  assert.equal(stripMartCreditMeta(descWithPhone), "2x Rice 5kg [POS-1001]");
  assert.equal(extractLinkedOrderId(descWithPhone), "POS-1001");

  const overdue = getMartCreditOverdueInfo(
    { status: "Unpaid", due_date: "2026-12-20" },
    "2026-12-24",
  );
  assert.equal(overdue.isOverdue, true);
  assert.equal(overdue.overdueDays, 4);
  assert.equal(overdue.bucket, "overdue");

  const dueToday = getMartCreditOverdueInfo(
    { status: "Unpaid", due_date: "2026-12-24" },
    "2026-12-24",
  );
  assert.equal(dueToday.isOverdue, false);
  assert.equal(dueToday.bucket, "due_today");

  const groups = groupMartCreditsByCustomer(
    [
      {
        id: 1,
        customer_name: "Sokha",
        items_desc: composeMartCreditDesc("Rice 5kg", "012 111 222"),
        total_usd: 15,
        due_date: "2026-12-20",
        status: "Unpaid",
        created_at: "2026-12-10T05:00:00Z",
      },
      {
        id: 2,
        customer_name: "sokha",
        items_desc: "Water 1 case",
        total_usd: 5,
        due_date: "2026-12-28",
        status: "Unpaid",
        created_at: "2026-12-22T05:00:00Z",
      },
      {
        id: 3,
        customer_name: "Dara",
        items_desc: "Milk",
        total_usd: 10,
        due_date: "2026-12-24",
        status: "Paid",
        created_at: "2026-12-15T05:00:00Z",
      },
    ],
    "2026-12-24",
  );
  assert.equal(groups.length, 2);
  assert.equal(groups[0].customerName, "Sokha");
  assert.equal(groups[0].phone, "012 111 222");
  assert.equal(groups[0].unpaidTotalUsd, 20);
  assert.equal(groups[0].unpaidCount, 2);
  assert.equal(groups[0].overdueCount, 1);
  assert.equal(groups[0].maxOverdueDays, 4);
  assert.equal(groups[1].customerName, "Dara");
  assert.equal(groups[1].paidTotalUsd, 10);

  // 5. CustomerCredits.jsx is mobile-first (cards on <lg), supports grouped FIFO, printable receipt & zero raw emojis
  const credSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/tabs/CustomerCredits.jsx"),
    "utf8",
  );
  assert.ok(credSrc.includes("groupMartCreditsByCustomer"));
  assert.ok(credSrc.includes("lg:hidden") && credSrc.includes("hidden lg:block"));
  assert.ok(credSrc.includes("printMartCustomerStatement") && credSrc.includes("printMartPaymentReceipt"));
  assert.ok(credSrc.includes("openGroupSettlement") && credSrc.includes("handleSendUnpaidSummaryTelegram"));
  assert.equal(/\p{Extended_Pictographic}/u.test(credSrc), false, "CustomerCredits.jsx must stay emoji-free");
});

test("Mart Mobile Order Cards, Quick Photo Assistant & Bulk Category Price Updater", () => {
  // 1. Bulk Category Price Updater math (USD amount, Percent, Case Price scaling & below-cost alerts)
  const sampleProds = [
    {
      id: 1,
      name: "Angkor Beer 330ml",
      category: "ភេសជ្ជៈ",
      price: 0.75,
      cost_price: 0.55,
      case_pack_qty: 24,
      case_price: 16.5,
    },
    {
      id: 2,
      name: "Apsara Tea 500g",
      category: "កាហ្វេ និងតែ",
      price: 5.0,
      cost_price: 4.5,
      case_pack_qty: 1,
      case_price: null,
    },
  ];

  const drinkUp = computeMartBulkPriceUpdates(sampleProds, {
    category: "ភេសជ្ជៈ",
    mode: "amount_usd",
    value: 0.1,
    roundingStep: 0.05,
    includeCasePrice: true,
  });
  assert.equal(drinkUp.affectedCount, 1);
  assert.equal(drinkUp.belowCostCount, 0);
  assert.equal(drinkUp.updates[0].nextPrice, 0.85);
  assert.equal(drinkUp.updates[0].nextCasePrice, 18.9); // 16.5 + 0.10 * 24

  const pctDrop = computeMartBulkPriceUpdates(sampleProds, {
    category: "កាហ្វេ និងតែ",
    mode: "percent",
    value: -20,
    roundingStep: 0.05,
  });
  assert.equal(pctDrop.affectedCount, 1);
  assert.equal(pctDrop.updates[0].nextPrice, 4.0);
  assert.equal(pctDrop.belowCostCount, 1); // $4.00 < $4.50 cost!
  assert.equal(pctDrop.updates[0].isBelowCost, true);

  // 2. OrdersTab has responsive Mobile-First Cards (<lg) + Desktop Table (>=lg)
  const ordersSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/tabs/OrdersTab.jsx"),
    "utf8",
  );
  assert.ok(ordersSrc.includes("lg:hidden divide-y") && ordersSrc.includes("hidden lg:block overflow-x-auto"));

  // 3. MartQuickPhotoModal & MartBulkPriceModal exist with pinned footers, camera capture & zero emojis
  const photoSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/modals/MartQuickPhotoModal.jsx"),
    "utf8",
  );
  assert.ok(
    photoSrc.includes('capture="environment"') &&
      photoSrc.includes("adminApi.uploadProductImage") &&
      photoSrc.includes("footer={footer}"),
  );
  assert.equal(/\p{Extended_Pictographic}/u.test(photoSrc), false, "MartQuickPhotoModal must stay emoji-free");

  const bulkSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/modals/MartBulkPriceModal.jsx"),
    "utf8",
  );
  assert.ok(
    bulkSrc.includes("computeMartBulkPriceUpdates") &&
      bulkSrc.includes("footer={footer}") &&
      bulkSrc.includes("belowCostCount"),
  );
  assert.equal(/\p{Extended_Pictographic}/u.test(bulkSrc), false, "MartBulkPriceModal must stay emoji-free");

  // 4. Both modals are lazy-loaded in MartWorkspace & triggered from ProductsTable
  const wsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/MartWorkspace.jsx"),
    "utf8",
  );
  assert.ok(
    wsSrc.includes('import("./modals/MartQuickPhotoModal")') &&
      wsSrc.includes('import("./modals/MartBulkPriceModal")'),
  );
  const ptSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/tabs/ProductsTable.jsx"),
    "utf8",
  );
  assert.ok(ptSrc.includes("onOpenQuickPhotos") && ptSrc.includes("onOpenBulkPrices"));
});

test("Button form forwarding, Mart Credit PNG+KHQR invoices & Clearance original vs discount price badges", () => {
  // 1. Button.jsx forwards ...rest (fixes pinned-footer form submit buttons across all modals!)
  const btnSrc = fs.readFileSync(
    path.join(ROOT, "src/shared/components/ui/Button.jsx"),
    "utf8",
  );
  assert.ok(btnSrc.includes("...rest") && btnSrc.includes("{...rest}"));

  // Verify EVERY form="xyz" attribute in src/**/*.jsx has a matching id="xyz" in the same file
  const walkJsx = (dir) => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkJsx(full));
      else if (entry.name.endsWith(".jsx")) out.push(full);
    }
    return out;
  };
  let formBindingsChecked = 0;
  for (const file of walkJsx(path.join(ROOT, "src"))) {
    const src = fs.readFileSync(file, "utf8");
    for (const m of src.matchAll(/\bform="([^"]+)"/g)) {
      formBindingsChecked += 1;
      const formId = m[1];
      assert.ok(
        src.includes(`id="${formId}"`),
        `${path.relative(ROOT, file)} references form="${formId}" without matching id="${formId}"`,
      );
    }
  }
  assert.ok(formBindingsChecked >= 3, "Expected at least 3 pinned-footer form bindings verified");

  // 2. Clearance discount metadata helpers (zero SQL migration)
  const taggedDesc = attachClearanceMeta("Shelf A2", 8.5, 25);
  assert.equal(stripClearanceMeta(taggedDesc), "Shelf A2");
  const disc1 = extractClearanceDiscount({ price: 6.4, description: taggedDesc });
  assert.equal(disc1.isDiscounted, true);
  assert.equal(disc1.originalPrice, 8.5);
  assert.equal(disc1.discountPct, 25);
  assert.equal(disc1.savedUsd, 2.1);

  // Re-markdown preserves the true original price ($8.50 -> $5.10 = -40%)
  const reTagged = attachClearanceMeta(taggedDesc, 6.4, 20);
  const disc2 = extractClearanceDiscount({ price: 5.1, description: reTagged });
  assert.equal(disc2.isDiscounted, true);
  assert.equal(disc2.originalPrice, 8.5);
  assert.equal(disc2.discountPct, 40);

  // Restoring price back to original auto-disables discount & strips tag on edit
  const restoredDisc = extractClearanceDiscount({ price: 8.5, description: reTagged });
  assert.equal(restoredDisc.isDiscounted, false);
  const reconciledKeep = reconcileClearanceDescription(
    "Shelf A2 updated",
    { price: 6.4, description: taggedDesc },
    6.4,
  );
  assert.ok(reconciledKeep.includes("[CLEARANCE:8.50:25]"));
  const reconciledReset = reconcileClearanceDescription(
    "Shelf A2 updated",
    { price: 6.4, description: taggedDesc },
    8.5,
  );
  assert.equal(reconciledReset, "Shelf A2 updated");

  // 3. Standard Khmer Mart Credit A4 & PNG+KHQR printer module
  const printerSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/utils/martCreditPrinter.js"),
    "utf8",
  );
  assert.ok(printerSrc.includes("export async function printMartCustomerStatement"));
  assert.ok(printerSrc.includes("export async function shareOrDownloadMartStatementImage"));
  assert.ok(printerSrc.includes("export function printMartPaymentReceipt"));
  assert.ok(printerSrc.includes("export async function shareOrDownloadMartPaymentReceiptImage"));
  assert.ok(printerSrc.includes("@page { size: A4 portrait; margin: 0; }"));
  assert.ok(printerSrc.includes("buildDynamicKhqr") && printerSrc.includes("document.body.appendChild(link)"));
  assert.equal(/\p{Extended_Pictographic}/u.test(printerSrc), false, "martCreditPrinter.js must stay emoji-free");

  // 4. Thermal printer uses dynamic docTitle (no hardcoded Sokleang Print on Mart docs)
  const thermalSrc = fs.readFileSync(
    path.join(ROOT, "src/shared/utils/thermalPrinter.js"),
    "utf8",
  );
  assert.equal(thermalSrc.includes("<title>Sokleang Print</title>"), false);
  assert.ok(thermalSrc.includes("hasItemDiscount"));

  // 5. Mart UI wiring for PNG invoices & Clearance discount badges
  const credSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/tabs/CustomerCredits.jsx"),
    "utf8",
  );
  assert.ok(credSrc.includes("shareOrDownloadMartStatementImage"));
  assert.ok(credSrc.includes("shareOrDownloadMartPaymentReceiptImage"));
  assert.ok(credSrc.includes("khqrConfig"));

  const wsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/MartWorkspace.jsx"),
    "utf8",
  );
  assert.ok(wsSrc.includes("khqrConfig={khqrConfig}"));

  const posSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/tabs/PosCashierTab.jsx"),
    "utf8",
  );
  assert.ok(posSrc.includes("extractClearanceDiscount") && posSrc.includes("originalPrice"));

  const ptSrc2 = fs.readFileSync(
    path.join(ROOT, "src/features/mart/tabs/ProductsTable.jsx"),
    "utf8",
  );
  assert.ok(ptSrc2.includes("extractClearanceDiscount"));

  const inspSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/modals/ProductQuickInspector.jsx"),
    "utf8",
  );
  assert.ok(inspSrc.includes("extractClearanceDiscount") && inspSrc.includes("stripClearanceMeta"));

  const clearModalSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/modals/MartExpiryMarkdownModal.jsx"),
    "utf8",
  );
  assert.ok(
    clearModalSrc.includes("attachClearanceMeta") &&
      clearModalSrc.includes("handleRestoreOriginalPrices") &&
      clearModalSrc.includes("footer={modalFooter}"),
  );
});

test("Customer-safe KHQR official card presentation & Executive Financial Report A4 PDF / PNG", () => {
  // 1. Technical Bakong routing IDs (e.g. abaakhppxxx@abaa) are mapped to official bank labels & hidden from customers
  const abaView = getCustomerKhqrPresentation({
    bakong_account_id: "abaakhppxxx@abaa",
    merchant_name: "ASYA KRI",
  });
  assert.equal(abaView.merchantName, "ASYA KRI");
  assert.equal(abaView.bankLabel, "ABA Bank");
  assert.equal(abaView.subtitle, "ABA Bank • Bakong KHQR");
  assert.equal(abaView.subtitle.includes("@"), false);
  assert.equal(abaView.subtitle.toLowerCase().includes("abaakhppxxx"), false);

  const abaWithAcct = getCustomerKhqrPresentation({
    bakong_account_id: "abaakhppxxx@abaa",
    merchant_name: "ASYA KRI",
    account_information: "001234567",
  });
  assert.equal(abaWithAcct.accountNumber, "001 234 567");
  assert.equal(abaWithAcct.subtitle, "ABA Bank • 001 234 567");

  const acledaView = getCustomerKhqrPresentation({
    bakong_account_id: "shop@aclb",
    merchant_name: "SOPHEA MART",
  });
  assert.equal(acledaView.bankLabel, "ACLEDA Bank");

  // 2. Credit invoices & POS customer QR use official KHQR styling and never print raw bakong_account_id to customers
  const creditPrinterSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/utils/martCreditPrinter.js"),
    "utf8",
  );
  assert.ok(
    creditPrinterSrc.includes("getCustomerKhqrPresentation") &&
      creditPrinterSrc.includes("#e1232e") &&
      creditPrinterSrc.includes("khqr-bar"),
  );
  assert.equal(
    creditPrinterSrc.includes("qrMeta?.accountId"),
    false,
    "Credit invoice HTML must not render raw Bakong routing accountId to customers",
  );

  const posSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/tabs/PosCashierTab.jsx"),
    "utf8",
  );
  assert.ok(posSrc.includes("getCustomerKhqrPresentation") && posSrc.includes("bg-[#e1232e]"));
  assert.equal(
    posSrc.includes("{khqrCfg.bakong_account_id}"),
    false,
    "POS customer QR display must not expose raw Bakong routing ID",
  );

  // 3. Financial Reports Tab uses dedicated Executive A4 PDF & 2x PNG engine (no raw window.print)
  const finPrinterSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/utils/martFinancialPrinter.js"),
    "utf8",
  );
  assert.ok(finPrinterSrc.includes("export function printMartFinancialReport"));
  assert.ok(finPrinterSrc.includes("export async function shareOrDownloadMartFinancialReportImage"));
  assert.ok(finPrinterSrc.includes("@page { size: A4 portrait; margin: 0; }"));
  assert.ok(finPrinterSrc.includes("printHtmlIsolated") && finPrinterSrc.includes("document.body.appendChild(link)"));
  assert.equal(/\p{Extended_Pictographic}/u.test(finPrinterSrc), false, "martFinancialPrinter.js must stay emoji-free");

  const finTabSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/tabs/FinancialReportsTab.jsx"),
    "utf8",
  );
  assert.ok(
    finTabSrc.includes("printMartFinancialReport") &&
      finTabSrc.includes("shareOrDownloadMartFinancialReportImage"),
  );
  assert.equal(
    finTabSrc.includes("window.print()"),
    false,
    "FinancialReportsTab must use dedicated A4 accounting print instead of raw window.print()",
  );
});

test("Sokleang Depot Agricultural/Livestock categories, 112-item catalog & Phone Booking workflow", () => {
  // 1. 5 new Agriculture & Livestock categories + units + presets + starter items (17 categories total)
  assert.equal(DEPOT_CATEGORIES.length, 17);
  const agriDbValues = [
    "ពូជស្រូវ & គ្រាប់ពូជ",
    "ជីកសិកម្ម & ជីបំប៉ន",
    "ថ្នាំស្មៅ & ថ្នាំសម្លាប់សត្វល្អិត",
    "ចំណីសត្វ (មាន់ ទា ជ្រូក ត្រី)",
    "ឧបករណ៍កសិកម្ម & ធុងបាញ់ថ្នាំ",
  ];
  for (const cat of agriDbValues) {
    assert.ok(DEPOT_CATEGORIES.some((c) => c.dbValue === cat), `Missing category ${cat}`);
    assert.ok(DEPOT_CATEGORY_PRESETS[cat], `Missing preset for ${cat}`);
    assert.ok(
      DEPOT_STARTER_CATALOG.some((item) => item.category === cat),
      `Missing starter items for ${cat}`,
    );
  }
  assert.ok(DEPOT_BASE_UNITS.some((u) => u.value === "ដប"));
  assert.ok(DEPOT_BASE_UNITS.some((u) => u.value === "កញ្ចប់"));
  assert.ok(DEPOT_QUICK_SECTION_TEMPLATES.feed_bag && DEPOT_QUICK_SECTION_TEMPLATES.agri_bottle);
  assert.ok(DEPOT_STARTER_CATALOG.length >= 112);

  // Chicken feed fractional pricing (1kg / 5kg / 10kg / 1 bag) calculates accurately
  const chickenFeed = DEPOT_STARTER_CATALOG.find((i) => i.sku === "FD-CHK2");
  assert.ok(chickenFeed);
  const fiveKgFeed = computeDepotLineItem({
    material: chickenFeed,
    sectionId: "kg5",
    qty: 2,
    priceTier: "retail",
  });
  assert.equal(fiveKgFeed.base_qty_ordered, 0.33);
  assert.equal(fiveKgFeed.line_total_usd, 6.5);

  // 2. Phone Booking pure helpers (BK-... prefix, metadata encode/decode/strip, reserved stock, urgency & summary)
  assert.ok(generateDepotDocId("booking").startsWith("BK-"));
  assert.equal(DEPOT_BOOKING_TIME_SLOTS.length, 4);

  const composed = composeDepotBookingNotes("ដាក់ពូជស្រូវនៅកន្លែងស្ងួត", {
    stage: "packing",
    fulfillment: "delivery",
    scheduledDate: "2026-12-26",
    scheduledTime: "15:30",
    timeSlot: "afternoon",
    depositUsd: 25,
    depositMethod: "bank",
    packedIndexes: [0, 0, 2],
    driverName: "បង ធី",
  });
  assert.equal(stripDepotBookingMeta(composed), "ដាក់ពូជស្រូវនៅកន្លែងស្ងួត");

  const activeBookingToday = {
    id: "BK-20261225-10001",
    doc_type: "quotation",
    status: "quoted",
    total_usd: 120,
    delivery_status: "pending",
    notes: composeDepotBookingNotes("ខលមុនដល់", {
      stage: "ready",
      fulfillment: "delivery",
      scheduledDate: "2026-12-25",
      depositUsd: 30,
      packedIndexes: [0],
    }),
    items: [{ material_id: 101, qty_ordered: 10, base_qty_ordered: 10 }],
  };
  const overdueBooking = {
    id: "BK-20261224-10002",
    doc_type: "quotation",
    status: "quoted",
    total_usd: 45,
    delivery_status: "pickup",
    notes: composeDepotBookingNotes("", {
      stage: "pending",
      fulfillment: "pickup",
      scheduledDate: "2026-12-24",
      depositUsd: 10,
    }),
    items: [{ material_id: 101, qty_ordered: 5, base_qty_ordered: 5 }],
  };
  const convertedBooking = {
    id: "BK-20261223-10003",
    doc_type: "invoice",
    status: "completed",
    total_usd: 80,
    paid_usd: 80,
    notes: composeDepotBookingNotes("", { stage: "converted", fulfillment: "pickup", scheduledDate: "2026-12-23" }),
    items: [{ material_id: 101, qty_ordered: 20, base_qty_ordered: 20 }],
  };
  const cancelledBooking = {
    id: "BK-20261222-10004",
    doc_type: "quotation",
    status: "voided",
    total_usd: 50,
    notes: composeDepotBookingNotes("", { stage: "cancelled", fulfillment: "pickup", scheduledDate: "2026-12-22" }),
    items: [{ material_id: 101, qty_ordered: 7, base_qty_ordered: 7 }],
  };

  assert.equal(isDepotBookingOrder(activeBookingToday), true);
  assert.equal(isActiveDepotBooking(activeBookingToday), true);
  assert.equal(isActiveDepotBooking(convertedBooking), false);
  assert.equal(isActiveDepotBooking(cancelledBooking), false);

  const parsedMeta = extractDepotBookingMeta({ doc_type: "quotation", status: "quoted", notes: composed });
  assert.equal(parsedMeta.stage, "packing");
  assert.equal(parsedMeta.fulfillment, "delivery");
  assert.equal(parsedMeta.depositUsd, 25);
  assert.deepEqual(parsedMeta.packedIndexes, [0, 2]);
  assert.equal(parsedMeta.driverName, "បង ធី");

  // Reserved stock counts ONLY active unconverted bookings (10 + 5 = 15, excluding converted 20 & cancelled 7)
  const reservedMap = computeReservedStockByMaterial([
    activeBookingToday,
    overdueBooking,
    convertedBooking,
    cancelledBooking,
  ]);
  assert.equal(reservedMap.get(101), 15);

  assert.equal(getDepotBookingUrgency(overdueBooking, "2026-12-25"), "overdue");
  assert.equal(getDepotBookingUrgency(activeBookingToday, "2026-12-25"), "today");
  assert.equal(getDepotBookingUrgency(convertedBooking, "2026-12-25"), "converted");
  assert.equal(getDepotBookingUrgency(cancelledBooking, "2026-12-25"), "cancelled");

  const summary = buildDepotBookingSummary(
    [activeBookingToday, overdueBooking, convertedBooking, cancelledBooking],
    "2026-12-25",
  );
  assert.equal(summary.activeCount, 2);
  assert.equal(summary.todayCount, 1);
  assert.equal(summary.overdueCount, 1);
  assert.equal(summary.readyCount, 1);
  assert.equal(summary.pickupCount, 1);
  assert.equal(summary.deliveryCount, 1);
  assert.equal(summary.convertedCount, 1);
  assert.equal(summary.cancelledCount, 1);
  assert.equal(summary.activeValueUsd, 165);
  assert.equal(summary.depositsHeldUsd, 40);

  // 3. API, Printers (emoji-free + metadata stripped on invoices), & UI Wiring checks
  const apiSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/services/depotApi.js"),
    "utf8",
  );
  assert.ok(
    apiSrc.includes("async createBooking(") &&
      apiSrc.includes("async updateBooking(") &&
      apiSrc.includes("async cancelBooking(") &&
      apiSrc.includes("async convertBookingToInvoice("),
  );

  const bkPrinterSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/utils/printer/bookings.js"),
    "utf8",
  );
  assert.ok(
    bkPrinterSrc.includes("export function printDepotBookingSlip") &&
      bkPrinterSrc.includes("export async function shareOrDownloadDepotBookingImage") &&
      bkPrinterSrc.includes("export function formatDepotBookingTelegram") &&
      bkPrinterSrc.includes("export function formatDepotBookingCustomerText") &&
      bkPrinterSrc.includes("[ដេប៉ូ សុខលាង • SOKLEANG DEPOT]"),
  );
  assert.equal(/\p{Extended_Pictographic}/u.test(bkPrinterSrc), false, "printer/bookings.js must stay emoji-free");

  const invPrinterSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/utils/printer/invoices.js"),
    "utf8",
  );
  assert.ok(invPrinterSrc.includes("stripDepotBookingMeta"));

  const bkTabSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotBookingsTab.jsx"),
    "utf8",
  );
  assert.ok(
    bkTabSrc.includes("handleToggleItemPacked") &&
      bkTabSrc.includes("handleConfirmConvert") &&
      bkTabSrc.includes("CambodiaLocationPicker") &&
      bkTabSrc.includes("footer={bookingBuilderFooter}"),
  );
  assert.equal(/\p{Extended_Pictographic}/u.test(bkTabSrc), false, "DepotBookingsTab.jsx must stay emoji-free");

  const wsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/DepotWorkspace.jsx"),
    "utf8",
  );
  assert.ok(wsSrc.includes("DepotBookingsTab") && wsSrc.includes("activeBookingsCount"));

  const layoutSrc = fs.readFileSync(
    path.join(ROOT, "src/shared/components/layout/AdminLayout.jsx"),
    "utf8",
  );
  assert.ok(layoutSrc.includes('id: "depot_bookings"') && layoutSrc.includes("depotActiveBookingsCount"));

  const invTabSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotInvoicesTab.jsx"),
    "utf8",
  );
  assert.ok(invTabSrc.includes("isActiveDepotBooking") && invTabSrc.includes("onOpenBookings"));

  const matTabSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotMaterialsTab.jsx"),
    "utf8",
  );
  assert.ok(matTabSrc.includes("computeReservedStockByMaterial"));
});

test("Depot Booking upgrades: seasonal pre-order demand shortfall, $0-deposit hold expiry, ready notify, list photos & daily Telegram digest", () => {
  // 1. $0-deposit stale hold expiry rule (paid deposits are NEVER flagged stale!)
  const staleNoDep = {
    id: "BK-20261220-001",
    doc_type: "quotation",
    status: "quoted",
    customer_name: "ពូ សុខ",
    customer_phone: "012 111 222",
    total_usd: 225,
    notes: composeDepotBookingNotes("កក់ពូជស្រូវ", {
      stage: "pending",
      fulfillment: "pickup",
      scheduledDate: "2026-12-21",
      depositUsd: 0,
    }),
    items: [{ material_id: 501, name: "ពូជស្រូវ OM5451", sale_unit: "បាវ", base_unit: "បាវ", qty_ordered: 10, base_qty_ordered: 10, line_total_usd: 225 }],
  };
  const paidOverdue = {
    id: "BK-20261210-002",
    doc_type: "quotation",
    status: "quoted",
    customer_name: "បង ដារ៉ា",
    customer_phone: "097 555 666",
    site_location: "ឃុំដូនកឹង, ស្រុកកំចាយមារ, ខេត្តព្រៃវែង",
    total_usd: 1687.5,
    notes: composeDepotBookingNotes("", {
      stage: "ready",
      fulfillment: "delivery",
      scheduledDate: "2026-12-15",
      depositUsd: 200,
      driverName: "បង ធី",
      referencePhotos: [
        { url: "https://example.supabase.co/storage/v1/object/public/product-images/list1.webp", label: "បញ្ជីដៃ", addedAt: "2026-12-10" },
        { url: "https://example.supabase.co/storage/v1/object/public/product-images/list2.webp", label: "Messenger", addedAt: "2026-12-10" },
      ],
    }),
    items: [
      { material_id: 501, name: "ពូជស្រូវ OM5451", sale_unit: "បាវ", base_unit: "បាវ", qty_ordered: 75, base_qty_ordered: 75, line_total_usd: 1687.5 },
      { material_id: 502, name: "ស៊ីម៉ង់ត៍ Camel", sale_unit: "បាវ", base_unit: "បាវ", qty_ordered: 20, base_qty_ordered: 20, line_total_usd: 97 },
    ],
  };
  const recentNoDep = {
    id: "BK-20261224-003",
    doc_type: "quotation",
    status: "quoted",
    total_usd: 50,
    notes: composeDepotBookingNotes("", {
      stage: "pending",
      fulfillment: "pickup",
      scheduledDate: "2026-12-23",
      depositUsd: 0,
    }),
    items: [],
  };

  const staleExp = getDepotBookingExpiryInfo(staleNoDep, "2026-12-25", 3);
  assert.equal(staleExp.daysOverdue, 4);
  assert.equal(staleExp.hasDeposit, false);
  assert.equal(staleExp.isStaleNoDeposit, true);

  const paidExp = getDepotBookingExpiryInfo(paidOverdue, "2026-12-25", 3);
  assert.equal(paidExp.daysOverdue, 10);
  assert.equal(paidExp.hasDeposit, true);
  assert.equal(paidExp.isStaleNoDeposit, false, "Paid deposit bookings must NEVER be flagged for auto-release");

  const recentExp = getDepotBookingExpiryInfo(recentNoDep, "2026-12-25", 3);
  assert.equal(recentExp.daysOverdue, 2);
  assert.equal(recentExp.isStaleNoDeposit, false);

  const bkSummary = buildDepotBookingSummary([staleNoDep, paidOverdue, recentNoDep], "2026-12-25", 3);
  assert.equal(bkSummary.staleNoDepositCount, 1);

  // 2. Reference photos round-trip in booking metadata
  const metaWithPhotos = extractDepotBookingMeta(paidOverdue);
  assert.equal(metaWithPhotos.referencePhotos.length, 2);
  assert.equal(metaWithPhotos.referencePhotos[0].label, "បញ្ជីដៃ");

  // 3. Seasonal Pre-Order Demand & Shortfall Calculation (85 booked vs 60 stock -> shortfall +25!)
  const demand = computeBookingDemandByMaterial(
    [staleNoDep, paidOverdue],
    [
      { id: 501, name: "ពូជស្រូវ OM5451", sku: "SD-OM5451", base_unit: "បាវ", stock_qty: 60 },
      { id: 502, name: "ស៊ីម៉ង់ត៍ Camel", sku: "CM-CAMEL", base_unit: "បាវ", stock_qty: 50 },
    ],
  );
  assert.equal(demand.items.length, 2);
  assert.equal(demand.totalShortfallCount, 1);
  // Shortfall item sorted first
  assert.equal(demand.items[0].materialId, 501);
  assert.equal(demand.items[0].totalReservedBaseQty, 85);
  assert.equal(demand.items[0].currentStockQty, 60);
  assert.equal(demand.items[0].shortfallQty, 25);
  assert.equal(demand.items[0].hasShortfall, true);
  assert.equal(demand.items[0].bookingCount, 2);
  // Second item has sufficient stock (50 - 20 = +30 free)
  assert.equal(demand.items[1].materialId, 502);
  assert.equal(demand.items[1].shortfallQty, 0);
  assert.equal(demand.items[1].netAvailableQty, 30);

  // 4. Ready Notify, Daily Digest & Demand Telegram/PlainText formatters (Khmer, Sokleang tagged, emoji-free)
  const readyDelivTxt = formatDepotBookingReadyNotifyText(paidOverdue);
  assert.ok(readyDelivTxt.includes("បង ដារ៉ា") && readyDelivTxt.includes("១០០%") && readyDelivTxt.includes("បង ធី"));
  const readyPickupTxt = formatDepotBookingReadyNotifyText(staleNoDep);
  assert.ok(readyPickupTxt.includes("ពូ សុខ") && readyPickupTxt.includes("មកទទួលយកនៅដេប៉ូ"));

  const digestTg = formatDepotDailyBookingsDigestTelegram([staleNoDep, paidOverdue], { todayKey: "2026-12-25" });
  assert.ok(digestTg.includes("[ដេប៉ូ សុខលាង • SOKLEANG DEPOT]") && digestTg.includes("សង្ខេបការកក់ទំនិញប្រចាំថ្ងៃ"));
  assert.ok(digestTg.includes("ពូ សុខ") && digestTg.includes("បង ដារ៉ា"));

  const demandTg = formatDepotBookingDemandTelegram(demand);
  assert.ok(demandTg.includes("ខ្វះ +25") && demandTg.includes("OM5451"));
  const demandPlain = formatDepotBookingDemandPlainText(demand);
  assert.equal(demandPlain.includes("<b>"), false);

  // 5. Server Daily Report, Orphan Storage Protection & UI Wiring Checks
  const dailyApiSrc = fs.readFileSync(path.join(ROOT, "api/daily-report.js"), "utf8");
  assert.ok(
    dailyApiSrc.includes("activeBookingsCount") &&
      dailyApiSrc.includes("staleNoDepositBookingsCount") &&
      dailyApiSrc.includes("ការកក់ទំនិញតាមទូរស័ព្ទ"),
  );

  const analyticsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/services/analyticsApi.js"),
    "utf8",
  );
  assert.ok(analyticsSrc.includes('select("items, notes")') && analyticsSrc.includes("referencePhotos"));

  const bkPrinterSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/utils/printer/bookings.js"),
    "utf8",
  );
  assert.equal(/\p{Extended_Pictographic}/u.test(bkPrinterSrc), false, "printer/bookings.js must stay emoji-free");

  const bkTabSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotBookingsTab.jsx"),
    "utf8",
  );
  assert.ok(
    bkTabSrc.includes("computeBookingDemandByMaterial") &&
      bkTabSrc.includes("getDepotBookingExpiryInfo") &&
      bkTabSrc.includes("handleNotifyCustomerReady") &&
      bkTabSrc.includes("handleSendDailyDigest") &&
      bkTabSrc.includes("handleUploadBuilderPhoto") &&
      bkTabSrc.includes("demandModalOpen"),
  );
  assert.equal(/\p{Extended_Pictographic}/u.test(bkTabSrc), false, "DepotBookingsTab.jsx must stay emoji-free");
});

test("Production go-live audit fixes: voidOrder/writeOff/conversion date/1-5yr fetchAll/note safety/Khmer qty & dates", () => {
  // 1. formatDepotQtyWithUnit avoids "1 ១ ខាំ" ambiguity while keeping "1 កំប៉ុង 1L" clean
  assert.equal(formatDepotQtyWithUnit(1, "១ ខាំ"), "1 × ១ ខាំ");
  assert.equal(formatDepotQtyWithUnit(2, "៥ គីឡូ"), "2 × ៥ គីឡូ");
  assert.equal(formatDepotQtyWithUnit(3, "10m"), "3 × 10m");
  assert.equal(formatDepotQtyWithUnit(1, "កំប៉ុង 1L"), "1 កំប៉ុង 1L");
  assert.equal(formatDepotQtyWithUnit(5, "បាវ"), "5 បាវ");

  // 2. formatCambodiaDateTime always renders authentic Khmer month names in KM mode (even on iOS Safari)
  const kmDate = formatCambodiaDateTime("2026-12-25T07:44:00Z", "km");
  assert.ok(kmDate.includes("ធ្នូ") && kmDate.includes("2026") && kmDate.includes("14:44"));
  const enDate = formatCambodiaDateTime("2026-12-25T07:44:00Z", "en");
  assert.ok(enDate.includes("2026"));

  // 3. appendDepotOrderNote preserves trailing [BOOKING:{...}] metadata even with long referencePhotos URLs
  const bookingNotes = composeDepotBookingNotes("អតិថិជនខលកក់", {
    stage: "converted",
    fulfillment: "delivery",
    scheduledDate: "2026-12-26",
    depositUsd: 25,
    referencePhotos: [
      {
        url: "https://example.supabase.co/storage/v1/object/public/product-images/very-long-handwritten-customer-list-photo-2026.webp",
        label: "រូបបញ្ជី",
        addedAt: "2026-12-25",
      },
    ],
  });
  const afterReturnNote = appendDepotOrderNote(
    bookingNotes,
    "[សងទំនិញ -$10.00: វីស ×2]",
    " | ",
    500,
  );
  assert.equal(
    stripDepotBookingMeta(afterReturnNote),
    "អតិថិជនខលកក់ | [សងទំនិញ -$10.00: វីស ×2]",
  );
  const metaStillIntact = extractDepotBookingMeta({
    doc_type: "invoice",
    status: "confirmed",
    notes: afterReturnNote,
  });
  assert.equal(metaStillIntact.depositUsd, 25);
  assert.equal(metaStillIntact.referencePhotos.length, 1);

  // 4. depotApi.js critical accounting & Free-Tier safeguards verified in source
  const apiSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/services/depotApi.js"),
    "utf8",
  );
  // 4a. recordMaterialDamageWriteOff calls addExpense (never nonexistent recordExpense!)
  assert.equal(apiSrc.includes("depotApi.recordExpense("), false);
  assert.ok(apiSrc.includes("await depotApi.addExpense({"));
  // 4b. voidOrder guards restock to invoice && !isLegacy AND cleans payments + dispatches
  assert.ok(
    apiSrc.includes("if (wasInvoice && !isLegacy)") &&
      apiSrc.includes('from("depot_payments").delete().eq("order_id", order.id)') &&
      apiSrc.includes('.update({ status: "cancelled" })'),
  );
  // 4c. deleteOrder cleans depot_deliveries too
  assert.ok(apiSrc.includes('from("depot_deliveries").delete().eq("order_id", id)'));
  // 4d. fetchAll loads >=1000 recent orders PLUS all open confirmed/quoted rows so 1-5yr debts never vanish
  assert.ok(apiSrc.includes('.in("status", ["confirmed", "quoted"])'));
  // 4e. Booking & Quotation conversion stamps real sale timestamp (created_at)
  assert.ok(apiSrc.includes("created_at: new Date().toISOString()"));
  // 4f. DepotPosTab has synchronous checkoutLockRef double-tap protection
  const depotPosSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotPosTab.jsx"),
    "utf8",
  );
  assert.ok(depotPosSrc.includes("checkoutLockRef.current"));
});

test("Workflow audit: custom item Enter/Save capture, Khmer digits, packing reconcile, prop contracts & adminApi.updateSetting", () => {
  // 1. parseDepotNumber & createCustomDepotLineItem handle Khmer numerals & commas cleanly
  assert.equal(parseDepotNumber("៣០"), 30);
  assert.equal(parseDepotNumber("១,២៥០.៥"), 1250.5);
  assert.equal(parseDepotNumber("", 1), 1);
  const khCustom = createCustomDepotLineItem({
    name: "ស្វាយ",
    unit: "បាវ",
    qty: "២",
    priceUsd: "៣០",
  });
  assert.equal(khCustom.name, "ស្វាយ");
  assert.equal(khCustom.sale_unit, "បាវ");
  assert.equal(khCustom.qty_ordered, 2);
  assert.equal(khCustom.unit_price_usd, 30);
  assert.equal(khCustom.line_total_usd, 60);
  assert.equal(khCustom.is_custom, true);
  assert.equal(khCustom.material_id, null);

  // 2. reconcileBookingPackingState clamps stale indexes and downgrades "ready" when a new item is added
  const afterAdd = reconcileBookingPackingState([{ name: "ជី" }, { name: "ស្វាយ" }], [0], "ready");
  assert.deepEqual(afterAdd.packedIndexes, [0]);
  assert.equal(afterAdd.stage, "packing");

  const afterRemove = reconcileBookingPackingState([{ name: "ជី" }], [0, 1, 2], "packing");
  assert.deepEqual(afterRemove.packedIndexes, [0]);
  assert.equal(afterRemove.stage, "ready");

  const afterClear = reconcileBookingPackingState([{ name: "ស្វាយ" }], [2], "ready");
  assert.deepEqual(afterClear.packedIndexes, []);
  assert.equal(afterClear.stage, "pending");

  // 3. DepotBookingsTab custom item Enter-key + auto-include on Save + exact CambodiaLocationPicker & DriverPickListModal props
  const bkSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotBookingsTab.jsx"),
    "utf8",
  );
  assert.ok(bkSrc.includes("buildPendingCustomItem") && bkSrc.includes("handleCustomInputKeyDown"));
  assert.ok(bkSrc.includes("onSelectMeta={") && !bkSrc.includes("onDistrictSelected="));
  assert.ok(bkSrc.includes("onOrderUpdated={() => onReload?.(true)}") && !bkSrc.includes("onMarkedSent="));
  assert.equal(/\p{Extended_Pictographic}/u.test(bkSrc), false);

  // 4. DepotInvoicesTab custom item has Unit input, Enter-key capture & auto-include on Save
  const invSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotInvoicesTab.jsx"),
    "utf8",
  );
  assert.ok(
    invSrc.includes("buildPendingBuilderCustomLine") &&
      invSrc.includes("handleCustomLineKeyDown") &&
      invSrc.includes("setCustomLineUnit"),
  );

  // 5. depotApi.js NEVER calls nonexistent adminApi.setSetting (must use adminApi.updateSetting)
  const depotApiSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/services/depotApi.js"),
    "utf8",
  );
  assert.equal(/adminApi\s*\.\s*setSetting\b/.test(depotApiSrc), false);
  assert.ok(depotApiSrc.includes("reconcileBookingPackingState"));

  // 6. ConfirmModal & DepotMaterialsTab prop/catalog cleanups
  const supSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/components/DepotSupplierPayablesSection.jsx"),
    "utf8",
  );
  const credSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotCreditBookTab.jsx"),
    "utf8",
  );
  const matSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotMaterialsTab.jsx"),
    "utf8",
  );
  assert.equal(/\bdanger\n/.test(supSrc), false);
  assert.equal(/\bdanger\n/.test(credSrc), false);
  assert.ok(matSrc.includes("DEPOT_STARTER_CATALOG.length") && !matSrc.includes("(84)"));
});

test("Pre-deploy upgrades: 1-tap Promote Custom Item to Catalog & Official Phone Booking Deposit Receipts", () => {
  // 1. Category inference works accurately across Agriculture, Livestock & Construction Khmer/EN keywords
  assert.equal(guessDepotCategoryFromName("ពូជស្រូវសែនក្រអូប"), "Rice Seeds & Crop Seeds");
  assert.equal(guessDepotCategoryFromName("ជីអ៊ុយរ៉េ 46-0-0"), "Fertilizers & Soil");
  assert.equal(guessDepotCategoryFromName("ថ្នាំស្មៅបាញ់មុនដុះ"), "Herbicides & Insecticides");
  assert.equal(guessDepotCategoryFromName("ចំណីមាន់ស្រែ CP"), "Animal & Poultry Feed");
  assert.equal(guessDepotCategoryFromName("ធុងបាញ់ថ្នាំអគ្គិសនី 20L"), "Farming Tools & Sprayers");
  assert.equal(guessDepotCategoryFromName("ស៊ីម៉ង់ត៍ SCG"), "Cement & Mortar");
  assert.equal(guessDepotCategoryFromName("ដែកសំណង់ 12mm"), "Steel & Rebar");
  assert.equal(guessDepotCategoryFromName("ទុយោ PVC 90mm"), "Plumbing & PVC Pipes");
  assert.equal(guessDepotCategoryFromName("វីសបាញ់ស័ង្កសី"), "Hardware, Nails & Locks");
  assert.equal(guessDepotCategoryFromName("ដែកគោល 5 ហ៊ុន"), "Hardware, Nails & Locks");

  // 2. Official Khmer Deposit Receipt text formats partial & 100%-paid deposits cleanly with zero emojis
  const partialDepositBooking = {
    id: "BK-20261225-77777",
    doc_type: "quotation",
    status: "quoted",
    customer_name: "ពូ សុខា",
    customer_phone: "012 888 999",
    site_location: "ភូមិជូនកឹង, ឃុំជូនកឹង, ស្រុកកំចាយមារ, ខេត្តព្រៃវែង",
    subtotal_usd: 150,
    delivery_fee_usd: 5,
    total_usd: 155,
    created_at: "2026-12-25T09:00:00Z",
    items: [
      {
        name: "ជីអ៊ុយរ៉េ 46-0-0",
        qty_ordered: 5,
        sale_unit: "បាវ",
        unit_price_usd: 30,
        line_total_usd: 150,
      },
    ],
    notes: composeDepotBookingNotes("", {
      stage: "pending",
      fulfillment: "delivery",
      scheduledDate: "2026-12-26",
      timeSlot: "morning",
      depositUsd: 50,
      depositMethod: "bank",
    }),
  };
  const depositTxt = formatDepotBookingDepositText(partialDepositBooking, {
    depot_name_km: "ដេប៉ូលក់គ្រឿងសំណង់ សុខលាង",
    phone: "012 239 140",
    bank_account_text: "ABA: 000 123 456 (SOK LEANG)",
  });
  assert.ok(depositTxt.includes("បង្កាន់ដៃបញ្ជាក់ទទួលប្រាក់កក់"));
  assert.ok(depositTxt.includes("#BK-20261225-77777"));
  assert.ok(depositTxt.includes("ABA / KHQR") && depositTxt.includes("$50.00"));
  assert.ok(depositTxt.includes("នៅត្រូវទូទាត់ពេលទទួល") && depositTxt.includes("$105.00"));
  assert.ok(depositTxt.includes("ABA: 000 123 456"));
  assert.equal(/\p{Extended_Pictographic}/u.test(depositTxt), false);

  const fullDepositBooking = {
    ...partialDepositBooking,
    notes: composeDepotBookingNotes("", {
      stage: "ready",
      fulfillment: "pickup",
      scheduledDate: "2026-12-26",
      timeSlot: "afternoon",
      depositUsd: 155,
      depositMethod: "cash",
    }),
  };
  const fullTxt = formatDepotBookingDepositText(fullDepositBooking);
  assert.ok(fullTxt.includes("បានបង់កក់ពេញ ១០០%"));
  assert.ok(fullTxt.includes("សាច់ប្រាក់"));

  // 3. Component & printer wiring + zero-emoji checks
  const promoteModalSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/modals/DepotPromoteCustomItemModal.jsx"),
    "utf8",
  );
  assert.ok(promoteModalSrc.includes("depotApi.addMaterial") && promoteModalSrc.includes("guessDepotCategoryFromName"));
  assert.equal(/\p{Extended_Pictographic}/u.test(promoteModalSrc), false);

  const bkPrinterSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/utils/printer/bookings.js"),
    "utf8",
  );
  assert.ok(
    bkPrinterSrc.includes("export function printDepotBookingDepositReceipt") &&
      bkPrinterSrc.includes("export async function shareOrDownloadDepotBookingDepositReceiptImage") &&
      bkPrinterSrc.includes("getCustomerKhqrPresentation"),
  );
  assert.equal(/\p{Extended_Pictographic}/u.test(bkPrinterSrc), false);

  const bkTabSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotBookingsTab.jsx"),
    "utf8",
  );
  const invTabSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotInvoicesTab.jsx"),
    "utf8",
  );
  const wsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/DepotWorkspace.jsx"),
    "utf8",
  );
  assert.ok(
    bkTabSrc.includes("DepotPromoteCustomItemModal") &&
      bkTabSrc.includes("depositReceiptBooking") &&
      bkTabSrc.includes("shareOrDownloadDepotBookingDepositReceiptImage") &&
      bkTabSrc.includes("printDepotBookingDepositReceipt"),
  );
  assert.ok(invTabSrc.includes("DepotPromoteCustomItemModal"));
  assert.ok(wsSrc.includes("<DepotBookingsTab") && wsSrc.includes("isAdmin={isAdmin}"));
  assert.equal(/\p{Extended_Pictographic}/u.test(bkTabSrc), false);
});

test("Real ABA dual-currency KHQR default, exact-amount EMVCo verification & API/RLS security hardening", async () => {
  const { BakongKHQR } = require("bakong-khqr");
  const {
    DEFAULT_REAL_ABA_KHQR,
    DEFAULT_REAL_ABA_KHQR_STRING,
    buildDynamicKhqr,
    parseKhqrString,
    healKhqrConfigWithDefault,
    getCustomerKhqrPresentation,
  } = await import("../src/shared/utils/khqr.js");
  const { DEFAULT_KHQR_CONFIG } = await import("../src/shared/utils/storePrefs.js");
  const { DEFAULT_DEPOT_SETTINGS, getEffectiveDepotKhqrConfig } = await import(
    "../src/features/depot/utils/depotSettings.js"
  );
  const { computeProgressiveLockoutSeconds } = await import("../src/shared/utils/security.js");
  const apiSec = require("../api/_security.js");

  // 1. Real ABA Bank QR string parses BOTH KHR (010837563) and USD (500602067) from Tag 40
  assert.equal(BakongKHQR.verify(DEFAULT_REAL_ABA_KHQR_STRING).isValid, true);
  const parsed = parseKhqrString(DEFAULT_REAL_ABA_KHQR_STRING);
  assert.equal(parsed.error, null);
  assert.equal(parsed.data.bakong_account_id, "abaakhppxxx@abaa");
  assert.equal(parsed.data.merchant_name, "ASYA KRI");
  assert.equal(parsed.data.acquiring_bank, "ABA Bank");
  assert.equal(parsed.data.usd_account_information, "500602067");
  assert.equal(parsed.data.khr_account_information, "010837563");
  assert.equal(parsed.data.account_information, "500602067");

  // 2. Both Mart and Depot default to the real ABA Bank QR out of the box
  assert.equal(DEFAULT_KHQR_CONFIG.bakong_account_id, "abaakhppxxx@abaa");
  assert.equal(DEFAULT_KHQR_CONFIG.usd_account_information, "500602067");
  assert.equal(DEFAULT_DEPOT_SETTINGS.khqr.bakong_account_id, "abaakhppxxx@abaa");
  assert.equal(DEFAULT_DEPOT_SETTINGS.khqr.khr_account_information, "010837563");
  assert.equal(getEffectiveDepotKhqrConfig(null).merchant_name, "ASYA KRI");

  // 3. Dynamic exact-amount USD & KHR payloads route to the exact currency-matched ABA account
  //    and pass official NBC BakongKHQR CRC & TLV decoding even when Khmer text is passed!
  const usdRes = buildDynamicKhqr({
    bakongAccountID: DEFAULT_REAL_ABA_KHQR.bakong_account_id,
    merchantName: DEFAULT_REAL_ABA_KHQR.merchant_name,
    merchantCity: DEFAULT_REAL_ABA_KHQR.merchant_city,
    accountInformation: DEFAULT_REAL_ABA_KHQR.account_information,
    usdAccountInformation: DEFAULT_REAL_ABA_KHQR.usd_account_information,
    khrAccountInformation: DEFAULT_REAL_ABA_KHQR.khr_account_information,
    acquiringBank: DEFAULT_REAL_ABA_KHQR.acquiring_bank,
    amount: 48.75,
    currency: "USD",
    billNumber: "DP-20261227-999",
    storeLabel: "Sokleang Depot",
    purposeOfTransaction: "Depot ជាង ហា",
    expirationMinutes: 10080,
  });
  assert.equal(usdRes.error, null);
  assert.equal(BakongKHQR.verify(usdRes.qr).isValid, true);
  const usdDecoded = BakongKHQR.decode(usdRes.qr).data;
  assert.equal(usdDecoded.accountInformation, "500602067");
  assert.equal(usdDecoded.transactionCurrency, "840");
  assert.equal(usdDecoded.transactionAmount, "48.75");
  assert.equal(usdDecoded.merchantName, "ASYA KRI");

  const khrRes = buildDynamicKhqr({
    bakongAccountID: DEFAULT_REAL_ABA_KHQR.bakong_account_id,
    merchantName: DEFAULT_REAL_ABA_KHQR.merchant_name,
    merchantCity: DEFAULT_REAL_ABA_KHQR.merchant_city,
    accountInformation: DEFAULT_REAL_ABA_KHQR.account_information,
    usdAccountInformation: DEFAULT_REAL_ABA_KHQR.usd_account_information,
    khrAccountInformation: DEFAULT_REAL_ABA_KHQR.khr_account_information,
    acquiringBank: DEFAULT_REAL_ABA_KHQR.acquiring_bank,
    amount: 195000,
    currency: "KHR",
    billNumber: "POS-1001",
    storeLabel: "Sophea Mart",
  });
  assert.equal(khrRes.error, null);
  assert.equal(BakongKHQR.verify(khrRes.qr).isValid, true);
  const khrDecoded = BakongKHQR.decode(khrRes.qr).data;
  assert.equal(khrDecoded.accountInformation, "010837563");
  assert.equal(khrDecoded.transactionCurrency, "116");
  assert.equal(khrDecoded.transactionAmount, "195000");

  // 4. Auto-heals broken/placeholder legacy configs ("abababa") while preserving custom bank QRs
  const healedFake = healKhqrConfigWithDefault({ bakong_account_id: "abababa", merchant_name: "abababa" });
  assert.equal(healedFake.bakong_account_id, "abaakhppxxx@abaa");
  assert.equal(healedFake.merchant_name, "ASYA KRI");
  assert.equal(healedFake.usd_account_information, "500602067");

  const customBank = healKhqrConfigWithDefault({
    bakong_account_id: "sokleang_new@aclb",
    merchant_name: "SOKLEANG NEW",
    acquiring_bank: "ACLEDA Bank",
    account_information: "012239140",
  });
  assert.equal(customBank.bakong_account_id, "sokleang_new@aclb");
  assert.equal(customBank.merchant_name, "SOKLEANG NEW");
  assert.equal(
    getCustomerKhqrPresentation(DEFAULT_REAL_ABA_KHQR, "ASYA KRI", "USD").subtitle,
    "ABA Bank • USD: 500 602 067 • KHR: 010 837 563",
  );
  assert.equal(
    getCustomerKhqrPresentation({ ...DEFAULT_REAL_ABA_KHQR, qr_mode: "dynamic_amount" }, "ASYA KRI", "USD").subtitle,
    "ABA Bank • 500 602 067",
  );
  assert.equal(
    getCustomerKhqrPresentation({ ...DEFAULT_REAL_ABA_KHQR, qr_mode: "dynamic_amount" }, "ASYA KRI", "KHR").subtitle,
    "ABA Bank • 010 837 563",
  );

  // 5. Security hardening: Origin allowlist, rate limiter, JWT check, progressive lockout & Zero-Anon SQL
  assert.equal(apiSec.isAllowedRequestOrigin({ headers: { origin: "https://sopheamart.store", host: "sopheamart.store" } }), true);
  assert.equal(apiSec.isAllowedRequestOrigin({ headers: { origin: "https://evil-attacker.xyz", host: "sopheamart.store" } }), false);
  assert.equal(apiSec.isStructurallyValidJwt("not-a-jwt"), false);
  assert.equal(apiSec.isStructurallyValidJwt("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123456"), true);

  apiSec.resetRateLimitStore();
  assert.equal(apiSec.checkRateLimit("test:ip", { maxRequests: 2, windowMs: 10000, nowMs: 1000 }).allowed, true);
  assert.equal(apiSec.checkRateLimit("test:ip", { maxRequests: 2, windowMs: 10000, nowMs: 1500 }).allowed, true);
  assert.equal(apiSec.checkRateLimit("test:ip", { maxRequests: 2, windowMs: 10000, nowMs: 2000 }).allowed, false);
  apiSec.resetRateLimitStore();

  assert.equal(computeProgressiveLockoutSeconds(1), 60);
  assert.equal(computeProgressiveLockoutSeconds(2), 180);
  assert.equal(computeProgressiveLockoutSeconds(3), 300);

  const sqlHardening = fs.readFileSync(path.join(ROOT, "supabase/security_hardening_v2.sql"), "utf8");
  assert.ok(sqlHardening.includes("REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon"));
  assert.ok(sqlHardening.includes("REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon"));
  assert.ok(sqlHardening.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(sqlHardening.includes("staff_upload_store_buckets"));
  assert.equal(/CREATE\s+TABLE/i.test(sqlHardening), false, "Security hardening SQL must add zero new tables");

  const vercelCfg = fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8");
  assert.ok(vercelCfg.includes("X-Robots-Tag") && vercelCfg.includes("Cross-Origin-Opener-Policy"));
});

test("Depot auto-save customer sync, expanded Booking location picker, Cambodian Debt Agreement & Clear Trash safety", async () => {
  const {
    findMatchingDepotCustomer,
    isGenericWalkInCustomerName,
    extractRecentSavedLocations,
    computeDueDateFromCreditPeriod,
    computeAccruedCreditInterest,
    extractDepotCreditMeta,
    buildDepotCreditBook,
  } = await import("../src/features/depot/utils/depot.js");
  const { findTrashRecords } = await import("../src/shared/utils/backupPrefs.js");

  // 1. Auto-save customer matching & walk-in filtering
  assert.equal(isGenericWalkInCustomerName("អតិថិជនទូទៅ"), true);
  assert.equal(isGenericWalkInCustomerName("Walk-in"), true);
  assert.equal(isGenericWalkInCustomerName("ពូ សុខ ហេង"), false);

  const existingCusts = [
    { id: 10, name: "ជាង ហា", phone: "012 345 678", site_location: "ភូមិប្រមូលដុំ, ឃុំស្មោងខាងជើង, ស្រុកកំចាយមារ, ខេត្តព្រៃវែង" },
    { id: 11, name: "បង ដារ៉ា", phone: "", site_location: "ភូមិកណ្តាល, ខេត្តព្រៃវែង" },
  ];
  assert.equal(
    findMatchingDepotCustomer(existingCusts, { name: "ជាង ហា (ផ្សេង)", phone: "012345678" })?.id,
    10,
  );
  assert.equal(
    findMatchingDepotCustomer(existingCusts, { name: "បង ដារ៉ា", phone: "096777888" })?.id,
    11,
  );
  assert.equal(
    findMatchingDepotCustomer(existingCusts, { name: "ជាង ហា", phone: "099000111" }),
    null, // Distinct 7+ digit phone means a different person!
  );

  const locs = extractRecentSavedLocations(existingCusts, [
    { site_location: "មកយកនៅដេប៉ូផ្ទាល់", customer_name: "Skip Me" },
    { site_location: "ភូមិថ្មី, ស្រុកស្វាយអន្ទរ, ខេត្តព្រៃវែង", customer_name: "ពូ វុទ្ធី", customer_phone: "088111222" },
  ]);
  assert.equal(locs.length, 3);
  assert.equal(locs.some((l) => l.address.includes("មកយកនៅដេប៉ូផ្ទាល់")), false);

  // 2. Cambodian Credit Period auto-due & Interest-Free Grace Period math
  assert.equal(computeDueDateFromCreditPeriod("2026-01-01", 30), "2026-01-31");
  assert.equal(computeDueDateFromCreditPeriod("2026-01-01", 365), "2027-01-01");
  // Within 30-day grace period -> $0 interest; at 60 days elapsed (30 billable days) -> exact 1 month interest!
  assert.equal(
    computeAccruedCreditInterest({
      principalUsd: 1000,
      daysElapsed: 25,
      monthlyRatePct: 2,
      interestMode: "percent",
      gracePeriodDays: 30,
    }),
    0,
  );
  assert.equal(
    computeAccruedCreditInterest({
      principalUsd: 1000,
      daysElapsed: 60,
      monthlyRatePct: 2,
      interestMode: "percent",
      gracePeriodDays: 30,
    }),
    20,
  );

  const gracedOrder = {
    id: "CR-20261001-0001",
    doc_type: "invoice",
    status: "confirmed",
    customer_id: 10,
    customer_name: "ជាង ហា",
    total_usd: 1000,
    paid_usd: 0,
    payment_method: "credit",
    created_at: "2026-10-01T05:00:00Z",
    items: [
      {
        is_legacy_credit: true,
        name: "គ្រឿងសំណង់",
        qty_ordered: 1,
        unit_price_usd: 1000,
        line_total_usd: 1000,
        credit_meta: {
          nationalId: "012345678",
          gracePeriodDays: 30,
          creditTermLabel: "១ ឆ្នាំ",
          dueDate: "2027-10-01",
          interestMode: "percent",
          interestRateMonthly: 2,
        },
      },
    ],
  };
  assert.equal(extractDepotCreditMeta(gracedOrder).nationalId, "012345678");
  assert.equal(extractDepotCreditMeta(gracedOrder).gracePeriodDays, 30);
  const gracedBook = buildDepotCreditBook({
    customers: existingCusts,
    orders: [gracedOrder],
    payments: [],
    nowMs: Date.parse("2026-11-30T12:00:00+07:00"), // 60 days elapsed -> 30 billable days after 30d grace
    todayKey: "2026-11-30",
  });
  assert.equal(gracedBook.accounts[0].nationalId, "012345678");
  assert.equal(gracedBook.accounts[0].gracePeriodDays, 30);
  assert.equal(gracedBook.accounts[0].accruedInterestUsd, 20);

  // 3. Clear Trash scanner strictly targets ONLY voided/cancelled records and protects active/unpaid debts
  const trash = findTrashRecords({
    depotOrders: [
      { id: "BK-1", status: "voided", doc_type: "quotation" },
      { id: "DP-2", status: "voided", doc_type: "invoice" },
      { id: "CR-3", status: "confirmed", doc_type: "invoice", total_usd: 500, paid_usd: 0 },
      { id: "BK-4", status: "quoted", doc_type: "quotation" },
    ],
    martOrders: [
      { id: "ORD-1", status: "voided" },
      { id: "ORD-2", status: "cancelled" },
      { id: "ORD-3", status: "completed" },
      { id: "ORD-4", status: "pending" },
    ],
  });
  assert.equal(trash.cancelledBookings.length, 1);
  assert.equal(trash.voidedDepotInvoices.length, 1);
  assert.equal(trash.voidedMartOrders.length, 2);
  assert.equal(trash.totalTrashCount, 4);

  // 4. Component & Printer wiring checks (always-visible booking picker, Moul A4 agreement, auto-save, trash cleaner)
  const depotApiSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/services/depotApi.js"), "utf8");
  assert.ok(depotApiSrc.includes("async ensureDepotCustomer("));
  assert.ok(depotApiSrc.includes("async purgeVoidedDepotTrash("));

  const bookingsTabSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotBookingsTab.jsx"), "utf8");
  assert.equal(bookingsTabSrc.includes("<CambodiaLocationPicker\n                  compact"), false);
  assert.ok(bookingsTabSrc.includes("extractRecentSavedLocations"));
  assert.equal(/\p{Extended_Pictographic}/u.test(bookingsTabSrc), false);

  const creditPrinterSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/utils/printer/creditBook.js"), "utf8");
  assert.ok(creditPrinterSrc.includes('font-family: "Moul"') && creditPrinterSrc.includes('font-family: "Battambang"'));
  assert.ok(creditPrinterSrc.includes("@page { size: A4 portrait; margin: 0; }"));
  assert.ok(creditPrinterSrc.includes("ប្រការ ១") && creditPrinterSrc.includes("ប្រការ ៤"));

  const maintSrc = fs.readFileSync(path.join(ROOT, "src/shared/components/system/SystemMaintenanceModal.jsx"), "utf8");
  assert.ok(maintSrc.includes("findTrashRecords") && maintSrc.includes("clearSafeLocalBrowserCache") && maintSrc.includes("purgeVoidedDepotTrash"));
  assert.equal(/\p{Extended_Pictographic}/u.test(maintSrc), false);
});

test("Pre-deploy audit fixes: 18-table self-contained RLS, QR/debt photo shield, stable KHQR & live refresh", () => {
  // 1. security_hardening_v2.sql explicitly re-creates TO authenticated policies across ALL 18 Mart + Depot tables
  const sql = fs.readFileSync(path.join(ROOT, "supabase/security_hardening_v2.sql"), "utf8");
  const requiredTables = [
    "public.profiles",
    "public.products",
    'public."Orders"',
    "public.order_items",
    "public.customer_credits",
    "public.free_gifts",
    "public.store_settings",
    "public.store_expenses",
    "public.admin_audit_logs",
    "public.product_tombstones",
    "public.cashier_shifts",
    "public.depot_materials",
    "public.depot_customers",
    "public.depot_orders",
    "public.depot_deliveries",
    "public.depot_payments",
    "public.depot_stock_receipts",
    "public.depot_expenses",
  ];
  for (const tbl of requiredTables) {
    assert.ok(
      sql.includes(`ON ${tbl} FOR SELECT TO authenticated`),
      `Missing TO authenticated SELECT policy for ${tbl} in security_hardening_v2.sql`,
    );
  }

  // 2. Trash Cleaner protects store_settings custom QR photos & paginates historical depot_orders
  const analyticsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/services/analyticsApi.js"),
    "utf8",
  );
  assert.ok(analyticsSrc.includes('from("store_settings")') && analyticsSrc.includes("collectUrlsDeep"));
  assert.ok(analyticsSrc.includes("depotFrom < 10000"));

  // 3. Depot POS uses stable khqrSession (no inline Date.now() billNumber redraws) & supports Credit+Deposit KHQR
  const depotPosSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotPosTab.jsx"),
    "utf8",
  );
  assert.equal(depotPosSrc.includes("billNumber={`DP-${Date.now()"), false);
  assert.ok(depotPosSrc.includes("openPosKhqrModal") && depotPosSrc.includes('"credit_deposit"'));
  assert.equal(/\p{Extended_Pictographic}/u.test(depotPosSrc), false);

  const depotApiSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/services/depotApi.js"),
    "utf8",
  );
  assert.ok(depotApiSrc.includes('orderPayload.deposit_method === "bank"'));

  // 4. Live UI refresh after Trash Cleaner + USD ($1) / KHR live scan-test toggle in both Settings pages
  const maintSrc = fs.readFileSync(
    path.join(ROOT, "src/shared/components/system/SystemMaintenanceModal.jsx"),
    "utf8",
  );
  const depotWsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/DepotWorkspace.jsx"),
    "utf8",
  );
  const depotSetSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotSettingsTab.jsx"),
    "utf8",
  );
  const martSetSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/tabs/SettingsTab.jsx"),
    "utf8",
  );
  assert.ok(maintSrc.includes("onDataCleaned?.()"));
  assert.ok(depotWsSrc.includes("onReload={loadDepotData}"));
  assert.ok(depotSetSrc.includes("onDataCleaned={() => onReload?.(true)}"));
  assert.ok(depotSetSrc.includes("khqrPreviewCurrency") && martSetSrc.includes("khqrPreviewCurrency"));
  assert.equal(/\p{Extended_Pictographic}/u.test(depotSetSrc), false);
});

test("Real ABA bank QR verbatim mode + Tag 40 preservation, clean 1-page A4 Debt Agreement & editable rules modal", async () => {
  const {
    DEFAULT_REAL_ABA_KHQR,
    DEFAULT_REAL_ABA_KHQR_STRING,
    buildDynamicKhqr,
    isValidEmvKhqrString,
    resolveEffectiveQrMode,
    getCustomerKhqrPresentation,
  } = await import("../src/shared/utils/khqr.js");
  const { normalizeDepotSettings } = await import("../src/features/depot/utils/depotSettings.js");
  const {
    buildDefaultDebtAgreementRules,
    KHMER_AGREEMENT_RULE_PRESETS,
    toKhmerNumber,
  } = await import("../src/features/depot/utils/printer/creditBook.js");
  const { BakongKHQR } = await import("bakong-khqr");

  // 1. Default ABA personal Dual QR outputs the EXACT verbatim bank-issued EMVCo payload (100% ABA Mobile scannable!)
  assert.equal(isValidEmvKhqrString(DEFAULT_REAL_ABA_KHQR_STRING), true);
  assert.equal(resolveEffectiveQrMode(DEFAULT_REAL_ABA_KHQR), "verified_bank_qr");
  const exactRes = buildDynamicKhqr({
    bakongAccountID: DEFAULT_REAL_ABA_KHQR.bakong_account_id,
    merchantName: DEFAULT_REAL_ABA_KHQR.merchant_name,
    rawKhqrString: DEFAULT_REAL_ABA_KHQR.raw_khqr_string,
    qrMode: DEFAULT_REAL_ABA_KHQR.qr_mode,
    amount: 0.5,
    currency: "USD",
  });
  assert.equal(exactRes.error, null);
  assert.equal(exactRes.isExactBankQr, true);
  assert.equal(exactRes.qr, DEFAULT_REAL_ABA_KHQR_STRING);
  assert.equal(BakongKHQR.verify(exactRes.qr).isValid, true);

  // 2. When dynamic_amount mode is chosen with an ABA source QR, proprietary Tag 40 (abaP2P) is preserved!
  const dynTag40Res = buildDynamicKhqr({
    bakongAccountID: DEFAULT_REAL_ABA_KHQR.bakong_account_id,
    merchantName: DEFAULT_REAL_ABA_KHQR.merchant_name,
    usdAccountInformation: DEFAULT_REAL_ABA_KHQR.usd_account_information,
    khrAccountInformation: DEFAULT_REAL_ABA_KHQR.khr_account_information,
    acquiringBank: DEFAULT_REAL_ABA_KHQR.acquiring_bank,
    rawKhqrString: DEFAULT_REAL_ABA_KHQR.raw_khqr_string,
    qrMode: "dynamic_amount",
    amount: 12.5,
    currency: "USD",
  });
  assert.equal(dynTag40Res.error, null);
  assert.equal(dynTag40Res.isExactBankQr, false);
  assert.ok(dynTag40Res.qr.includes("0006abaP2P011265810F61831C"));
  assert.equal(BakongKHQR.verify(dynTag40Res.qr).isValid, true);

  // Dual accounts displayed cleanly below exact bank QR
  const pres = getCustomerKhqrPresentation(DEFAULT_REAL_ABA_KHQR, "ASYA KRI", "USD");
  assert.equal(pres.isExactBankQr, true);
  assert.ok(pres.dualAccountsLabel.includes("500 602 067") && pres.dualAccountsLabel.includes("010 837 563"));

  // 3. Clean 1-Page A4 Debt Agreement (zero dashed ornament, zero forced 297mm 2-page spill!)
  const creditPrinterSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/utils/printer/creditBook.js"),
    "utf8",
  );
  assert.equal(creditPrinterSrc.includes("❖ ━━━━━━ ❖"), false, "Top dashed ornament must be removed");
  assert.equal(creditPrinterSrc.includes("min-height: 297mm"), false, "Must not force 297mm min-height causing Page 2 spill");
  assert.equal(creditPrinterSrc.includes("min-height: 268mm"), false, "Must not force 268mm inner border height");

  // 4. Editable Debt Agreement Rules + Saved Depot Default Template
  assert.equal(toKhmerNumber(5), "៥");
  assert.ok(KHMER_AGREEMENT_RULE_PRESETS.length >= 3);
  const stdRules = buildDefaultDebtAgreementRules({
    name: "ជាង ហា",
    balanceDueUsd: 2100,
    accruedInterestUsd: 798,
    totalPayableWithInterestUsd: 2898,
    interestMode: "percent",
    interestRateMonthly: 2.5,
  });
  assert.equal(stdRules.length, 4);
  assert.ok(stdRules[0].body.includes("ជាង ហា") && stdRules[0].body.includes("$2898.00"));

  const normWithRules = normalizeDepotSettings({
    debt_agreement_rules: [
      { id: "r1", title: "ប្រការ ១ (ពិសេស)", body: "កូនបំណុល {{customer_name}} ជំពាក់ {{total_usd}}" },
    ],
  });
  assert.equal(normWithRules.debt_agreement_rules.length, 1);
  const hydrated = buildDefaultDebtAgreementRules(
    { name: "ពូ សុខ", balanceDueUsd: 150 },
    normWithRules,
  );
  assert.equal(hydrated.length, 1);
  assert.ok(hydrated[0].body.includes("ពូ សុខ") && hydrated[0].body.includes("$150.00"));

  // 5. DepotDebtAgreementModal is clean & emoji-free and wired into Credit Book
  const modalSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/modals/DepotDebtAgreementModal.jsx"),
    "utf8",
  );
  assert.equal(/\p{Extended_Pictographic}/u.test(modalSrc), false);
  assert.ok(modalSrc.includes("handleAddBlankRule") && modalSrc.includes("handleSaveAsDefaultTemplate"));
});

test("Unified Customer History Directory, searchable DepotCustomerPicker, Quick POS/Book launch, KHQR dual-account display & Mart repeat chips", async () => {
  const {
    buildUnifiedDepotCustomers,
    findUnsavedHistoryCustomers,
  } = await import("../src/features/depot/utils/depot.js");

  // 1. Unified customer merger merges saved directory + historical order customers, ignores walk-ins & self-pickup text
  const savedCustomers = [
    {
      id: 10,
      name: "ជាង ហា",
      phone: "012 333 444",
      customer_type: "contractor",
      site_location: "ភូមិប្រមូលដុំ, ឃុំស្វាយខាងជើង, ស្រុកកំចាយមារ, ខេត្តព្រៃវែង",
      credit_limit_usd: 3000,
    },
  ];
  const sampleOrders = [
    {
      id: "DP-101",
      doc_type: "invoice",
      status: "confirmed",
      customer_id: 10,
      customer_name: "ជាង ហា",
      customer_phone: "012 333 444",
      site_location: "មកយកនៅដេប៉ូផ្ទាល់",
      total_usd: 500,
      paid_usd: 200,
      created_at: "2026-12-20T08:00:00.000Z",
    },
    {
      id: "DP-102",
      doc_type: "invoice",
      status: "completed",
      customer_id: null,
      customer_name: "ពូ សុខ",
      customer_phone: "096 888 777",
      site_location: "ឃុំកញ្ច្រៀច, ស្រុកកញ្ច្រៀច, ខេត្តព្រៃវែង",
      price_tier: "retail",
      total_usd: 120,
      paid_usd: 120,
      created_at: "2026-12-26T09:00:00.000Z",
    },
    {
      id: "DP-103",
      doc_type: "invoice",
      status: "completed",
      customer_id: null,
      customer_name: "Walk-in",
      total_usd: 25,
      paid_usd: 25,
      created_at: "2026-12-27T09:00:00.000Z",
    },
    {
      id: "DP-104",
      doc_type: "invoice",
      status: "completed",
      customer_id: null,
      customer_name: "អតិថិជនទូទៅ",
      total_usd: 15,
      paid_usd: 15,
      created_at: "2026-12-27T10:00:00.000Z",
    },
  ];

  const unified = buildUnifiedDepotCustomers(savedCustomers, sampleOrders);
  assert.equal(unified.length, 2, "Walk-ins must be excluded; saved + historical merged cleanly");
  // Sorted most-recent order first -> ពូ សុខ (Dec 26) then ជាង ហា (Dec 20)
  assert.equal(unified[0].name, "ពូ សុខ");
  assert.equal(unified[0].isSaved, false);
  assert.equal(unified[0].ordersCount, 1);
  assert.equal(unified[0].site_location, "ឃុំកញ្ច្រៀច, ស្រុកកញ្ច្រៀច, ខេត្តព្រៃវែង");

  assert.equal(unified[1].name, "ជាង ហា");
  assert.equal(unified[1].isSaved, true);
  assert.equal(unified[1].unpaidUsd, 300);
  // Real address must NOT be overwritten by self-pickup placeholder
  assert.ok(unified[1].site_location.includes("ស្រុកកំចាយមារ"));

  const unsaved = findUnsavedHistoryCustomers(savedCustomers, sampleOrders);
  assert.equal(unsaved.length, 1);
  assert.equal(unsaved[0].name, "ពូ សុខ");

  // 2. DepotCustomerPicker is clean/emoji-free & wired across ALL 4 Depot transaction screens
  const pickerSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/components/DepotCustomerPicker.jsx"),
    "utf8",
  );
  assert.equal(/\p{Extended_Pictographic}/u.test(pickerSrc), false);
  assert.ok(pickerSrc.includes("buildUnifiedDepotCustomers") && pickerSrc.includes("handleQuickSave"));

  for (const rel of [
    "src/features/depot/tabs/DepotPosTab.jsx",
    "src/features/depot/tabs/DepotBookingsTab.jsx",
    "src/features/depot/tabs/DepotInvoicesTab.jsx",
    "src/features/depot/tabs/DepotCreditBookTab.jsx",
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.ok(src.includes("DepotCustomerPicker"), `${rel} must use DepotCustomerPicker`);
    assert.equal(/\p{Extended_Pictographic}/u.test(src), false, `${rel} must remain emoji-free`);
  }

  // 3. Customers & Contractors directory supports 1-tap History Sync & Quick POS / Booking launch
  const dirSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotContractorsTab.jsx"),
    "utf8",
  );
  const wsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/DepotWorkspace.jsx"),
    "utf8",
  );
  const apiSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/services/depotApi.js"),
    "utf8",
  );
  assert.ok(dirSrc.includes("findUnsavedHistoryCustomers") && dirSrc.includes("onQuickStartPos") && dirSrc.includes("onQuickStartBooking"));
  assert.equal(/\p{Extended_Pictographic}/u.test(dirSrc), false);
  assert.ok(wsSrc.includes("handleQuickStartPos") && wsSrc.includes("handleQuickStartBooking") && wsSrc.includes("prefillCustomer"));
  assert.ok(apiSrc.includes("async syncHistoryCustomersToDirectory("));

  // 4. DepotKhqrModal displays dual USD/KHR ABA accounts cleanly without truncation ellipsis
  const khqrModalSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/modals/DepotKhqrModal.jsx"),
    "utf8",
  );
  assert.ok(
    khqrModalSrc.includes("qrDisplay.usdAccountNumber") &&
      khqrModalSrc.includes("qrDisplay.khrAccountNumber"),
  );
  assert.equal(khqrModalSrc.includes("text-[11px] font-semibold text-slate-400 truncate"), false);
  assert.ok(khqrModalSrc.includes("break-words"));

  // 5. Mart CustomerCredits & POS Credit include 1-tap repeat-customer chips
  const martCreditsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/tabs/CustomerCredits.jsx"),
    "utf8",
  );
  const martPosSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/tabs/PosCashierTab.jsx"),
    "utf8",
  );
  assert.ok(martCreditsSrc.includes("recentCustomerProfiles"));
  assert.ok(martPosSrc.includes("creditCustomers.slice(0, 6)") && martPosSrc.includes("khqrDisplay.usdAccountNumber"));
});

test("Elder-friendly Print Font Size scale (S/M/L/XL), Reorder Last Order, Personal Delivery Fee Memory & 1-tap Khmer Credit Reminder", async () => {
  const {
    DEPOT_PRINT_FONT_PRESETS,
    clampPrintFontScale,
    normalizeDepotSettings,
  } = await import("../src/features/depot/utils/depotSettings.js");
  const {
    buildDepotDocCss,
    resolvePrintFontScale,
  } = await import("../src/features/depot/utils/printer/common.js");
  const {
    embedCustomerPersonalDeliveryFeeTag,
    extractCustomerPersonalDeliveryFee,
    stripCustomerPersonalDeliveryFeeTag,
    resolveCustomerPersonalDeliveryFee,
    findCustomerLastReorderableOrder,
    buildReorderCartLines,
  } = await import("../src/features/depot/utils/depot.js");
  const {
    formatDepotCreditReminderPlainText,
    formatKhmerCreditReminderText,
  } = await import("../src/features/depot/utils/printer/creditBook.js");

  // 1. Print Font Size presets, clamping & CSS scaling
  assert.equal(DEPOT_PRINT_FONT_PRESETS.length, 4);
  assert.equal(clampPrintFontScale(1.15), 1.15);
  assert.equal(clampPrintFontScale(2.5), 1.4);
  assert.equal(clampPrintFontScale(0.3), 0.85);
  assert.equal(clampPrintFontScale("invalid", 1.0), 1.0);

  const normSettings = normalizeDepotSettings({ print_font_scale: 1.3 });
  assert.equal(normSettings.print_font_scale, 1.3);
  assert.equal(resolvePrintFontScale(normSettings), 1.3);
  assert.equal(resolvePrintFontScale(normSettings, 1.15), 1.15);

  const cssSmall = buildDepotDocCss(0.9);
  const cssXL = buildDepotDocCss(1.3);
  assert.ok(cssSmall.includes("font-size: 10.8px"));
  assert.ok(cssXL.includes("font-size: 15.6px"));

  // Font picker component is emoji-free & wired across Settings, Debt Agreement, Invoices, Credit Book
  const fontPickerSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/components/DepotFontSizePicker.jsx"),
    "utf8",
  );
  assert.equal(/\p{Extended_Pictographic}/u.test(fontPickerSrc), false);
  for (const rel of [
    "src/features/depot/modals/DepotDebtAgreementModal.jsx",
    "src/features/depot/tabs/DepotSettingsTab.jsx",
    "src/features/depot/tabs/DepotCreditBookTab.jsx",
    "src/features/depot/tabs/DepotInvoicesTab.jsx",
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.ok(src.includes("DepotFontSizePicker"), `${rel} must expose DepotFontSizePicker`);
    assert.equal(/\p{Extended_Pictographic}/u.test(src), false, `${rel} must remain emoji-free`);
  }

  // Printers honor resolvePrintFontScale
  for (const rel of [
    "src/features/depot/utils/printer/invoices.js",
    "src/features/depot/utils/printer/creditBook.js",
    "src/features/depot/utils/printer/bookings.js",
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.ok(src.includes("resolvePrintFontScale"), `${rel} must scale with print_font_scale`);
  }

  // 2. Personal Delivery Fee Memory (notes tag + automatic order history fallback)
  const tagged = embedCustomerPersonalDeliveryFeeTag("ផ្ទះជិតផ្លូវជាតិ", 3.5);
  assert.equal(extractCustomerPersonalDeliveryFee(tagged), 3.5);
  assert.equal(stripCustomerPersonalDeliveryFeeTag(tagged), "ផ្ទះជិតផ្លូវជាតិ");
  assert.equal(extractCustomerPersonalDeliveryFee(embedCustomerPersonalDeliveryFeeTag(tagged, "")), null);

  const histOrders = [
    {
      id: "CR-20250101-1",
      doc_type: "invoice",
      status: "confirmed",
      customer_id: 7,
      customer_name: "ពូ សុខ",
      delivery_fee_usd: 0,
      items: [{ is_legacy_credit: true, name: "បំណុលចាស់", qty_ordered: 1, unit_price_usd: 200 }],
      created_at: "2026-12-27T01:00:00.000Z",
    },
    {
      id: "DP-20261225-1",
      doc_type: "invoice",
      status: "completed",
      customer_id: 7,
      customer_name: "ពូ សុខ",
      customer_phone: "012 999 888",
      delivery_fee_usd: 4.5,
      items: [
        { material_id: "m-cem", name: "ស៊ីម៉ង់ត៍", qty_ordered: 10, unit_mode: "base", section_id: "base", unit_price_usd: 8.5, line_total_usd: 85 },
        { is_custom: true, name: "ខ្សែចងពិសេស", sale_unit: "ដុំ", qty_ordered: 2, unit_price_usd: 1.5, line_total_usd: 3 },
      ],
      created_at: "2026-12-25T08:00:00.000Z",
    },
  ];

  // Saved explicit fee overrides history
  const savedRes = resolveCustomerPersonalDeliveryFee({
    customer: { id: 7, name: "ពូ សុខ", notes: tagged },
    orders: histOrders,
  });
  assert.deepEqual(savedRes, { feeUsd: 3.5, source: "saved" });

  // No explicit fee -> automatically remembers $4.50 from last delivery order
  const histRes = resolveCustomerPersonalDeliveryFee({
    customer: { id: 7, name: "ពូ សុខ", notes: "" },
    orders: histOrders,
  });
  assert.equal(histRes.feeUsd, 4.5);
  assert.equal(histRes.source, "history");

  // 3. 1-Tap Reorder Last Order skips legacy credit CR-* and rebuilds catalog + custom lines cleanly
  const lastOrd = findCustomerLastReorderableOrder(histOrders, { customerId: 7, name: "ពូ សុខ" });
  assert.equal(lastOrd?.id, "DP-20261225-1");
  const rebuilt = buildReorderCartLines(
    lastOrd,
    [
      {
        id: "m-cem",
        name: "ស៊ីម៉ង់ត៍",
        base_unit: "បាវ",
        retail_price_usd: 9.0,
        contractor_price_usd: 8.75,
        is_active: true,
      },
    ],
    { priceTier: "retail" },
  );
  assert.equal(rebuilt.length, 2);
  assert.equal(rebuilt[0].qty_ordered, 10);
  assert.equal(rebuilt[0].unit_price_usd, 9.0); // Refreshed to latest retail price!
  assert.equal(rebuilt[1].is_custom, true);
  assert.equal(rebuilt[1].name, "ខ្សែចងពិសេស");
  assert.equal(rebuilt[1].qty_ordered, 2);

  // Wired into POS, Bookings, Invoices & Directory
  const posSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotPosTab.jsx"), "utf8");
  const bookSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotBookingsTab.jsx"), "utf8");
  const dirSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotContractorsTab.jsx"), "utf8");
  assert.ok(posSrc.includes("handleReorderLastOrder") && posSrc.includes("resolveCustomerPersonalDeliveryFee"));
  assert.ok(bookSrc.includes("handleReorderLastBookingItems") && bookSrc.includes("resolveCustomerPersonalDeliveryFee"));
  assert.ok(dirSrc.includes("embedCustomerPersonalDeliveryFeeTag") && dirSrc.includes("personal_delivery_fee_usd"));

  // 4. 1-Tap Khmer Credit Payment Reminder includes Principal, Interest, Total & real ABA Accounts
  const sampleAcc = {
    name: "ជាង ហា",
    phone: "012 333 444",
    siteLocation: "ស្រុកកំចាយមារ, ខេត្តព្រៃវែង",
    totalDebitUsd: 2100,
    totalCreditPaidUsd: 0,
    balanceDueUsd: 2100,
    accruedInterestUsd: 799.75,
    totalPayableWithInterestUsd: 2899.75,
    interestMode: "percent",
    interestRateMonthly: 2.5,
    nextDueDate: "2027-01-15",
    oldestUnpaidDate: "2025-09-26",
  };
  const remText = formatDepotCreditReminderPlainText(sampleAcc, normSettings);
  assert.ok(remText.includes("ជាង ហា"));
  assert.ok(remText.includes("$2100.00") && remText.includes("+$799.75") && remText.includes("$2899.75"));
  assert.ok(remText.includes("500 602 067") && remText.includes("010 837 563"));
  assert.ok(remText.includes("012 239 140"));

  const remText2 = formatKhmerCreditReminderText(sampleAcc, normSettings);
  assert.ok(remText2.includes("500 602 067") && remText2.includes("$2899.75"));
});

test("Pre-deploy maintenance audit: History Sync savedCount, Telegram HTML safety & open-order merge, COD close, photo shield, logout cache wipe & SW v9", () => {
  const depotApiSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/services/depotApi.js"),
    "utf8",
  );
  const contractorsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotContractorsTab.jsx"),
    "utf8",
  );
  const dailySrc = fs.readFileSync(path.join(ROOT, "api/daily-report.js"), "utf8");
  const martCreditsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/tabs/CustomerCredits.jsx"),
    "utf8",
  );
  const authSrc = fs.readFileSync(
    path.join(ROOT, "src/shared/context/AuthContext.jsx"),
    "utf8",
  );
  const posRcSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/utils/printer/posReceipts.js"),
    "utf8",
  );
  const repCatSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/utils/printer/reportsAndCatalog.js"),
    "utf8",
  );
  const analyticsSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/services/analyticsApi.js"),
    "utf8",
  );
  const swSrc = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");

  // 1. syncHistoryCustomersToDirectory returns savedCount matching DepotContractorsTab toast
  assert.ok(depotApiSrc.includes("return { savedCount: createdCount, createdCount, error: null }"));
  assert.ok(contractorsSrc.includes("res.savedCount ?? res.createdCount ?? 0"));

  // 2. api/daily-report.js escapes HTML entities, falls back on parse error, and merges open confirmed/quoted orders
  assert.ok(dailySrc.includes("function escHtml("));
  assert.ok(dailySrc.includes("escHtml(bk.customerName"));
  assert.ok(dailySrc.includes("can't parse entities"));
  assert.ok(dailySrc.includes("status=in.(confirmed,quoted)&order=created_at.desc&limit=1000"));

  // 3. COD reconcile closes paid+delivered orders to completed; deleteCreditPayment respects isDelivered; dispatch guards double stock deduction
  assert.ok(depotApiSrc.includes('const nextStatus = isFullyPaid ? "completed" : trip.order.status;'));
  assert.ok(depotApiSrc.includes('status: isFullyPaid && isDelivered ? "completed" : "confirmed"'));
  assert.ok(depotApiSrc.includes("skipStockDeduction = true"));

  // 4. Free-tier storage hygiene: deleteMaterial removes unreferenced image; pruneArchivedDepotOrders deletes child rows first; Mart CustomerCredits checks isShared before removing photo
  assert.ok(depotApiSrc.includes('supabase.storage.from("product-images").remove([objPath])'));
  assert.ok(depotApiSrc.includes('.neq("status", "quoted")'));
  assert.ok(martCreditsSrc.includes("credits.some((c) => c.id !== id && c.image_url === imageUrl)"));

  // 5. AuthContext wipes Mart, Depot, Dashboard & localStorage snapshot caches on logout & SIGNED_OUT
  assert.ok(authSrc.includes("function clearAllSessionCaches()"));
  assert.ok(authSrc.includes("depotApi?.clearCache?.()"));
  assert.ok(authSrc.includes("analyticsApi?.invalidateDashboardCache?.()"));
  assert.ok(authSrc.includes('localStorage.removeItem("sophea_depot_snapshot_v1")'));

  // 6. All Depot printouts honor adjustable print_font_scale and avoid raw emoji in Financial Report HTML
  assert.ok(posRcSrc.includes("buildDepotDocCss(resolvePrintFontScale(depotSettings))"));
  assert.ok(!posRcSrc.includes("BASE_DOC_CSS"));
  assert.ok(repCatSrc.includes("buildDepotDocCss(resolvePrintFontScale(depotSettings))"));
  assert.ok(!repCatSrc.includes("BASE_DOC_CSS"));
  assert.ok(!repCatSrc.includes('<div class="sub">📞'));

  // 7. Full-day endDate precision (.999+07:00) & versioned PWA shell cache
  assert.ok(analyticsSrc.includes("T23:59:59.999+07:00"));
  assert.match(swSrc, /const CACHE_NAME = "sophea-mart-shell-v\d+"/);
});

test("2-Document Cambodian Debt Workflow (Doc 1 Hide Total/Interest + Doc 2 Partial/Full Settlement) & Open Solid-Line Thumbprint Layout", async () => {
  const {
    AGREEMENT_AMOUNT_DISPLAY_MODES,
    buildDefaultDebtAgreementRules,
    buildDefaultDebtSettlementRules,
    computeDebtSettlementSnapshot,
  } = await import("../src/features/depot/utils/printer/creditBook.js");

  assert.equal(AGREEMENT_AMOUNT_DISPLAY_MODES.length, 3);

  const sampleLongTermAcc = {
    name: "តាកឿន",
    phone: "012 555 666",
    siteLocation: "ភូមិជូនកឹង, ឃុំជូនកឹង, ស្រុកកំចាយមារ, ខេត្តព្រៃវែង",
    totalDebitUsd: 835,
    totalCreditPaidUsd: 0,
    balanceDueUsd: 835,
    accruedInterestUsd: 2448.22,
    totalPayableWithInterestUsd: 3283.22,
    interestMode: "percent",
    interestRateMonthly: 3,
    oldestUnpaidDate: "2018-12-17",
    allOrders: [
      { id: "CR-20181217-85224", total_usd: 835, paid_usd: 0, created_at: "2018-12-17T05:00:00Z" },
    ],
    unpaidOrders: [
      { id: "CR-20181217-85224", total_usd: 835, paid_usd: 0, created_at: "2018-12-17T05:00:00Z" },
    ],
    accountPayments: [],
  };

  // 1. Doc 1 ("no_total_no_interest"): hides grand total & accrued interest completely for initial thumbprint
  const noTotalRules = buildDefaultDebtAgreementRules(sampleLongTermAcc, null, {
    amountDisplayMode: "no_total_no_interest",
  });
  const noTotalJoined = noTotalRules.map((r) => `${r.title} ${r.body}`).join(" ");
  assert.equal(noTotalRules.length, 4);
  assert.ok(noTotalJoined.includes("តាកឿន"));
  assert.equal(noTotalJoined.includes("$3283.22"), false, "Must hide grand total in no_total_no_interest mode");
  assert.equal(noTotalJoined.includes("$2448.22"), false, "Must hide accrued interest in no_total_no_interest mode");
  assert.equal(noTotalJoined.includes("$835.00"), false, "Must hide total dollar price in no_total_no_interest mode");

  // 2. Doc 1 ("principal_only"): shows principal + rate only, hides accrued interest & grand total
  const principalOnlyRules = buildDefaultDebtAgreementRules(sampleLongTermAcc, null, {
    amountDisplayMode: "principal_only",
  });
  const principalJoined = principalOnlyRules.map((r) => `${r.title} ${r.body}`).join(" ");
  assert.ok(principalJoined.includes("$835.00") && principalJoined.includes("3%/ខែ"));
  assert.equal(principalJoined.includes("$2448.22"), false, "Must hide accrued interest in principal_only mode");
  assert.equal(principalJoined.includes("$3283.22"), false, "Must hide grand total in principal_only mode");

  // 3. Doc 2 Partial Settlement with Interest Waiver keeps math exact to the cent
  const partialAcc = {
    name: "ពូ សុខ",
    totalDebitUsd: 2000,
    totalCreditPaidUsd: 500,
    balanceDueUsd: 1500,
    accruedInterestUsd: 400,
    interestMode: "percent",
    interestRateMonthly: 2,
    oldestUnpaidDate: "2024-01-15",
    allOrders: [{ id: "CR-20240115-10001", total_usd: 2000, paid_usd: 500, created_at: "2024-01-15T05:00:00Z" }],
    unpaidOrders: [{ id: "CR-20240115-10001", total_usd: 2000, paid_usd: 500, created_at: "2024-01-15T05:00:00Z" }],
    accountPayments: [{ id: 1, order_id: "CR-20240115-10001", amount_usd: 500, payment_method: "cash", reference_note: "បង់សង", created_at: "2026-12-27T06:00:00Z" }],
  };
  const partialSnap = computeDebtSettlementSnapshot(partialAcc, {
    settlementDateIso: "2026-12-27",
    accruedInterestUsd: 400,
    interestWaiverUsd: 100,
    thisPaymentUsd: 500,
  });
  assert.equal(partialSnap.originalDateIso, "2024-01-15");
  assert.equal(partialSnap.originalPrincipalUsd, 2000);
  assert.equal(partialSnap.totalInterestAgreedUsd, 300);
  assert.equal(partialSnap.grandTotalWithInterestUsd, 2300);
  assert.equal(partialSnap.totalPaidAllUsd, 500);
  assert.equal(partialSnap.remainingTotalDueUsd, 1800);
  assert.equal(partialSnap.isFullPayoff, false);
  const partialRules = buildDefaultDebtSettlementRules(partialAcc, null, {
    settlementDateIso: "2026-12-27",
    accruedInterestUsd: 400,
    interestWaiverUsd: 100,
    thisPaymentUsd: 500,
  });
  const partialJoined = partialRules.map((r) => `${r.title} ${r.body}`).join(" ");
  assert.ok(partialJoined.includes("$1800.00") && partialJoined.includes("$100.00") && partialJoined.includes("2024"));

  // 4. Doc 2 Full Payoff (100% Settled) resolves original purchase date from allOrders & voids original agreement
  const fullAcc = {
    name: "តាកឿន",
    totalDebitUsd: 835,
    totalCreditPaidUsd: 835,
    balanceDueUsd: 0,
    accruedInterestUsd: 0,
    oldestUnpaidDate: "",
    allOrders: [{ id: "CR-20181217-85224", total_usd: 835, paid_usd: 835, created_at: "2018-12-17T05:00:00Z" }],
    unpaidOrders: [],
    accountPayments: [
      { id: 1, order_id: "CR-20181217-85224", amount_usd: 1000, payment_method: "cash", reference_note: "ទូទាត់ការប្រាក់", created_at: "2026-12-27T06:00:00Z" },
      { id: 2, order_id: "CR-20181217-85224", amount_usd: 835, payment_method: "cash", reference_note: "សងផ្តាច់ប្រាក់ដើម", created_at: "2026-12-27T06:00:01Z" },
    ],
  };
  const fullSnap = computeDebtSettlementSnapshot(fullAcc, { settlementDateIso: "2026-12-27" });
  assert.equal(fullSnap.isFullPayoff, true);
  assert.equal(fullSnap.originalDateIso, "2018-12-17");
  assert.equal(fullSnap.totalPaidAllUsd, 1835);
  assert.equal(fullSnap.remainingTotalDueUsd, 0);
  const fullRules = buildDefaultDebtSettlementRules(fullAcc, null, { settlementDateIso: "2026-12-27" });
  const fullJoined = fullRules.map((r) => `${r.title} ${r.body}`).join(" ");
  assert.ok(fullJoined.includes("និរាករណ៍") && fullJoined.includes("១០០%") && fullJoined.includes("2018"));

  // 5. Enlarged Open Solid-Line Thumbprint Layout (NO cramped dashed square box; retains Debtor, Witness & Owner!)
  const creditPrinterSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/utils/printer/creditBook.js"),
    "utf8",
  );
  assert.equal(creditPrinterSrc.includes(".thumb-box"), false, "Cramped dashed .thumb-box must be removed");
  assert.equal(creditPrinterSrc.includes("setLineDash([5, 4])"), false, "Dashed PNG thumbprint box must be removed");
  assert.ok(creditPrinterSrc.includes(".thumb-space") && creditPrinterSrc.includes(".thumb-line"));
  assert.ok(
    creditPrinterSrc.includes("ស្នាមមេដៃស្តាំ កូនបំណុល") &&
      creditPrinterSrc.includes("ស្នាមមេដៃស្តាំ អ្នកធានា / សាក្សី") &&
      creditPrinterSrc.includes("ហត្ថលេខា / ស្នាមមេដៃ ម្ចាស់ដេប៉ូ"),
  );

  // 6. Modal & Credit Book Tab clean wiring + zero raw OS emojis
  const modalSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/modals/DepotDebtAgreementModal.jsx"),
    "utf8",
  );
  const creditTabSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotCreditBookTab.jsx"),
    "utf8",
  );
  assert.equal(/\p{Extended_Pictographic}/u.test(modalSrc), false, "DepotDebtAgreementModal must have zero raw OS emojis");
  assert.ok(modalSrc.includes("AGREEMENT_AMOUNT_DISPLAY_MODES") && modalSrc.includes("interestWaiverInput"));
  assert.ok(creditTabSrc.includes('openAgreementModal(acc, "settlement")'));
  assert.ok(creditTabSrc.includes('openAgreementModal(targetAcc, "settlement"'));
});

test("Free-Tier Storage & Performance Hardening: adaptive WebP/JPEG presets, auto-reclaim replaced images, Depot .image fix, composite DB indexes & clean public/", async () => {
  const adminApiSrc = fs.readFileSync(
    path.join(ROOT, "src/features/mart/services/adminApi.js"),
    "utf8",
  );
  const depotApiSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/services/depotApi.js"),
    "utf8",
  );
  const depotSettingsTabSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotSettingsTab.jsx"),
    "utf8",
  );
  const hardeningSql = fs.readFileSync(
    path.join(ROOT, "supabase/security_hardening_v2.sql"),
    "utf8",
  );
  const swSrc = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");

  // 1. Adaptive Free-Tier image compression presets + Safari JPEG fallback guard + 1-yr cacheControl
  assert.ok(adminApiSrc.includes("IMAGE_COMPRESSION_PRESETS"));
  assert.ok(adminApiSrc.includes("catalog:") && adminApiSrc.includes("proof:") && adminApiSrc.includes("qr:"));
  assert.ok(adminApiSrc.includes('blob.type === "image/webp"') || adminApiSrc.includes('webpBlob.type === "image/webp"'));
  assert.ok(adminApiSrc.includes('"image/jpeg"'));
  assert.ok(adminApiSrc.includes('cacheControl: "31536000"'));

  // 2. Replaced product, material, and QR photos auto-reclaimed from Supabase Storage; Depot deleteMaterial reads .image
  assert.ok(adminApiSrc.includes("previousImageUrl && previousImageUrl !== nextImageUrl"));
  assert.ok(depotApiSrc.includes("cachedMat?.image || cachedMat?.image_url"));
  assert.ok(depotApiSrc.includes("previousImageUrl && previousImageUrl !== nextImageUrl"));
  assert.ok(depotApiSrc.includes('{ preset: "proof" }'));
  assert.ok(depotSettingsTabSrc.includes('{ preset: "qr" }'));
  assert.ok(depotSettingsTabSrc.includes("deleteCreditProofPhotoFromStorage(prevQrUrl)"));

  // 3. Composite Free-Tier PostgreSQL performance indexes exist in security_hardening_v2.sql
  for (const idx of [
    "idx_depot_orders_status_created",
    "idx_depot_payments_created",
    "idx_depot_deliveries_created",
    "idx_customer_credits_status_created",
    "idx_orders_status_created",
  ]) {
    assert.ok(hardeningSql.includes(idx), `Missing performance index ${idx} in security_hardening_v2.sql`);
  }

  // 4. Dead legacy QR/seed clutter removed from public/ & Service Worker bumped to v10
  for (const legacyFile of [
    "public/aba-qr.png",
    "public/acleda-qr.JPG",
    "public/aba-logo.png",
    "public/logo-acleda.jpg",
    "public/products.json",
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, legacyFile)), false, `${legacyFile} should be removed`);
  }
  assert.match(swSrc, /const CACHE_NAME = "sophea-mart-shell-v\d+"/);
});

test("Cambodian Credit Repayment Engine V2: 3 allocation modes, interest checkpoints, no-delete Settled tab UX, dynamic 25/50/100% & live Partial Settlement", async () => {
  const { computeDebtSettlementSnapshot } = await import(
    "../src/features/depot/utils/printer/creditBook.js"
  );

  // Real scenario: ជាងថា ($3,100 principal from 2025-09-26 @ 2.5%/mo, accrued interest $1,193.50 on 2027-01-01 = $4,293.50)
  const sampleUnpaidOrders = [
    {
      id: "CR-20250926-61486",
      doc_type: "invoice",
      status: "confirmed",
      customer_name: "ជាងថា",
      total_usd: 3100,
      paid_usd: 0,
      created_at: "2025-09-26T05:00:00.000Z",
      items: [
        {
          is_legacy_credit: true,
          name: "គ្រឿងសំណង់",
          credit_meta: {
            interestMode: "percent",
            interestRateMonthly: 2.5,
          },
        },
      ],
    },
  ];

  // 1a. Interest-First ($500 partial pay): settles $500 interest, carries $693.50, principal stays $3,100
  const planIntFirst = computeCreditRepaymentPlan({
    unpaidOrders: sampleUnpaidOrders,
    amountUsd: 500,
    agreedInterestUsd: 1193.5,
    allocationMode: "interest_first",
  });
  assert.equal(planIntFirst.interestPaidUsd, 500);
  assert.equal(planIntFirst.principalPaidUsd, 0);
  assert.equal(planIntFirst.nextCarriedInterestUsd, 693.5);
  assert.equal(planIntFirst.remainingPrincipalAfterUsd, 3100);
  assert.equal(planIntFirst.remainingTotalAfterUsd, 3793.5);
  assert.equal(planIntFirst.willFullySettle, false);

  // 1b. Principal-First ($500 partial pay): cuts $500 principal -> $2,600 so future monthly interest drops; carries $1,193.50
  const planPrinFirst = computeCreditRepaymentPlan({
    unpaidOrders: sampleUnpaidOrders,
    amountUsd: 500,
    agreedInterestUsd: 1193.5,
    allocationMode: "principal_first",
  });
  assert.equal(planPrinFirst.interestPaidUsd, 0);
  assert.equal(planPrinFirst.principalPaidUsd, 500);
  assert.equal(planPrinFirst.nextCarriedInterestUsd, 1193.5);
  assert.equal(planPrinFirst.remainingPrincipalAfterUsd, 2600);
  assert.equal(planPrinFirst.remainingTotalAfterUsd, 3793.5);
  assert.equal(planPrinFirst.willFullySettle, false);

  // 1c. Interest-First ($1,500 pay): clears ALL $1,193.50 interest + cuts $306.50 principal -> $2,793.50
  const planIntThenPrin = computeCreditRepaymentPlan({
    unpaidOrders: sampleUnpaidOrders,
    amountUsd: 1500,
    agreedInterestUsd: 1193.5,
    allocationMode: "interest_first",
  });
  assert.equal(planIntThenPrin.interestPaidUsd, 1193.5);
  assert.equal(planIntThenPrin.principalPaidUsd, 306.5);
  assert.equal(planIntThenPrin.nextCarriedInterestUsd, 0);
  assert.equal(planIntThenPrin.remainingPrincipalAfterUsd, 2793.5);
  assert.equal(planIntThenPrin.remainingTotalAfterUsd, 2793.5);

  // 1d. Interest-Only ($500 pay): pays $500 interest, never touches principal
  const planIntOnly = computeCreditRepaymentPlan({
    unpaidOrders: sampleUnpaidOrders,
    amountUsd: 500,
    agreedInterestUsd: 1193.5,
    allocationMode: "interest_only",
  });
  assert.equal(planIntOnly.interestPaidUsd, 500);
  assert.equal(planIntOnly.principalPaidUsd, 0);
  assert.equal(planIntOnly.nextCarriedInterestUsd, 693.5);
  assert.equal(planIntOnly.remainingPrincipalAfterUsd, 3100);

  // 1e. Full 100% Payoff ($4,293.50): clears both interest and principal cleanly
  const planFull = computeCreditRepaymentPlan({
    unpaidOrders: sampleUnpaidOrders,
    amountUsd: 4293.5,
    agreedInterestUsd: 1193.5,
    allocationMode: "interest_first",
  });
  assert.equal(planFull.interestPaidUsd, 1193.5);
  assert.equal(planFull.principalPaidUsd, 3100);
  assert.equal(planFull.nextCarriedInterestUsd, 0);
  assert.equal(planFull.remainingPrincipalAfterUsd, 0);
  assert.equal(planFull.remainingTotalAfterUsd, 0);
  assert.equal(planFull.willFullySettle, true);

  // 2. Checkpoint Accounting V2 continuation inside buildDepotCreditBook (same day & 30 days later!)
  assert.equal(isDepotInterestPaymentNote("[ការប្រាក់ / Interest] បង់សង $500"), true);
  assert.equal(isDepotInterestPaymentNote("បង់សងប្រាក់ដើម FIFO"), false);

  const afterIntPayOrder = {
    id: "CR-20250926-61486",
    doc_type: "invoice",
    status: "confirmed",
    customer_name: "ជាងថា",
    total_usd: 3100,
    paid_usd: 0,
    created_at: "2025-09-26T05:00:00.000Z",
    items: [
      {
        is_legacy_credit: true,
        name: "គ្រឿងសំណង់",
        credit_meta: {
          interestMode: "percent",
          interestRateMonthly: 2.5,
          interestStartDate: "2027-01-01",
          carriedInterestUsd: 693.5,
          interestPaidTotalUsd: 500,
          interestAccountingV2: true,
        },
      },
    ],
  };
  const intPaymentRow = {
    id: 901,
    order_id: "CR-20250926-61486",
    amount_usd: 500,
    payment_method: "cash",
    reference_note: "[ការប្រាក់ / Interest] បង់សងការប្រាក់",
    created_at: "2027-01-01T08:00:00.000Z",
  };

  // Same day (2027-01-01): accrued stays $693.50 (NOT wiped/reset to $1,193.50!), totalAllPaid = $500, total due = $3,793.50
  const bookSameDay = buildDepotCreditBook({
    orders: [afterIntPayOrder],
    payments: [intPaymentRow],
    customers: [],
    todayKey: "2027-01-01",
  });
  const accSameDay = bookSameDay.accounts[0];
  assert.equal(accSameDay.balanceDueUsd, 3100);
  assert.equal(accSameDay.accruedInterestUsd, 693.5);
  assert.equal(accSameDay.totalInterestPaidUsd, 500);
  assert.equal(accSameDay.totalAllPaidUsd, 500);
  assert.equal(accSameDay.totalPayableWithInterestUsd, 3793.5);
  const intLedgerRow = accSameDay.ledgerEntries.find((e) => e.type === "credit");
  assert.equal(intLedgerRow?.isInterestPayment, true);
  assert.equal(intLedgerRow?.runningBalanceUsd, 3100);

  // 30 days later (2027-01-31): adds 1 month @ 2.5% on $3,100 = +$77.50 -> $771.00 interest, $3,871.00 total
  const book30Days = buildDepotCreditBook({
    orders: [afterIntPayOrder],
    payments: [intPaymentRow],
    customers: [],
    todayKey: "2027-01-31",
  });
  assert.equal(book30Days.accounts[0].accruedInterestUsd, 771);
  assert.equal(book30Days.accounts[0].totalPayableWithInterestUsd, 3871);

  // Principal-First continuation: $2,600 remaining principal + $1,193.50 carried -> 30 days later adds ONLY $65.00 (2.5% of $2,600) = $1,258.50!
  const afterPrinPayOrder = {
    id: "CR-20250926-61486",
    doc_type: "invoice",
    status: "confirmed",
    customer_name: "ជាងថា",
    total_usd: 3100,
    paid_usd: 500,
    created_at: "2025-09-26T05:00:00.000Z",
    items: [
      {
        is_legacy_credit: true,
        name: "គ្រឿងសំណង់",
        credit_meta: {
          interestMode: "percent",
          interestRateMonthly: 2.5,
          interestStartDate: "2027-01-01",
          carriedInterestUsd: 1193.5,
          interestPaidTotalUsd: 0,
          interestAccountingV2: true,
        },
      },
    ],
  };
  const bookPrin30Days = buildDepotCreditBook({
    orders: [afterPrinPayOrder],
    payments: [],
    customers: [],
    todayKey: "2027-01-31",
  });
  assert.equal(bookPrin30Days.accounts[0].balanceDueUsd, 2600);
  assert.equal(bookPrin30Days.accounts[0].accruedInterestUsd, 1258.5);
  assert.equal(bookPrin30Days.accounts[0].totalPayableWithInterestUsd, 3858.5);

  // Principal=$0 but carriedInterest=$500 stays in unpaidOrders & open balance ($500)
  const carriedOnlyOrder = {
    id: "CR-20250926-99999",
    doc_type: "invoice",
    status: "confirmed",
    customer_name: "ពូ វិបុល",
    total_usd: 1000,
    paid_usd: 1000,
    created_at: "2025-09-26T05:00:00.000Z",
    items: [
      {
        is_legacy_credit: true,
        name: "ស៊ីម៉ង់ត៍",
        credit_meta: {
          interestMode: "percent",
          interestRateMonthly: 2,
          interestStartDate: "2027-01-01",
          carriedInterestUsd: 500,
          interestPaidTotalUsd: 0,
          interestAccountingV2: true,
        },
      },
    ],
  };
  const bookCarriedOnly = buildDepotCreditBook({
    orders: [carriedOnlyOrder],
    payments: [],
    customers: [],
    todayKey: "2027-01-01",
  });
  assert.equal(bookCarriedOnly.accounts[0].unpaidOrders.length, 1);
  assert.equal(bookCarriedOnly.accounts[0].balanceDueUsd, 0);
  assert.equal(bookCarriedOnly.accounts[0].accruedInterestUsd, 500);
  assert.equal(bookCarriedOnly.accounts[0].totalPayableWithInterestUsd, 500);

  // 3. Partial Settlement live draft preview updates immediately when typing $500 BEFORE recording
  const draftSnap = computeDebtSettlementSnapshot(
    {
      name: "ជាងថា",
      totalDebitUsd: 3100,
      totalCreditPaidUsd: 0,
      totalAllPaidUsd: 0,
      balanceDueUsd: 3100,
      accruedInterestUsd: 1193.5,
      oldestUnpaidDate: "2025-09-26",
      allOrders: sampleUnpaidOrders,
      unpaidOrders: sampleUnpaidOrders,
      accountPayments: [],
    },
    {
      settlementDateIso: "2027-01-01",
      accruedInterestUsd: 1193.5,
      interestWaiverUsd: 0,
      thisPaymentUsd: 500,
      paymentAlreadyRecorded: false,
      allocationMode: "interest_first",
    },
  );
  assert.equal(draftSnap.isDraftUnrecordedPayment, true);
  assert.equal(draftSnap.totalPaidAllUsd, 500);
  assert.equal(draftSnap.draftInterestAppliedUsd, 500);
  assert.equal(draftSnap.draftPrincipalAppliedUsd, 0);
  assert.equal(draftSnap.unpaidInterestUsd, 693.5);
  assert.equal(draftSnap.remainingPrincipalUsd, 3100);
  assert.equal(draftSnap.remainingTotalDueUsd, 3793.5);
  assert.equal(draftSnap.isFullPayoff, false);

  // 4. UI & API wiring checks: dynamic 25/50/100% highlight, live tab counts, empty default pay, 1-tap save in Settlement modal & zero emojis
  const tabSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/tabs/DepotCreditBookTab.jsx"),
    "utf8",
  );
  const modalSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/modals/DepotDebtAgreementModal.jsx"),
    "utf8",
  );
  const apiSrc = fs.readFileSync(
    path.join(ROOT, "src/features/depot/services/depotApi.js"),
    "utf8",
  );

  assert.ok(tabSrc.includes("statusCounts") && tabSrc.includes("payAllocationMode"));
  assert.ok(tabSrc.includes('setPayUsdInput("")'), "openDebtorBook must leave payUsdInput empty to prevent accidental 100% payoff");
  assert.equal(
    tabSrc.includes('pct === 1\n                              ? "bg-slate-900'),
    false,
    "25%/50%/100% button active style must reflect actual combinedPayUsd, not hardcoded pct === 1",
  );
  assert.ok(tabSrc.includes("isSelected") && tabSrc.includes("quickPctBaseUsd * pct"));
  assert.ok(tabSrc.includes("គណនីមិនត្រូវបានលុបទេ"));
  assert.ok(modalSrc.includes("handleRecordDraftPaymentNow") && modalSrc.includes("paymentAlreadyRecorded"));
  assert.ok(apiSrc.includes("interestAccountingV2: true") && apiSrc.includes("isDepotInterestPaymentNote"));
  assert.equal(/\p{Extended_Pictographic}/u.test(tabSrc), false, "DepotCreditBookTab must have zero raw OS emojis");
  assert.equal(/\p{Extended_Pictographic}/u.test(modalSrc), false, "DepotDebtAgreementModal must have zero raw OS emojis");
});

test("Real-life Cambodian credit hardening: Interest Freeze & forward-only rate changes, backdated payments, 1-tap waiver chips, full receipt/ledger/Telegram splits & iOS anti-zoom", async () => {
  const {
    formatKhmerCreditReminderText,
    formatDepotCreditAccountTelegram,
    formatDepotCreditBookSummaryTelegram,
  } = await import("../src/features/depot/utils/printer/creditBook.js");

  // 1. Freeze Future Interest (0%/mo from 2027-01-01 while locking $1,193.50 accrued): 90 days later stays EXACTLY $1,193.50!
  const frozenOrder = {
    id: "CR-20250926-61486",
    doc_type: "invoice",
    status: "confirmed",
    customer_name: "ជាងថា",
    total_usd: 3100,
    paid_usd: 0,
    created_at: "2025-09-26T05:00:00.000Z",
    items: [
      {
        is_legacy_credit: true,
        name: "គ្រឿងសំណង់",
        credit_meta: {
          dueDate: "2027-01-15",
          interestMode: "percent",
          interestRateMonthly: 0,
          interestStartDate: "2027-01-01",
          carriedInterestUsd: 1193.5,
          interestPaidTotalUsd: 0,
          interestAccountingV2: true,
        },
      },
    ],
  };
  const bookFrozen90d = buildDepotCreditBook({
    orders: [frozenOrder],
    payments: [],
    customers: [],
    todayKey: "2027-04-01",
  });
  assert.equal(bookFrozen90d.accounts[0].balanceDueUsd, 3100);
  assert.equal(bookFrozen90d.accounts[0].accruedInterestUsd, 1193.5);
  assert.equal(bookFrozen90d.accounts[0].totalPayableWithInterestUsd, 4293.5);
  assert.equal(bookFrozen90d.accounts[0].isPromiseOverdue, true);

  // 2. Forward-only Rate Reduction (2.5% -> 1.5%/mo locked on 2027-01-01): 30 days later adds ONLY $46.50 (1.5% of $3,100) -> $1,240.00!
  const loweredRateOrder = {
    ...frozenOrder,
    items: [
      {
        ...frozenOrder.items[0],
        credit_meta: {
          ...frozenOrder.items[0].credit_meta,
          interestRateMonthly: 1.5,
        },
      },
    ],
  };
  const bookLowered30d = buildDepotCreditBook({
    orders: [loweredRateOrder],
    payments: [],
    customers: [],
    todayKey: "2027-01-31",
  });
  assert.equal(bookLowered30d.accounts[0].accruedInterestUsd, 1240);
  assert.equal(bookLowered30d.accounts[0].totalPayableWithInterestUsd, 4340);

  // 3. Carried-interest-only overdue promise still triggers isPromiseOverdue & appears in Telegram monthly top-unpaid list!
  const carriedOverdueOrder = {
    id: "CR-20250926-77777",
    doc_type: "invoice",
    status: "confirmed",
    customer_name: "ពូ វិបុល",
    total_usd: 1000,
    paid_usd: 1000,
    created_at: "2025-09-26T05:00:00.000Z",
    items: [
      {
        is_legacy_credit: true,
        name: "ស៊ីម៉ង់ត៍",
        credit_meta: {
          dueDate: "2026-12-20",
          interestMode: "percent",
          interestRateMonthly: 0,
          interestStartDate: "2027-01-01",
          carriedInterestUsd: 500,
          interestPaidTotalUsd: 200,
          interestAccountingV2: true,
        },
      },
    ],
  };
  const bookCarriedOverdue = buildDepotCreditBook({
    orders: [carriedOverdueOrder],
    payments: [],
    customers: [],
    todayKey: "2027-01-01",
  });
  const accCarried = bookCarriedOverdue.accounts[0];
  assert.equal(accCarried.isPromiseOverdue, true);
  assert.equal(accCarried.totalAllPaidUsd, 1200);
  const monthlyTg = formatDepotCreditBookSummaryTelegram({
    creditBook: bookCarriedOverdue,
    monthKey: "2027-01",
  });
  assert.ok(monthlyTg.includes("ពូ វិបុល") && monthlyTg.includes("$500.00"));

  // 4. Reminder & Account Telegram show totalAllPaidUsd ($500) + Principal/Interest breakdown (not stale $0.00!)
  const sampleAfterIntPayAcc = {
    name: "ជាងថា",
    phone: "012 888 999",
    totalDebitUsd: 3100,
    totalCreditPaidUsd: 0,
    totalInterestPaidUsd: 500,
    totalAllPaidUsd: 500,
    balanceDueUsd: 3100,
    accruedInterestUsd: 693.5,
    totalPayableWithInterestUsd: 3793.5,
  };
  const reminderTxt = formatKhmerCreditReminderText(sampleAfterIntPayAcc);
  assert.ok(reminderTxt.includes("$500.00") && reminderTxt.includes("ការប្រាក់ $500.00"));
  const tgAccTxt = formatDepotCreditAccountTelegram(sampleAfterIntPayAcc);
  assert.ok(tgAccTxt.includes("បានសងសរុប៖ $500.00") && tgAccTxt.includes("ការប្រាក់ $500.00"));

  // 5. Source wiring: backdated paymentDateKey, freezeInterestCheckpoint, waiver chips, receipt splits & zero thermal emoji
  const apiSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/services/depotApi.js"), "utf8");
  const tabSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotCreditBookTab.jsx"), "utf8");
  const modalSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/modals/DepotDebtAgreementModal.jsx"), "utf8");
  const creditPrinterSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/utils/printer/creditBook.js"), "utf8");

  assert.ok(apiSrc.includes("paymentDateKey = \"\"") && apiSrc.includes("freezeInterestCheckpoint = null"));
  assert.ok(apiSrc.includes("Number(creditMeta.carriedInterestUsd || 0) <= 0.009"));
  assert.ok(
    tabSrc.includes("payDateInput") &&
      tabSrc.includes("handleFreezeFutureInterestNow") &&
      tabSrc.includes("termLockAccruedInterest") &&
      tabSrc.includes("អនុគ្រោះការប្រាក់"),
  );
  assert.ok(
    modalSrc.includes("អនុគ្រោះការប្រាក់ -$") &&
      modalSrc.includes("text-base sm:text-[11px]") &&
      modalSrc.includes("account.totalPayableWithInterestUsd ?? account.balanceDueUsd"),
  );
  assert.ok(
    creditPrinterSrc.includes("កាត់ចូលការប្រាក់៖") &&
      creditPrinterSrc.includes("ដើមសល់") &&
      creditPrinterSrc.includes("[បង់ការប្រាក់]"),
  );
  assert.equal(
    creditPrinterSrc.includes('? "✅ សងដាច់ 100%'),
    false,
    "Bluetooth ESC/POS thermal receipt footer must not contain raw ✅ emoji",
  );
  assert.equal(/\p{Extended_Pictographic}/u.test(tabSrc), false, "DepotCreditBookTab must remain emoji-free");
  assert.equal(/\p{Extended_Pictographic}/u.test(modalSrc), false, "DepotDebtAgreementModal must remain emoji-free");
});

test("Pre-deploy final sweep: Archiver protects active BK-* & carried interest, Cambodia UTC+7 monthly collections, P&L interest tracking, Mart Credit chips & SW v11", () => {
  // 1. Archiver strictly protects active unconverted Phone Bookings (BK-*) & invoices with remaining carriedInterestUsd > 0
  const nowMs = Date.parse("2027-01-01T12:00:00.000Z");
  const arch = findArchivableOldRecords({
    depotOrders: [
      {
        id: "BK-20250101-1001",
        doc_type: "quotation",
        status: "quoted",
        total_usd: 400,
        paid_usd: 100,
        created_at: "2025-01-01T05:00:00.000Z",
        items: [{ name: "ស៊ីម៉ង់ត៍" }],
      },
      {
        id: "DP-20250101-2002",
        doc_type: "invoice",
        status: "confirmed",
        delivery_status: "delivered",
        total_usd: 1000,
        paid_usd: 1000,
        created_at: "2025-01-01T05:00:00.000Z",
        items: [{ name: "ដែក", credit_meta: { carriedInterestUsd: 350 } }],
      },
      {
        id: "DP-20250101-3003",
        doc_type: "invoice",
        status: "completed",
        delivery_status: "delivered",
        total_usd: 500,
        paid_usd: 500,
        created_at: "2025-01-01T05:00:00.000Z",
        items: [{ name: "ខ្សាច់" }],
      },
    ],
    martOrders: [],
    olderThanDays: 365,
    nowMs,
  });
  assert.equal(arch.depotArchiveOrders.length, 1);
  assert.equal(arch.depotArchiveOrders[0].id, "DP-20250101-3003");
  assert.equal(arch.skippedUnpaidCount, 2);

  // 2. Monthly Credit Collections respects Cambodia UTC+7 boundary & separates principal vs interest
  const sampleAccs = [{ allOrders: [{ id: "CR-1" }] }];
  const samplePays = [
    // 2026-12-31 18:30 UTC = 2027-01-01 01:30 AM Cambodia time -> belongs to 2027-01!
    {
      id: 1,
      order_id: "CR-1",
      amount_usd: 500,
      payment_method: "cash",
      reference_note: "[ការប្រាក់ / Interest] សងការប្រាក់",
      created_at: "2026-12-31T18:30:00.000Z",
    },
    {
      id: 2,
      order_id: "CR-1",
      amount_usd: 300,
      payment_method: "bank",
      reference_note: "បង់សងប្រាក់ដើម FIFO",
      created_at: "2027-01-01T06:00:00.000Z",
    },
  ];
  const janCol = computeCreditBookMonthlyCollections({
    accounts: sampleAccs,
    payments: samplePays,
    monthKey: "2027-01",
  });
  assert.equal(janCol.totalUsd, 800);
  assert.equal(janCol.interestUsd, 500);
  assert.equal(janCol.principalUsd, 300);
  assert.equal(janCol.count, 2);

  // 3. Depot Analytics tracks interestCollectedUsd cleanly
  const pnl = computeDepotAnalytics({
    orders: [],
    payments: samplePays,
    expenses: [],
    period: "all",
    todayKey: "2027-01-01",
  });
  assert.equal(pnl.collectedUsd, 800);
  assert.equal(pnl.interestCollectedUsd, 500);

  // 4. buildDepotCreditBook sorts carried-interest-only accounts above $0 settled accounts
  const sortedBook = buildDepotCreditBook({
    orders: [
      {
        id: "CR-SETTLED",
        doc_type: "invoice",
        status: "completed",
        customer_name: "Settled User",
        total_usd: 500,
        paid_usd: 500,
        created_at: "2025-01-01T05:00:00.000Z",
        items: [{ is_legacy_credit: true }],
      },
      {
        id: "CR-CARRIED",
        doc_type: "invoice",
        status: "confirmed",
        customer_name: "Carried Int User",
        total_usd: 1000,
        paid_usd: 1000,
        created_at: "2026-01-01T05:00:00.000Z",
        items: [
          {
            is_legacy_credit: true,
            credit_meta: { carriedInterestUsd: 400, interestStartDate: "2027-01-01", interestAccountingV2: true },
          },
        ],
      },
    ],
    payments: [],
    customers: [],
    todayKey: "2027-01-01",
  });
  assert.equal(sortedBook.accounts[0].name, "Carried Int User");

  // 5. Wiring checks: DepotReportsTab, api/daily-report.js, Mart CustomerCredits & SW v11
  const repTabSrc = fs.readFileSync(path.join(ROOT, "src/features/depot/tabs/DepotReportsTab.jsx"), "utf8");
  const dailySrc = fs.readFileSync(path.join(ROOT, "api/daily-report.js"), "utf8");
  const martCredSrc = fs.readFileSync(path.join(ROOT, "src/features/mart/tabs/CustomerCredits.jsx"), "utf8");
  const swSrc = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");

  assert.ok(repTabSrc.includes("!isLegacyCreditOrder(o) && (o.delivery_status === \"pending\""));
  assert.ok(repTabSrc.includes("analytics.interestCollectedUsd"));
  assert.ok(dailySrc.includes("credit_meta?.carriedInterestUsd"));
  assert.ok(martCredSrc.includes("text-base sm:text-sm font-bold text-slate-900") && martCredSrc.includes("bg-blue-600 text-white shadow-sm"));
  assert.ok(swSrc.includes('const CACHE_NAME = "sophea-mart-shell-v11"'));
});
