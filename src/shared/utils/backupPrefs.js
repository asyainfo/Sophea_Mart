import { downloadBlobFile } from "./security.js";

export const LAST_BACKUP_STORAGE_KEY = "sophea_last_full_backup_v1";
export const BACKUP_INTERVAL_DAYS = 30;

export function getBackupReminderStatus(
  nowMs = Date.now(),
  intervalDays = BACKUP_INTERVAL_DAYS,
) {
  let raw = "";
  try {
    raw = localStorage.getItem(LAST_BACKUP_STORAGE_KEY) || "";
  } catch {
    raw = "";
  }
  if (!raw) {
    return {
      lastBackupAt: "",
      daysSinceBackup: null,
      isDue: true,
      neverBackedUp: true,
    };
  }
  const parsedMs = Date.parse(raw);
  if (!Number.isFinite(parsedMs)) {
    return {
      lastBackupAt: "",
      daysSinceBackup: null,
      isDue: true,
      neverBackedUp: true,
    };
  }
  const daysSince = Math.max(0, Math.floor((nowMs - parsedMs) / 86400000));
  return {
    lastBackupAt: raw,
    daysSinceBackup: daysSince,
    isDue: daysSince >= Math.max(1, Number(intervalDays || BACKUP_INTERVAL_DAYS)),
    neverBackedUp: false,
  };
}

export function markBackupCompleted(isoDate = new Date().toISOString()) {
  try {
    localStorage.setItem(LAST_BACKUP_STORAGE_KEY, isoDate);
    window.dispatchEvent(new Event("sophea-backup-updated"));
  } catch {
    // Ignore storage errors
  }
  return isoDate;
}

export function buildCombinedBackupPayload({
  martProducts = [],
  martOrders = [],
  martCredits = [],
  depotData = {},
  exchangeRate = 4000,
} = {}) {
  const exportedAt = new Date().toISOString();
  return {
    schema_version: "V1.0.0-combined",
    exported_at: exportedAt,
    exchange_rate_khr: exchangeRate,
    counts: {
      mart_products: martProducts.length,
      mart_orders: martOrders.length,
      mart_credits: martCredits.length,
      depot_materials: (depotData.materials || []).length,
      depot_customers: (depotData.customers || []).length,
      depot_orders: (depotData.orders || []).length,
      depot_payments: (depotData.payments || []).length,
      depot_stock_receipts: (depotData.stockReceipts || []).length,
      depot_expenses: (depotData.expenses || []).length,
    },
    sophea_mart: {
      products: martProducts,
      orders: martOrders,
      customer_credits: martCredits,
    },
    sokleang_depot: {
      settings: depotData.depotSettings || null,
      delivery_zones: depotData.deliveryZones || null,
      materials: depotData.materials || [],
      customers: depotData.customers || [],
      orders: depotData.orders || [],
      deliveries: depotData.deliveries || [],
      payments: depotData.payments || [],
      stock_receipts: depotData.stockReceipts || [],
      expenses: depotData.expenses || [],
    },
  };
}

export function exportCombinedSystemBackup(params = {}) {
  const payload = buildCombinedBackupPayload(params);
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8;",
  });
  const dateKey = payload.exported_at.slice(0, 10);
  downloadBlobFile(blob, `sophea-mart-sokleang-depot-backup-${dateKey}.json`);
  markBackupCompleted(payload.exported_at);
  return payload;
}

/**
 * Safely parses and validates any exported JSON backup (Combined Mart+Depot OR Depot-only).
 * Returns integrity summary, detected schema type, record counts, and any warnings.
 */
export function inspectBackupJsonText(rawText) {
  if (!rawText || typeof rawText !== "string") {
    return { valid: false, error: "Empty backup file." };
  }
  let parsed = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { valid: false, error: "Invalid JSON format — file may be corrupted or truncated." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { valid: false, error: "Backup root must be a JSON object." };
  }

  const isCombined = Boolean(parsed.sophea_mart || parsed.sokleang_depot);
  const isDepotOnly = !isCombined && (Array.isArray(parsed.materials) || Array.isArray(parsed.orders));

  if (!isCombined && !isDepotOnly) {
    return {
      valid: false,
      error: "Unrecognized backup format (expected Sophea Mart + Sokleang Depot JSON).",
    };
  }

  const warnings = [];
  const mart = isCombined ? parsed.sophea_mart || {} : {};
  const depot = isCombined ? parsed.sokleang_depot || {} : parsed;

  const martProducts = Array.isArray(mart.products) ? mart.products : [];
  const martOrders = Array.isArray(mart.orders) ? mart.orders : [];
  const martCredits = Array.isArray(mart.customer_credits) ? mart.customer_credits : [];

  const depotMaterials = Array.isArray(depot.materials) ? depot.materials : [];
  const depotCustomers = Array.isArray(depot.customers) ? depot.customers : [];
  const depotOrders = Array.isArray(depot.orders) ? depot.orders : [];
  const depotPayments = Array.isArray(depot.payments) ? depot.payments : [];
  const depotStockReceipts = Array.isArray(depot.stock_receipts) ? depot.stock_receipts : [];
  const depotExpenses = Array.isArray(depot.expenses) ? depot.expenses : [];
  const depotSettings = depot.settings || depot.depot_settings || null;
  const deliveryZones = depot.delivery_zones || null;

  if (parsed.counts && typeof parsed.counts === "object") {
    if (
      isCombined &&
      parsed.counts.mart_products !== undefined &&
      parsed.counts.mart_products !== martProducts.length
    ) {
      warnings.push("Mart product count differs from metadata header.");
    }
    if (
      parsed.counts.depot_materials !== undefined &&
      parsed.counts.depot_materials !== depotMaterials.length
    ) {
      warnings.push("Depot material count differs from metadata header.");
    }
  }

  return {
    valid: true,
    format: isCombined ? "combined" : "depot_only",
    schemaVersion: String(parsed.schema_version || (isDepotOnly ? "depot-v1" : "unknown")),
    exportedAt: String(parsed.exported_at || ""),
    exchangeRateKhr: Number(parsed.exchange_rate_khr || 4000),
    warnings,
    counts: {
      martProducts: martProducts.length,
      martOrders: martOrders.length,
      martCredits: martCredits.length,
      depotMaterials: depotMaterials.length,
      depotCustomers: depotCustomers.length,
      depotOrders: depotOrders.length,
      depotPayments: depotPayments.length,
      depotStockReceipts: depotStockReceipts.length,
      depotExpenses: depotExpenses.length,
    },
    restorable: {
      depotSettings,
      deliveryZones,
    },
    raw: parsed,
  };
}

/**
 * Finds fully settled Depot invoices & completed Mart orders older than `olderThanDays` (default 365d).
 * Strictly PROTECTS:
 *  - Any unpaid / partially paid Depot invoice
 *  - Any Legacy Credit Book record (CR-*)
 *  - Any pending or partial delivery
 *  - Any pending/unpaid Mart order
 */
export function findArchivableOldRecords({
  depotOrders = [],
  martOrders = [],
  olderThanDays = 365,
  nowMs = Date.now(),
} = {}) {
  const safeDays = Math.max(30, Number(olderThanDays || 365));
  const cutoffMs = nowMs - safeDays * 86400000;

  const depotArchiveOrders = [];
  let skippedUnpaidCount = 0;

  for (const o of depotOrders || []) {
    if (!o) continue;
    const ms = Date.parse(o.created_at || "");
    if (!Number.isFinite(ms) || ms > cutoffMs) continue;

    const firstItem = Array.isArray(o.items) ? o.items[0] : null;
    const isLegacy = Boolean(firstItem?.is_legacy_credit) || String(o.id || "").startsWith("CR-");
    if (isLegacy) {
      skippedUnpaidCount += 1;
      continue;
    }

    // Protect active unconverted Phone Bookings (BK-*) from ever being archived
    const isActiveBooking =
      String(o.id || "").startsWith("BK-") &&
      o.doc_type === "quotation" &&
      o.status !== "voided";
    if (isActiveBooking) {
      skippedUnpaidCount += 1;
      continue;
    }

    const total = Number(o.total_usd || 0);
    const paid = Number(o.paid_usd || 0);
    const balance = Math.round(Math.max(0, total - paid) * 100) / 100;
    const carriedInterest = Number(firstItem?.credit_meta?.carriedInterestUsd || 0);
    const isSettled =
      o.status === "voided" ||
      o.doc_type === "quotation" ||
      (balance <= 0.009 && carriedInterest <= 0.009);
    const isDeliveredOrDone =
      o.status === "voided" ||
      o.doc_type === "quotation" ||
      o.delivery_status === "delivered" ||
      o.delivery_status === "pickup";

    if (!isSettled || !isDeliveredOrDone) {
      skippedUnpaidCount += 1;
      continue;
    }

    depotArchiveOrders.push(o);
  }

  const martArchiveOrders = [];
  for (const mo of martOrders || []) {
    if (!mo) continue;
    const ms = Date.parse(mo.created_at || "");
    if (!Number.isFinite(ms) || ms > cutoffMs) continue;
    const status = String(mo.status || "").toLowerCase();
    if (status === "completed" || status === "voided") {
      martArchiveOrders.push(mo);
    } else {
      skippedUnpaidCount += 1;
    }
  }

  return {
    cutoffIso: new Date(cutoffMs).toISOString().slice(0, 10),
    depotArchiveOrders,
    martArchiveOrders,
    totalArchivableCount: depotArchiveOrders.length + martArchiveOrders.length,
    skippedUnpaidCount,
  };
}

/**
 * Identifies strictly safe-to-delete trash records across Depot & Mart:
 *  - Voided Depot orders & cancelled Phone Bookings (status === "voided")
 *  - Voided / cancelled Mart orders (status === "voided" | "cancelled")
 * NEVER touches active sales, unconverted bookings, or unpaid 1–5yr Credit Book accounts!
 */
export function findTrashRecords({ depotOrders = [], martOrders = [] } = {}) {
  const voidedDepotOrders = [];
  const cancelledBookings = [];
  const voidedDepotInvoices = [];

  for (const o of depotOrders || []) {
    if (!o?.id) continue;
    if (String(o.status || "").toLowerCase() !== "voided") continue;
    voidedDepotOrders.push(o);
    if (String(o.id).startsWith("BK-")) cancelledBookings.push(o);
    else voidedDepotInvoices.push(o);
  }

  const voidedMartOrders = [];
  for (const mo of martOrders || []) {
    if (!mo?.id) continue;
    const st = String(mo.status || "").toLowerCase();
    if (st === "voided" || st === "cancelled" || st === "canceled") {
      voidedMartOrders.push(mo);
    }
  }

  return {
    voidedDepotOrders,
    cancelledBookings,
    voidedDepotInvoices,
    voidedMartOrders,
    totalTrashCount: voidedDepotOrders.length + voidedMartOrders.length,
  };
}

const SAFE_CLEARABLE_CACHE_KEYS = [
  "sophea_depot_snapshot_v1",
  "sophea_admin_audit_v2",
  "sophea_rpc_daily_missing",
  "sophea_rpc_dash_missing",
  "sophea_rpc_fin_missing",
];

/**
 * Clears ONLY disposable local browser cache & stale snapshots while 100% preserving
 * Supabase auth sessions, KHQR/Depot settings, exchange rate, shifts & offline POS queues.
 */
export function clearSafeLocalBrowserCache() {
  let clearedKeys = 0;
  let freedBytes = 0;
  try {
    if (typeof localStorage !== "undefined") {
      for (const k of SAFE_CLEARABLE_CACHE_KEYS) {
        const val = localStorage.getItem(k);
        if (val !== null) {
          freedBytes += val.length * 2;
          localStorage.removeItem(k);
          clearedKeys += 1;
        }
      }
    }
    if (typeof sessionStorage !== "undefined") {
      for (const k of SAFE_CLEARABLE_CACHE_KEYS) {
        const val = sessionStorage.getItem(k);
        if (val !== null) {
          freedBytes += val.length * 2;
          sessionStorage.removeItem(k);
          clearedKeys += 1;
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
  return { clearedKeys, freedKb: Math.round((freedBytes / 1024) * 10) / 10 };
}
