// Store-wide preferences synced cleanly between localStorage (0ms startup) and Supabase store_settings.
import { setRuntimeExchangeRate, USD_TO_KHR } from "./currency.js";
import { DEFAULT_REAL_ABA_KHQR, healKhqrConfigWithDefault } from "./khqr.js";

const RATE_STORAGE_KEY = "sophea_exchange_rate_khr_v2";
const KHQR_STORAGE_KEY = "sophea_khqr_config_v2";

export const DEFAULT_KHQR_CONFIG = {
  ...DEFAULT_REAL_ABA_KHQR,
  store_label: "Sophea Mart",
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
    if (typeof localStorage === "undefined") return { ...DEFAULT_KHQR_CONFIG };
    const raw = localStorage.getItem(KHQR_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_KHQR_CONFIG };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_KHQR_CONFIG };
    return healKhqrConfigWithDefault(parsed, "Sophea Mart");
  } catch {
    return { ...DEFAULT_KHQR_CONFIG };
  }
}

export function saveLocalKhqrConfig(cfg) {
  const clean = healKhqrConfigWithDefault(cfg, "Sophea Mart");
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(KHQR_STORAGE_KEY, JSON.stringify(clean));
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("store-prefs-updated", { detail: { khqrConfig: clean } }),
      );
    }
  } catch {
    // Ignore storage quota issues
  }
  return clean;
}

// Hydrate runtime currency formatter immediately on import
if (typeof window !== "undefined") {
  loadLocalExchangeRate();
}
