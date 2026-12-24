// Persistent Sokleang Depot Settings (Profile, Own KHQR, Saved Drivers, Delivery Slip Prefs)
// Synced to Supabase store_settings ("depot_settings") + cached in localStorage for 0ms startup.
import { loadLocalKhqrConfig } from "../../../shared/utils/storePrefs.js";

const DEPOT_SETTINGS_KEY = "sokleang_depot_settings_v1";

export function sanitizeInvoicePrefix(raw, fallback = "DP") {
  const cleaned = String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
  return cleaned.length >= 2 ? cleaned : fallback;
}

export const DEFAULT_DEPOT_SETTINGS = {
  depot_name_km: "ដេប៉ូលក់គ្រឿងសំណង់ សុខលាង",
  depot_name_en: "SOKLEANG DEPOT",
  phone: "012 239 140",
  address: "ខេត្តព្រៃវែង, កម្ពុជា",
  tagline: "ស៊ីម៉ង់ត៍ • ដែកសំណង់ • ខ្សាច់ • ថ្ម • ឥដ្ឋ • ស័ង្កសី • ថ្នាំលាប • គ្រឿងសំណង់គ្រប់ប្រភេទ",
  receipt_footer: "សូមពិនិត្យទំនិញឱ្យបានត្រឹមត្រូវមុនទទួល — សូមអរគុណ!",
  invoice_prefix: "DP",
  bank_account_text: "",
  hide_prices_on_driver_slip: true,
  show_cod_on_driver_slip: true,
  khqr: {
    bakong_account_id: "",
    account_type: "individual",
    merchant_name: "SOKLEANG DEPOT",
    merchant_city: "Prey Veng",
    merchant_id: "",
    account_information: "",
    acquiring_bank: "",
    store_label: "Sokleang Depot",
    static_qr_image: "",
    auto_verify_payment: false,
  },
  drivers: [],
};

export function normalizeDepotSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const rawKhqr = src.khqr && typeof src.khqr === "object" ? src.khqr : {};
  const rawDrivers = Array.isArray(src.drivers) ? src.drivers : [];

  const cleanDrivers = rawDrivers
    .filter((d) => d && String(d.name || "").trim())
    .slice(0, 30)
    .map((d, idx) => ({
      id: String(d.id || `drv-${idx + 1}`),
      name: String(d.name || "").trim().slice(0, 60),
      phone: String(d.phone || "").trim().slice(0, 30),
      vehicle: String(d.vehicle || "").trim().slice(0, 50),
      telegram: String(d.telegram || "")
        .trim()
        .replace(/^@/, "")
        .slice(0, 40),
    }));

  return {
    depot_name_km:
      String(src.depot_name_km ?? DEFAULT_DEPOT_SETTINGS.depot_name_km).trim() ||
      DEFAULT_DEPOT_SETTINGS.depot_name_km,
    depot_name_en:
      String(src.depot_name_en ?? DEFAULT_DEPOT_SETTINGS.depot_name_en).trim() ||
      DEFAULT_DEPOT_SETTINGS.depot_name_en,
    phone:
      String(src.phone ?? DEFAULT_DEPOT_SETTINGS.phone).trim() ||
      DEFAULT_DEPOT_SETTINGS.phone,
    address:
      String(src.address ?? DEFAULT_DEPOT_SETTINGS.address).trim() ||
      DEFAULT_DEPOT_SETTINGS.address,
    tagline:
      String(src.tagline ?? DEFAULT_DEPOT_SETTINGS.tagline).trim() ||
      DEFAULT_DEPOT_SETTINGS.tagline,
    receipt_footer:
      String(src.receipt_footer ?? DEFAULT_DEPOT_SETTINGS.receipt_footer).trim() ||
      DEFAULT_DEPOT_SETTINGS.receipt_footer,
    invoice_prefix: sanitizeInvoicePrefix(src.invoice_prefix, "DP"),
    bank_account_text: String(src.bank_account_text || "").trim().slice(0, 120),
    hide_prices_on_driver_slip:
      src.hide_prices_on_driver_slip !== undefined
        ? Boolean(src.hide_prices_on_driver_slip)
        : true,
    show_cod_on_driver_slip:
      src.show_cod_on_driver_slip !== undefined
        ? Boolean(src.show_cod_on_driver_slip)
        : true,
    khqr: {
      bakong_account_id: String(rawKhqr.bakong_account_id || "").trim(),
      account_type: rawKhqr.account_type === "merchant" ? "merchant" : "individual",
      merchant_name:
        String(rawKhqr.merchant_name || "SOKLEANG DEPOT").trim().slice(0, 25) ||
        "SOKLEANG DEPOT",
      merchant_city:
        String(rawKhqr.merchant_city || "Prey Veng").trim().slice(0, 15) ||
        "Prey Veng",
      merchant_id: String(rawKhqr.merchant_id || "").trim().slice(0, 32),
      account_information: String(rawKhqr.account_information || "").trim().slice(0, 32),
      acquiring_bank: String(rawKhqr.acquiring_bank || "").trim().slice(0, 32),
      store_label:
        String(rawKhqr.store_label || "Sokleang Depot").trim().slice(0, 25) ||
        "Sokleang Depot",
      static_qr_image: String(rawKhqr.static_qr_image || "").trim(),
      auto_verify_payment: Boolean(rawKhqr.auto_verify_payment),
    },
    drivers: cleanDrivers,
  };
}

export function loadLocalDepotSettings() {
  try {
    if (typeof localStorage === "undefined") {
      return normalizeDepotSettings(DEFAULT_DEPOT_SETTINGS);
    }
    const raw = JSON.parse(localStorage.getItem(DEPOT_SETTINGS_KEY) || "null");
    return normalizeDepotSettings(raw);
  } catch {
    return normalizeDepotSettings(DEFAULT_DEPOT_SETTINGS);
  }
}

export function saveLocalDepotSettings(settings) {
  const clean = normalizeDepotSettings(settings);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(DEPOT_SETTINGS_KEY, JSON.stringify(clean));
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("depot-settings-updated", { detail: { depotSettings: clean } }),
      );
    }
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}

/**
 * Returns Sokleang Depot's own KHQR config if configured, otherwise seamlessly falls back
 * to the main store's KHQR config so payments always work out of the box.
 */
export function getEffectiveDepotKhqrConfig(depotSettings = null) {
  const settings = depotSettings
    ? normalizeDepotSettings(depotSettings)
    : loadLocalDepotSettings();
  if (settings.khqr?.bakong_account_id || settings.khqr?.static_qr_image) {
    return { ...settings.khqr, source: "depot" };
  }
  const fallback = loadLocalKhqrConfig();
  return {
    ...settings.khqr,
    ...fallback,
    static_qr_image: "",
    source: fallback?.bakong_account_id ? "mart_fallback" : "none",
  };
}
