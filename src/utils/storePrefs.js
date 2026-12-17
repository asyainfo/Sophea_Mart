// Store-wide preferences synced cleanly between localStorage (0ms startup) and Supabase store_settings.
import { setRuntimeExchangeRate, USD_TO_KHR } from "./currency.js";

const RATE_STORAGE_KEY = "sophea_exchange_rate_khr_v2";
const KHQR_STORAGE_KEY = "sophea_khqr_config_v2";

export const DEFAULT_KHQR_CONFIG = {
  bakong_account_id: "",
  account_type: "individual", // "individual" | "merchant"
  merchant_name: "SOPHEA MART",
  merchant_city: "Phnom Penh",
  merchant_id: "",
  account_information: "",
  acquiring_bank: "",
  store_label: "Sophea Mart",
  auto_verify_payment: false,
};

export function clampExchangeRate(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 3000 || n > 6000) return USD_TO_KHR;
  return Math.round(n);
}

export function loadLocalExchangeRate() {
  try {
    const raw = localStorage.getItem(RATE_STORAGE_KEY);
    if (!raw) return USD_TO_KHR;
    const rate = clampExchangeRate(raw);
    setRuntimeExchangeRate(rate);
    return rate;
  } catch {
    return USD_TO_KHR;
  }
}

export function saveLocalExchangeRate(rate) {
  const safe = clampExchangeRate(rate);
  setRuntimeExchangeRate(safe);
  try {
    localStorage.setItem(RATE_STORAGE_KEY, String(safe));
    window.dispatchEvent(
      new CustomEvent("store-prefs-updated", { detail: { exchangeRate: safe } }),
    );
  } catch {
    // Ignore storage quota issues
  }
  return safe;
}

export function loadLocalKhqrConfig() {
  try {
    const raw = localStorage.getItem(KHQR_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_KHQR_CONFIG };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_KHQR_CONFIG };
    return {
      ...DEFAULT_KHQR_CONFIG,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_KHQR_CONFIG };
  }
}

export function saveLocalKhqrConfig(cfg) {
  const clean = {
    bakong_account_id: String(cfg?.bakong_account_id || "").trim(),
    account_type: cfg?.account_type === "merchant" ? "merchant" : "individual",
    merchant_name: String(cfg?.merchant_name || "SOPHEA MART").trim().slice(0, 25) || "SOPHEA MART",
    merchant_city: String(cfg?.merchant_city || "Phnom Penh").trim().slice(0, 15) || "Phnom Penh",
    merchant_id: String(cfg?.merchant_id || "").trim().slice(0, 32),
    account_information: String(cfg?.account_information || "").trim().slice(0, 32),
    acquiring_bank: String(cfg?.acquiring_bank || "").trim().slice(0, 32),
    store_label: String(cfg?.store_label || "Sophea Mart").trim().slice(0, 25),
    auto_verify_payment: Boolean(cfg?.auto_verify_payment),
  };
  try {
    localStorage.setItem(KHQR_STORAGE_KEY, JSON.stringify(clean));
    window.dispatchEvent(
      new CustomEvent("store-prefs-updated", { detail: { khqrConfig: clean } }),
    );
  } catch {
    // Ignore storage quota issues
  }
  return clean;
}

// Hydrate runtime currency formatter immediately on import
if (typeof window !== "undefined") {
  loadLocalExchangeRate();
}
