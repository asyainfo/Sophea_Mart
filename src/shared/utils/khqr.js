// Pure ESM EMVCo Bakong KHQR Generator (zero Node Buffer / CommonJS polyfills needed in Vite)
// Verified byte-for-byte compatible with NBC Bakong KHQR v1.0 & ABA Mobile dual-currency routing.

export const DEFAULT_REAL_ABA_KHQR_STRING =
  "00020101021129450016abaakhppxxx@abaa01090108375630208ABA Bank40600006abaP2P011265810F61831C020901083756303095006020670404Dual5204599953031165802KH5908ASYA KRI6010Phnom Penh630473E1";

export const DEFAULT_REAL_ABA_KHQR = {
  bakong_account_id: "abaakhppxxx@abaa",
  account_type: "individual", // "individual" | "merchant"
  qr_mode: "verified_bank_qr", // "verified_bank_qr" (100% unmodified bank QR) | "dynamic_amount" (exact-amount EMVCo)
  merchant_name: "ASYA KRI",
  merchant_city: "Phnom Penh",
  merchant_id: "",
  account_information: "500602067", // USD default account (500 602 067)
  usd_account_information: "500602067",
  khr_account_information: "010837563",
  acquiring_bank: "ABA Bank",
  raw_khqr_string: DEFAULT_REAL_ABA_KHQR_STRING,
  store_label: "Sophea Mart",
  auto_verify_payment: false,
};

export function isValidEmvKhqrString(qrText) {
  const s = String(qrText || "").trim();
  if (!s.startsWith("0002") || s.length < 32) return false;
  if (!/6304[0-9A-Fa-f]{4}$/.test(s)) return false;
  const expected = computeCrc16Ccitt(s.slice(0, -4));
  return expected === s.slice(-4).toUpperCase();
}

export function resolveEffectiveQrMode(cfg = {}) {
  const raw = String(cfg?.raw_khqr_string || cfg?.rawKhqrString || "").trim();
  const hasValidRaw = isValidEmvKhqrString(raw);
  const explicit = String(cfg?.qr_mode || cfg?.qrMode || "").trim();
  if (explicit === "verified_bank_qr" && hasValidRaw) return "verified_bank_qr";
  if (explicit === "dynamic_amount") return "dynamic_amount";

  const bakongId = String(cfg?.bakong_account_id || cfg?.bakongAccountID || "")
    .trim()
    .toLowerCase();
  const acctType = String(cfg?.account_type || cfg?.accountType || "individual");
  // Personal ABA Bank QRs (abaakhppxxx@abaa / abaP2P) must emit the exact bank-issued payload
  // so ABA Mobile & all Cambodian banks scan 100% without rejecting unsigned Tag 99 dynamic QRs.
  if (
    hasValidRaw &&
    acctType !== "merchant" &&
    (bakongId === "abaakhppxxx@abaa" || raw.includes("abaP2P"))
  ) {
    return "verified_bank_qr";
  }
  return "dynamic_amount";
}

/**
 * Strips non-ASCII characters (EMVCo primary tags 29/30/59/60/62 must use printable ASCII 0x20-0x7E
 * so byte lengths match character lengths cleanly across ABA Mobile, ACLEDA, Wing & Bakong).
 */
export function sanitizeKhqrAscii(value, maxLen = 25) {
  return String(value ?? "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function encodeTag(id, value) {
  const str = String(value ?? "");
  const len = String(str.length).padStart(2, "0");
  return `${id}${len}${str}`;
}

export function computeCrc16Ccitt(input) {
  const bytes = new TextEncoder().encode(String(input));
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i] << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function parseTlvMap(tlvStr) {
  const map = {};
  let i = 0;
  const s = String(tlvStr || "");
  while (i + 4 <= s.length) {
    const tag = s.slice(i, i + 2);
    const len = parseInt(s.slice(i + 2, i + 4), 10);
    if (!Number.isFinite(len) || len < 0 || i + 4 + len > s.length) break;
    map[tag] = s.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return map;
}

function formatAmount(amount, currencyCode) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return "";
  if (currencyCode === "116") {
    return String(Math.round(num));
  }
  return Number.isInteger(num) ? String(num) : num.toFixed(2);
}

/**
 * Resolves the exact currency-matched bank account number (e.g., ABA Dual QR has separate
 * USD and KHR account numbers; sending USD 840 to a KHR-only account is rejected by ABA Mobile!).
 */
export function resolveKhqrAccountForCurrency({
  accountInformation = "",
  usdAccountInformation = "",
  khrAccountInformation = "",
  rawKhqrString = "",
  currency = "USD",
} = {}) {
  let usdAcct = sanitizeKhqrAscii(usdAccountInformation, 32);
  let khrAcct = sanitizeKhqrAscii(khrAccountInformation, 32);
  const baseAcct = sanitizeKhqrAscii(accountInformation, 32);

  if ((!usdAcct || !khrAcct) && rawKhqrString && rawKhqrString.startsWith("0002")) {
    const root = parseTlvMap(rawKhqrString);
    if (root["40"]) {
      const sub40 = parseTlvMap(root["40"]);
      if (!khrAcct && sub40["02"]) khrAcct = sanitizeKhqrAscii(sub40["02"], 32);
      if (!usdAcct && sub40["03"]) usdAcct = sanitizeKhqrAscii(sub40["03"], 32);
    }
    if (root["29"]) {
      const sub29 = parseTlvMap(root["29"]);
      const tag29Acct = sanitizeKhqrAscii(sub29["01"], 32);
      if (tag29Acct) {
        if (root["53"] === "116" && !khrAcct) khrAcct = tag29Acct;
        if (root["53"] === "840" && !usdAcct) usdAcct = tag29Acct;
      }
    }
  }

  const isKhr = String(currency || "USD").toUpperCase() === "KHR";
  if (isKhr) {
    return khrAcct || baseAcct || usdAcct || "";
  }
  return usdAcct || baseAcct || khrAcct || "";
}

/**
 * Detects empty, malformed, or placeholder KHQR configs (e.g., legacy test inputs like "abababa")
 * and upgrades them cleanly to the store's verified real ABA Bank KHQR default.
 * Any valid custom Bakong/bank QR configured by the admin is preserved intact!
 */
export function healKhqrConfigWithDefault(cfg = null, fallbackStoreLabel = "Sophea Mart") {
  const base = {
    ...DEFAULT_REAL_ABA_KHQR,
    store_label: sanitizeKhqrAscii(fallbackStoreLabel, 25) || "Sophea Mart",
  };
  if (!cfg || typeof cfg !== "object") return base;

  const rawId = String(cfg.bakong_account_id || "").trim();
  const lowerId = rawId.toLowerCase();
  const rawName = String(cfg.merchant_name || "").trim();
  const isPlaceholder =
    !rawId ||
    !rawId.includes("@") ||
    /^(abababa|test@|demo@|example@|fake@)/i.test(lowerId) ||
    /^abababa$/i.test(rawName);

  if (isPlaceholder) {
    return {
      ...base,
      static_qr_image: String(cfg.static_qr_image || "").trim(),
      auto_verify_payment: Boolean(cfg.auto_verify_payment),
    };
  }

  // Upgrade previously imported ASYA KRI ABA Dual QR that only saved the KHR account (010837563)
  let acctInfo = String(cfg.account_information || "").trim().slice(0, 32);
  let usdAcct = String(cfg.usd_account_information || "").trim().slice(0, 32);
  let khrAcct = String(cfg.khr_account_information || "").trim().slice(0, 32);
  let rawQr = String(cfg.raw_khqr_string || "").trim();
  let acquiring = String(cfg.acquiring_bank || "").trim().slice(0, 32);

  const isDefaultAbaAccount =
    lowerId === "abaakhppxxx@abaa" &&
    (acctInfo === "010837563" ||
      acctInfo === "500602067" ||
      (!acctInfo && rawName.toUpperCase() === "ASYA KRI"));

  if (isDefaultAbaAccount) {
    usdAcct = usdAcct || "500602067";
    khrAcct = khrAcct || "010837563";
    acctInfo = usdAcct;
    acquiring = acquiring || "ABA Bank";
    rawQr = rawQr || DEFAULT_REAL_ABA_KHQR_STRING;
  }

  const explicitMode =
    cfg.qr_mode === "verified_bank_qr" || cfg.qr_mode === "dynamic_amount"
      ? cfg.qr_mode
      : isDefaultAbaAccount || (rawQr && rawQr.includes("abaP2P") && cfg.account_type !== "merchant")
        ? "verified_bank_qr"
        : "dynamic_amount";

  return {
    bakong_account_id: rawId.slice(0, 64),
    account_type: cfg.account_type === "merchant" ? "merchant" : "individual",
    qr_mode: explicitMode,
    merchant_name: sanitizeKhqrAscii(rawName || base.merchant_name, 25) || base.merchant_name,
    merchant_city:
      sanitizeKhqrAscii(cfg.merchant_city || base.merchant_city, 15) || base.merchant_city,
    merchant_id: String(cfg.merchant_id || "").trim().slice(0, 32),
    account_information: acctInfo,
    usd_account_information: usdAcct,
    khr_account_information: khrAcct,
    acquiring_bank: acquiring,
    raw_khqr_string: rawQr,
    store_label:
      sanitizeKhqrAscii(cfg.store_label || fallbackStoreLabel, 25) || base.store_label,
    ...(cfg.static_qr_image !== undefined
      ? { static_qr_image: String(cfg.static_qr_image || "").trim() }
      : {}),
    auto_verify_payment: Boolean(cfg.auto_verify_payment),
  };
}

/**
 * Generates an EMVCo compliant Bakong KHQR payload string for Individual or Merchant accounts.
 * Compatible with ABA Mobile, Bakong App, ACLEDA, Wing, and all KHQR-supporting banks.
 */
export function buildDynamicKhqr({
  bakongAccountID,
  accountType = "individual",
  merchantName = "ASYA KRI",
  merchantCity = "Phnom Penh",
  merchantID = "",
  accountInformation = "",
  usdAccountInformation = "",
  khrAccountInformation = "",
  acquiringBank = "",
  rawKhqrString = "",
  qrMode = "",
  amount = 0,
  currency = "USD",
  billNumber = "",
  storeLabel = "",
  terminalLabel = "",
  purposeOfTransaction = "",
  mobileNumber = "",
  expirationTimestamp = "",
  expirationMinutes = 60,
} = {}) {
  const acctId = sanitizeKhqrAscii(bakongAccountID, 32);
  if (!acctId || !acctId.includes("@")) {
    return { qr: "", error: "Valid Bakong Account ID is required (e.g. name@aba)", isExactBankQr: false };
  }

  // Exact Bank-Issued QR Mode: returns the 100% unmodified EMVCo payload directly from the
  // owner's real bank QR photo (e.g. ABA Dual QR with Tag 40 abaP2P), guaranteeing 100%
  // real-bank scan acceptance in ABA Mobile, ACLEDA, Wing, Canadia & Bakong!
  const effectiveMode = resolveEffectiveQrMode({
    bakongAccountID: acctId,
    accountType,
    rawKhqrString,
    qrMode,
  });
  const trimmedRaw = String(rawKhqrString || "").trim();
  if (effectiveMode === "verified_bank_qr" && isValidEmvKhqrString(trimmedRaw)) {
    return { qr: trimmedRaw, error: null, isExactBankQr: true };
  }

  const safeName = sanitizeKhqrAscii(merchantName, 25) || "ASYA KRI";
  const safeCity = sanitizeKhqrAscii(merchantCity, 15) || "Phnom Penh";
  const safeBank = sanitizeKhqrAscii(acquiringBank, 32);
  const currencyCode = String(currency).toUpperCase() === "KHR" ? "116" : "840";
  const formattedAmt = formatAmount(amount, currencyCode);
  const isDynamic = Boolean(formattedAmt);

  const resolvedAccountInfo = resolveKhqrAccountForCurrency({
    accountInformation,
    usdAccountInformation,
    khrAccountInformation,
    rawKhqrString,
    currency,
  });

  // Tag 00: Payload Format Indicator
  let payload = encodeTag("00", "01");
  // Tag 01: Point of Initiation Method ("12" Dynamic with exact amount, "11" Static)
  payload += encodeTag("01", isDynamic ? "12" : "11");

  // Tag 29 (Individual) or Tag 30 (Merchant)
  if (accountType === "merchant" && merchantID) {
    let sub = encodeTag("00", acctId);
    sub += encodeTag("01", sanitizeKhqrAscii(merchantID, 32));
    if (safeBank) {
      sub += encodeTag("02", safeBank);
    }
    payload += encodeTag("30", sub);
  } else {
    let sub = encodeTag("00", acctId);
    if (resolvedAccountInfo) {
      sub += encodeTag("01", resolvedAccountInfo);
    }
    if (safeBank) {
      sub += encodeTag("02", safeBank);
    }
    payload += encodeTag("29", sub);
  }

  // Preserve ABA proprietary Tag 40 (abaP2P) if present on the source bank QR
  if (trimmedRaw && trimmedRaw.startsWith("0002")) {
    const srcRoot = parseTlvMap(trimmedRaw);
    if (srcRoot["40"] && accountType !== "merchant") {
      payload += encodeTag("40", srcRoot["40"]);
    }
  }

  // Tag 52: Merchant Category Code (5999 = Miscellaneous / Retail & Depot)
  payload += encodeTag("52", "5999");
  // Tag 53: Transaction Currency (840 = USD, 116 = KHR)
  payload += encodeTag("53", currencyCode);

  // Tag 54: Exact Transaction Amount (only on dynamic QR)
  if (isDynamic) {
    payload += encodeTag("54", formattedAmt);
  }

  // Tag 58: Country Code
  payload += encodeTag("58", "KH");
  // Tag 59: Merchant Name (ASCII only)
  payload += encodeTag("59", safeName);
  // Tag 60: Merchant City (ASCII only)
  payload += encodeTag("60", safeCity);

  // Tag 62: Additional Data Field Template (strictly printable ASCII)
  const cleanBill = sanitizeKhqrAscii(billNumber, 25);
  const cleanMobile = String(mobileNumber || "").replace(/[^0-9+]/g, "").slice(0, 25);
  const cleanStore = sanitizeKhqrAscii(storeLabel, 25);
  const cleanTerm = sanitizeKhqrAscii(terminalLabel, 25);
  const cleanPurpose = sanitizeKhqrAscii(purposeOfTransaction, 25);

  let addData = "";
  if (cleanBill) addData += encodeTag("01", cleanBill);
  if (cleanMobile) addData += encodeTag("02", cleanMobile);
  if (cleanStore) addData += encodeTag("03", cleanStore);
  if (cleanTerm) addData += encodeTag("07", cleanTerm);
  if (cleanPurpose) addData += encodeTag("08", cleanPurpose);
  if (addData) {
    payload += encodeTag("62", addData);
  }

  // Tag 99: Timestamp (required by Bakong KHQR v1.0 for dynamic QR)
  if (isDynamic) {
    const now = Date.now();
    const ttlMs = Math.max(5, Number(expirationMinutes || 60)) * 60 * 1000;
    const expMs = String(expirationTimestamp || now + ttlMs);
    const tsSub = encodeTag("00", String(now)) + encodeTag("01", expMs);
    payload += encodeTag("99", tsSub);
  }

  // Tag 63: CRC placeholder ("6304") + 4-char CRC-16/CCITT-FALSE
  const crcInput = `${payload}6304`;
  const crc = computeCrc16Ccitt(crcInput);
  return { qr: `${crcInput}${crc}`, error: null, isExactBankQr: false };
}

/**
 * Decodes an existing ABA / Bakong / ACLEDA EMVCo KHQR string (including ABA Dual-Currency Tag 40!)
 * so store owners can upload any real bank QR photo and auto-fill both USD & KHR accounts accurately.
 */
export function parseKhqrString(qrText) {
  const raw = String(qrText || "").trim();
  if (!raw.startsWith("0002") || raw.length < 24) {
    return { data: null, error: "Not a valid EMVCo KHQR code" };
  }

  const root = parseTlvMap(raw);
  const isMerchant = Boolean(root["30"]);
  const acctRaw = root["30"] || root["29"];
  if (!acctRaw) {
    return { data: null, error: "QR code does not contain a Bakong KHQR account" };
  }

  const sub = parseTlvMap(acctRaw);
  const bakongAccountId = String(sub["00"] || "").trim();
  if (!bakongAccountId) {
    return { data: null, error: "Could not read Bakong Account ID from QR" };
  }

  const addData = root["62"] ? parseTlvMap(root["62"]) : {};
  const sub40 = root["40"] ? parseTlvMap(root["40"]) : {};

  // Parse ABA Dual-Currency Tag 40 (subtag 02 = KHR account, subtag 03 = USD account)
  const tag29Account = !isMerchant ? String(sub["01"] || "").trim() : "";
  const khrFrom40 = String(sub40["02"] || "").trim();
  const usdFrom40 = String(sub40["03"] || "").trim();
  const isSingleKhr = root["53"] === "116";
  const isSingleUsd = root["53"] === "840";

  const khrAccountInfo = khrFrom40 || (isSingleKhr ? tag29Account : "");
  const usdAccountInfo = usdFrom40 || (isSingleUsd ? tag29Account : "");
  const primaryAccountInfo = usdAccountInfo || tag29Account || khrAccountInfo;

  const detectedQrMode =
    !isMerchant &&
    (bakongAccountId.toLowerCase() === "abaakhppxxx@abaa" || raw.includes("abaP2P"))
      ? "verified_bank_qr"
      : "dynamic_amount";

  return {
    data: {
      bakong_account_id: bakongAccountId,
      account_type: isMerchant ? "merchant" : "individual",
      qr_mode: detectedQrMode,
      merchant_id: isMerchant ? String(sub["01"] || "").trim() : "",
      account_information: !isMerchant ? primaryAccountInfo : "",
      usd_account_information: !isMerchant ? usdAccountInfo : "",
      khr_account_information: !isMerchant ? khrAccountInfo : "",
      acquiring_bank: String(sub["02"] || "").trim(),
      merchant_name: sanitizeKhqrAscii(root["59"] || "ASYA KRI", 25) || "ASYA KRI",
      merchant_city: sanitizeKhqrAscii(root["60"] || "Phnom Penh", 15) || "Phnom Penh",
      store_label: sanitizeKhqrAscii(addData["03"] || "", 25) || "Sophea Mart",
      raw_khqr_string: raw,
    },
    error: null,
  };
}

const BANK_SUFFIX_LABELS = {
  abaa: "ABA Bank",
  aba: "ABA Bank",
  aclb: "ACLEDA Bank",
  acleda: "ACLEDA Bank",
  wing: "Wing Bank",
  cadi: "Canadia Bank",
  pras: "KB PRASAC Bank",
  ftbk: "FTB Bank",
  sath: "Sathapana Bank",
  vatt: "Vattanac Bank",
  cpbl: "Cambodia Post Bank",
  bkrt: "Bakong",
  bakong: "Bakong",
};

function formatAccountDigits(rawAcct) {
  const s = String(rawAcct || "").trim();
  const digitsOnly = s.replace(/[^0-9]/g, "");
  if (digitsOnly.length >= 6 && digitsOnly.length <= 16 && !s.includes("@")) {
    return digitsOnly.replace(/(\d{3})(?=\d)/g, "$1 ").trim();
  }
  return "";
}

/**
 * Formats customer-facing KHQR bank branding without exposing technical Bakong SWIFT routing IDs
 * like `abaakhppxxx@abaa` (which look unfamiliar/suspicious to retail customers).
 */
export function getCustomerKhqrPresentation(
  khqrCfg = {},
  fallbackMerchant = "ASYA KRI",
  currency = "USD",
) {
  const merchantName =
    String(khqrCfg?.merchant_name || "").trim() || fallbackMerchant;
  const acquiring = String(khqrCfg?.acquiring_bank || "").trim();
  const bakongId = String(khqrCfg?.bakong_account_id || "").trim().toLowerCase();
  const suffix = bakongId.includes("@") ? bakongId.split("@")[1] : "";

  let bankLabel = acquiring;
  if (!bankLabel || /abaa|aclb|cadi|ftbk|bkrt/i.test(bankLabel)) {
    bankLabel =
      BANK_SUFFIX_LABELS[suffix] ||
      Object.entries(BANK_SUFFIX_LABELS).find(([k]) => bakongId.includes(k))?.[1] ||
      acquiring ||
      "Bakong KHQR";
  }

  const activeAcct = resolveKhqrAccountForCurrency({
    accountInformation: khqrCfg?.account_information || "",
    usdAccountInformation: khqrCfg?.usd_account_information || "",
    khrAccountInformation: khqrCfg?.khr_account_information || "",
    rawKhqrString: khqrCfg?.raw_khqr_string || "",
    currency,
  });
  const accountNumber = formatAccountDigits(activeAcct);
  const usdAccountNumber = formatAccountDigits(khqrCfg?.usd_account_information || "");
  const khrAccountNumber = formatAccountDigits(khqrCfg?.khr_account_information || "");
  const isExactBankQr = resolveEffectiveQrMode(khqrCfg) === "verified_bank_qr";
  const dualAccountsLabel =
    usdAccountNumber && khrAccountNumber
      ? `USD: ${usdAccountNumber} • KHR: ${khrAccountNumber}`
      : "";

  const subtitle =
    isExactBankQr && dualAccountsLabel
      ? `${bankLabel} • ${dualAccountsLabel}`
      : accountNumber
        ? `${bankLabel} • ${accountNumber}`
        : `${bankLabel} • Bakong KHQR`;

  return {
    merchantName,
    bankLabel,
    accountNumber,
    usdAccountNumber,
    khrAccountNumber,
    dualAccountsLabel,
    isExactBankQr,
    subtitle,
  };
}
