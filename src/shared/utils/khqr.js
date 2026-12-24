// Pure ESM EMVCo Bakong KHQR Generator (zero Node Buffer / CommonJS polyfills needed in Vite)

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

function formatAmount(amount, currencyCode) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return "";
  if (currencyCode === "116") {
    return String(Math.round(num));
  }
  return Number.isInteger(num) ? String(num) : num.toFixed(2);
}

/**
 * Generates an EMVCo compliant Bakong KHQR payload string for Individual or Merchant accounts.
 * Compatible with Bakong App, ABA Mobile, ACLEDA, Wing, and all KHQR-supporting banks.
 */
export function buildDynamicKhqr({
  bakongAccountID,
  accountType = "individual",
  merchantName = "SOPHEA MART",
  merchantCity = "Phnom Penh",
  merchantID = "",
  accountInformation = "",
  acquiringBank = "",
  amount = 0,
  currency = "USD",
  billNumber = "",
  storeLabel = "",
  terminalLabel = "",
  purposeOfTransaction = "",
  mobileNumber = "",
  expirationTimestamp = "",
} = {}) {
  const acctId = String(bakongAccountID || "").trim();
  if (!acctId || !acctId.includes("@")) {
    return { qr: "", error: "Valid Bakong Account ID is required (e.g. name@aba)" };
  }

  const safeName = String(merchantName || "SOPHEA MART").trim().slice(0, 25);
  const safeCity = String(merchantCity || "Phnom Penh").trim().slice(0, 15);
  const currencyCode = String(currency).toUpperCase() === "KHR" ? "116" : "840";
  const formattedAmt = formatAmount(amount, currencyCode);
  const isDynamic = Boolean(formattedAmt);

  // Tag 00: Payload Format Indicator
  let payload = encodeTag("00", "01");
  // Tag 01: Point of Initiation Method ("12" Dynamic with amount, "11" Static)
  payload += encodeTag("01", isDynamic ? "12" : "11");

  // Tag 29 (Individual) or Tag 30 (Merchant)
  if (accountType === "merchant" && merchantID) {
    let sub = encodeTag("00", acctId.slice(0, 32));
    sub += encodeTag("01", String(merchantID).trim().slice(0, 32));
    if (acquiringBank) {
      sub += encodeTag("02", String(acquiringBank).trim().slice(0, 32));
    }
    payload += encodeTag("30", sub);
  } else {
    let sub = encodeTag("00", acctId.slice(0, 32));
    if (accountInformation) {
      sub += encodeTag("01", String(accountInformation).trim().slice(0, 32));
    }
    if (acquiringBank) {
      sub += encodeTag("02", String(acquiringBank).trim().slice(0, 32));
    }
    payload += encodeTag("29", sub);
  }

  // Tag 52: Merchant Category Code (5999 = Miscellaneous / Retail Mart)
  payload += encodeTag("52", "5999");
  // Tag 53: Transaction Currency (840 = USD, 116 = KHR)
  payload += encodeTag("53", currencyCode);

  // Tag 54: Transaction Amount (only on dynamic QR)
  if (isDynamic) {
    payload += encodeTag("54", formattedAmt);
  }

  // Tag 58: Country Code
  payload += encodeTag("58", "KH");
  // Tag 59: Merchant Name
  payload += encodeTag("59", safeName);
  // Tag 60: Merchant City
  payload += encodeTag("60", safeCity);

  // Tag 62: Additional Data Field Template
  let addData = "";
  if (billNumber) addData += encodeTag("01", String(billNumber).trim().slice(0, 25));
  if (mobileNumber) addData += encodeTag("02", String(mobileNumber).trim().slice(0, 25));
  if (storeLabel) addData += encodeTag("03", String(storeLabel).trim().slice(0, 25));
  if (terminalLabel) addData += encodeTag("07", String(terminalLabel).trim().slice(0, 25));
  if (purposeOfTransaction) addData += encodeTag("08", String(purposeOfTransaction).trim().slice(0, 25));
  if (addData) {
    payload += encodeTag("62", addData);
  }

  // Tag 99: Timestamp (required by Bakong spec for dynamic KHQR with expiration or created_at)
  if (isDynamic) {
    const nowMs = String(Date.now());
    const expMs = String(expirationTimestamp || Date.now() + 15 * 60 * 1000);
    const tsSub = encodeTag("00", nowMs) + encodeTag("01", expMs);
    payload += encodeTag("99", tsSub);
  }

  // Tag 63: CRC placeholder ("6304") + 4-char CRC-16/CCITT-FALSE
  const crcInput = `${payload}6304`;
  const crc = computeCrc16Ccitt(crcInput);
  return { qr: `${crcInput}${crc}`, error: null };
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

/**
 * Decodes an existing ABA / Bakong / ACLEDA EMVCo KHQR string so store owners
 * can upload any existing KHQR photo and auto-fill their Bakong ID & merchant details.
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

  return {
    data: {
      bakong_account_id: bakongAccountId,
      account_type: isMerchant ? "merchant" : "individual",
      merchant_id: isMerchant ? String(sub["01"] || "").trim() : "",
      account_information: !isMerchant ? String(sub["01"] || "").trim() : "",
      acquiring_bank: String(sub["02"] || "").trim(),
      merchant_name: String(root["59"] || "SOPHEA MART").trim(),
      merchant_city: String(root["60"] || "Phnom Penh").trim(),
      store_label: String(addData["03"] || "").trim() || "Sophea Mart",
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

/**
 * Formats customer-facing KHQR bank branding without exposing technical Bakong SWIFT routing IDs
 * like `abaakhppxxx@abaa` (which look unfamiliar/suspicious to retail customers).
 */
export function getCustomerKhqrPresentation(khqrCfg = {}, fallbackMerchant = "SOPHEA MART") {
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

  // Only show a clean numeric bank account number if available (never raw @routing handles)
  const rawAcct = String(khqrCfg?.account_information || "").trim();
  const digitsOnly = rawAcct.replace(/[^0-9]/g, "");
  const accountNumber =
    digitsOnly.length >= 6 && digitsOnly.length <= 16 && !rawAcct.includes("@")
      ? digitsOnly.replace(/(\d{3})(?=\d)/g, "$1 ").trim()
      : "";

  const subtitle = accountNumber
    ? `${bankLabel} • ${accountNumber}`
    : `${bankLabel} • Bakong KHQR`;

  return {
    merchantName,
    bankLabel,
    accountNumber,
    subtitle,
  };
}
