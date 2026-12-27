// Persistent Sokleang Depot Settings (Profile, Own KHQR, Saved Drivers, Delivery Slip Prefs)
// Synced to Supabase store_settings ("depot_settings") + cached in localStorage for 0ms startup.
import { loadLocalKhqrConfig } from "../../../shared/utils/storePrefs.js";
import { DEFAULT_REAL_ABA_KHQR, healKhqrConfigWithDefault } from "../../../shared/utils/khqr.js";

const DEPOT_SETTINGS_KEY = "sokleang_depot_settings_v1";

export function sanitizeInvoicePrefix(raw, fallback = "DP") {
  const cleaned = String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
  return cleaned.length >= 2 ? cleaned : fallback;
}

export const DEPOT_PRINT_FONT_PRESETS = [
  { id: "compact", scale: 0.9, short: "S", labelKm: "តូច (S)", labelEn: "Small (S)" },
  { id: "normal", scale: 1.0, short: "M", labelKm: "មធ្យម (M)", labelEn: "Standard (M)" },
  { id: "large", scale: 1.15, short: "L", labelKm: "ធំ (L)", labelEn: "Large (L)" },
  { id: "xlarge", scale: 1.3, short: "XL", labelKm: "ធំពិសេស (XL)", labelEn: "Extra Large (XL)" },
];

export function clampPrintFontScale(raw, fallback = 1.0) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.round(Math.min(1.4, Math.max(0.85, n)) * 100) / 100;
}

export const DEFAULT_DEPOT_SETTINGS = {
  depot_name_km: "ដេប៉ូលក់គ្រឿងសំណង់ សុខលាង",
  depot_name_en: "SOKLEANG DEPOT",
  phone: "012 239 140",
  address: "ខេត្តព្រៃវែង, កម្ពុជា",
  tagline: "ស៊ីម៉ង់ត៍ • ដែកសំណង់ • ខ្សាច់ • ថ្ម • ឥដ្ឋ • ស័ង្កសី • ថ្នាំលាប • គ្រឿងសំណង់គ្រប់ប្រភេទ",
  receipt_footer: "សូមពិនិត្យទំនិញឱ្យបានត្រឹមត្រូវមុនទទួល — សូមអរគុណ!",
  invoice_prefix: "DP",
  bank_account_text: "ABA USD: 500 602 067 • KHR: 010 837 563 (ASYA KRI)",
  print_font_scale: 1.0,
  hide_prices_on_driver_slip: true,
  show_cod_on_driver_slip: true,
  khqr: {
    ...DEFAULT_REAL_ABA_KHQR,
    store_label: "Sokleang Depot",
    static_qr_image: "",
  },
  drivers: [],
  debt_agreement_rules: [],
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

  const cleanAgreementRules = (Array.isArray(src.debt_agreement_rules) ? src.debt_agreement_rules : [])
    .filter((r) => r && (String(r.title || "").trim() || String(r.body || "").trim()))
    .slice(0, 12)
    .map((r, idx) => ({
      id: String(r.id || `rule-${idx + 1}`),
      title: String(r.title || "").trim().slice(0, 140),
      body: String(r.body || "").trim().slice(0, 1000),
    }));

  const healedKhqr = healKhqrConfigWithDefault(rawKhqr, "Sokleang Depot");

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
    bank_account_text:
      String(src.bank_account_text ?? DEFAULT_DEPOT_SETTINGS.bank_account_text)
        .trim()
        .slice(0, 120) || DEFAULT_DEPOT_SETTINGS.bank_account_text,
    print_font_scale: clampPrintFontScale(
      src.print_font_scale,
      DEFAULT_DEPOT_SETTINGS.print_font_scale,
    ),
    hide_prices_on_driver_slip:
      src.hide_prices_on_driver_slip !== undefined
        ? Boolean(src.hide_prices_on_driver_slip)
        : true,
    show_cod_on_driver_slip:
      src.show_cod_on_driver_slip !== undefined
        ? Boolean(src.show_cod_on_driver_slip)
        : true,
    khqr: {
      ...healedKhqr,
      static_qr_image: String(rawKhqr.static_qr_image || "").trim(),
      auto_verify_payment: Boolean(rawKhqr.auto_verify_payment),
    },
    drivers: cleanDrivers,
    debt_agreement_rules: cleanAgreementRules,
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
 * to the main store's KHQR config (or verified real ABA default) so payments always work out of the box.
 */
export function getEffectiveDepotKhqrConfig(depotSettings = null) {
  const settings = depotSettings
    ? normalizeDepotSettings(depotSettings)
    : loadLocalDepotSettings();
  if (settings.khqr?.static_qr_image) {
    return { ...settings.khqr, source: "depot" };
  }
  if (settings.khqr?.bakong_account_id) {
    return { ...healKhqrConfigWithDefault(settings.khqr, "Sokleang Depot"), source: "depot" };
  }
  const fallback = loadLocalKhqrConfig();
  return {
    ...settings.khqr,
    ...healKhqrConfigWithDefault(fallback, "Sokleang Depot"),
    static_qr_image: "",
    source: fallback?.bakong_account_id ? "mart_fallback" : "default",
  };
}
