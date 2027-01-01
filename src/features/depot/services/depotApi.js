// src/services/depotApi.js
// Free-Tier friendly API service for Sophea Construction Materials Depot (ដេប៉ូលក់គ្រឿងសំណង់)
import { supabase } from "../../../shared/services/supabase";
import { adminApi } from "../../mart/services/adminApi";
import { recordAdminActivity } from "../../../shared/utils/security";
import { extractStorageObjectPath } from "../../../shared/utils/storageAudit";
import {
  allocateFifoPayment,
  allocateSupplierFifoPayment,
  appendDepotOrderNote,
  applyDeliveryTripToOrderItems,
  composeDepotBookingNotes,
  computeCreditRepaymentPlan,
  computeDepotReturnPlan,
  computeDepotWriteOffPlan,
  computeWeightedAverageCost,
  DEFAULT_DEPOT_BUNDLES,
  DEFAULT_PREY_VENG_ZONE_FEES,
  extractDepotBookingMeta,
  findMatchingDepotCustomer,
  generateDepotDocId,
  getSignedDepotPaymentAmount,
  isDepotInterestPaymentNote,
  isGenericWalkInCustomerName,
  isLegacyCreditOrder,
  reconcileBookingPackingState,
  round2,
  stripDepotBookingMeta,
} from "../utils/depot";
import {
  loadLocalDepotSettings,
  normalizeDepotSettings,
  saveLocalDepotSettings,
} from "../utils/depotSettings";

const LOCAL_CACHE_KEY = "sophea_depot_snapshot_v1";
const LOCAL_SECTIONS_KEY = "sokleang_depot_price_sections_v1";
const LOCAL_ZONES_KEY = "sokleang_depot_delivery_zones_v1";
const LOCAL_STOCK_RECEIPTS_KEY = "sokleang_depot_stock_receipts_v1";
const LOCAL_EXPENSES_KEY = "sokleang_depot_expenses_v1";
const LOCAL_POS_OFFLINE_QUEUE_KEY = "sokleang_depot_pos_offline_queue_v1";
const LOCAL_DEPOT_SHIFT_KEY = "sokleang_depot_active_shift_v1";
const LOCAL_DEPOT_SHIFT_HISTORY_KEY = "sokleang_depot_shift_history_v1";
const LOCAL_DEPOT_BUNDLES_KEY = "sokleang_depot_bundles_v1";

export function loadLocalDepotBundles() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_DEPOT_BUNDLES_KEY) || "null");
    if (Array.isArray(raw) && raw.length > 0) return raw;
  } catch {
    // Ignore storage error
  }
  return DEFAULT_DEPOT_BUNDLES;
}

export function loadLocalDepotShift() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_DEPOT_SHIFT_KEY) || "null");
    return raw && raw.opened_at ? raw : null;
  } catch {
    return null;
  }
}

export function loadLocalDepotShiftHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_DEPOT_SHIFT_HISTORY_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function loadDepotOfflinePosQueue() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_POS_OFFLINE_QUEUE_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveDepotOfflinePosQueue(list) {
  try {
    localStorage.setItem(LOCAL_POS_OFFLINE_QUEUE_KEY, JSON.stringify((list || []).slice(0, 50)));
    window.dispatchEvent(new Event("depot-offline-queue-changed"));
  } catch {
    // Ignore storage quota error
  }
}

function loadLocalExpenses() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_EXPENSES_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveLocalExpenses(list) {
  try {
    localStorage.setItem(LOCAL_EXPENSES_KEY, JSON.stringify((list || []).slice(0, 300)));
  } catch {
    // Ignore storage error
  }
}

export function loadLocalDeliveryZones() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_ZONES_KEY) || "null");
    if (raw && typeof raw === "object" && Object.keys(raw).length > 0) {
      return raw;
    }
  } catch {
    // Ignore storage error
  }
  return { ...DEFAULT_PREY_VENG_ZONE_FEES };
}

function saveLocalDeliveryZones(zones) {
  try {
    localStorage.setItem(LOCAL_ZONES_KEY, JSON.stringify(zones));
  } catch {
    // Ignore storage error
  }
}

function loadLocalStockReceipts() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_STOCK_RECEIPTS_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveLocalStockReceipts(list) {
  try {
    localStorage.setItem(LOCAL_STOCK_RECEIPTS_KEY, JSON.stringify((list || []).slice(0, 200)));
  } catch {
    // Ignore storage error
  }
}

function loadLocalSectionsMap() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_SECTIONS_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function saveLocalMaterialSections(materialId, sections) {
  if (!materialId) return;
  try {
    const map = loadLocalSectionsMap();
    if (Array.isArray(sections) && sections.length > 0) {
      map[String(materialId)] = sections;
    } else {
      delete map[String(materialId)];
    }
    localStorage.setItem(LOCAL_SECTIONS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage error
  }
}

function mergeLocalSections(materials = []) {
  const map = loadLocalSectionsMap();
  return (materials || []).map((m) => {
    const hasDbSections = Array.isArray(m.price_sections) && m.price_sections.length > 0;
    if (hasDbSections) return m;
    const localSec = map[String(m.id)];
    return Array.isArray(localSec) && localSec.length > 0
      ? { ...m, price_sections: localSec }
      : m;
  });
}

function isMissingPriceSectionsColumnError(error) {
  const msg = String(error?.message || "").toLowerCase();
  return msg.includes("price_sections") && (msg.includes("column") || msg.includes("schema cache"));
}

let memCache = {
  materials: null,
  customers: null,
  orders: null,
  deliveries: null,
  payments: null,
  stockReceipts: null,
  expenses: null,
  deliveryZones: null,
  depotSettings: null,
  timestamp: 0,
};

const CACHE_TTL_MS = 3 * 60 * 1000;

function isMissingDepotTableError(error) {
  if (!error) return false;
  const code = String(error.code || "");
  const msg = String(error.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("depot_materials") ||
    msg.includes("schema cache") ||
    msg.includes("does not exist")
  );
}

function saveLocalSnapshot(data) {
  try {
    localStorage.setItem(
      LOCAL_CACHE_KEY,
      JSON.stringify({ ...data, savedAt: Date.now() }),
    );
  } catch {
    // Ignore storage quota
  }
}

export function loadLocalDepotSnapshot() {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function adjustMaterialStock(materialId, deltaBaseQty) {
  if (!materialId || !deltaBaseQty) return;
  const { error: rpcErr } = await supabase.rpc("depot_adjust_material_stock", {
    p_material_id: materialId,
    p_delta: round2(deltaBaseQty),
  });
  if (!rpcErr) return;

  // Fallback if RPC not yet deployed
  const { data: row } = await supabase
    .from("depot_materials")
    .select("stock_qty")
    .eq("id", materialId)
    .maybeSingle();
  if (row) {
    const next = Math.max(0, round2(Number(row.stock_qty || 0) + Number(deltaBaseQty)));
    await supabase
      .from("depot_materials")
      .update({ stock_qty: next })
      .eq("id", materialId);
  }
}

export function getDepotMemCache() {
  if (!memCache.materials) return null;
  return { ...memCache };
}

export const depotApi = {
  clearCache() {
    memCache = {
      materials: null,
      customers: null,
      orders: null,
      deliveries: null,
      payments: null,
      stockReceipts: null,
      expenses: null,
      deliveryZones: null,
      depotSettings: null,
      timestamp: 0,
    };
  },

  /**
   * Fetches all active Depot workspace data in 1 parallel batch (minimizes Free-Tier roundtrips).
   */
  async fetchAll(forceRefresh = false) {
    if (
      !forceRefresh &&
      memCache.materials &&
      Date.now() - memCache.timestamp < CACHE_TTL_MS
    ) {
      return {
        ...memCache,
        missingSchema: false,
        error: null,
      };
    }

    try {
      const [
        matRes,
        custRes,
        ordRes,
        openOrdRes,
        delRes,
        payRes,
        recRes,
        expRes,
        zonesRes,
        settingsRes,
      ] = await Promise.all([
        supabase
          .from("depot_materials")
          .select("*")
          .order("id", { ascending: false })
          .limit(1000),
        supabase
          .from("depot_customers")
          .select("*")
          .order("name", { ascending: true })
          .limit(1000),
        supabase
          .from("depot_orders")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(1000),
        // Guarantee ALL open 1–5yr unpaid debts, pending deliveries & active bookings are ALWAYS loaded
        // even after thousands of historical invoices!
        supabase
          .from("depot_orders")
          .select("*")
          .in("status", ["confirmed", "quoted"])
          .order("created_at", { ascending: false })
          .limit(1000)
          .then((r) => r)
          .catch(() => ({ data: [], error: null })),
        supabase
          .from("depot_deliveries")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(500),
        supabase
          .from("depot_payments")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(1000),
        supabase
          .from("depot_stock_receipts")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(400)
          .then((r) => r)
          .catch(() => ({ data: null, error: true })),
        supabase
          .from("depot_expenses")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(400)
          .then((r) => r)
          .catch(() => ({ data: null, error: true })),
        adminApi
          .getSetting("depot_delivery_zones")
          .catch(() => ({ value: null })),
        adminApi
          .getSetting("depot_settings")
          .catch(() => ({ value: null })),
      ]);

      const firstErr =
        matRes.error || custRes.error || ordRes.error || delRes.error || payRes.error;
      if (firstErr) {
        if (isMissingDepotTableError(firstErr)) {
          return {
            materials: [],
            customers: [],
            orders: [],
            deliveries: [],
            payments: [],
            stockReceipts: [],
            expenses: [],
            deliveryZones: loadLocalDeliveryZones(),
            depotSettings: loadLocalDepotSettings(),
            missingSchema: true,
            error: firstErr,
          };
        }
        throw firstErr;
      }

      const zonesMerged =
        zonesRes?.value &&
        typeof zonesRes.value === "object" &&
        Object.keys(zonesRes.value).length > 0
          ? zonesRes.value
          : loadLocalDeliveryZones();
      saveLocalDeliveryZones(zonesMerged);

      const mergedSettings =
        settingsRes?.value && typeof settingsRes.value === "object"
          ? normalizeDepotSettings(settingsRes.value)
          : loadLocalDepotSettings();
      saveLocalDepotSettings(mergedSettings);

      const stockReceiptsList =
        !recRes?.error && Array.isArray(recRes?.data)
          ? recRes.data
          : loadLocalStockReceipts();

      const expensesList =
        !expRes?.error && Array.isArray(expRes?.data)
          ? expRes.data
          : loadLocalExpenses();

      // Merge recent + all open unpaid/quoted orders without duplicates
      const mergedOrdersMap = new Map();
      for (const ord of [...(ordRes.data || []), ...(openOrdRes?.data || [])]) {
        if (ord?.id && !mergedOrdersMap.has(ord.id)) {
          mergedOrdersMap.set(ord.id, ord);
        }
      }
      const mergedOrders = [...mergedOrdersMap.values()].sort(
        (a, b) => (Date.parse(b.created_at || "") || 0) - (Date.parse(a.created_at || "") || 0),
      );

      const payload = {
        materials: mergeLocalSections(matRes.data || []),
        customers: custRes.data || [],
        orders: mergedOrders,
        deliveries: delRes.data || [],
        payments: payRes.data || [],
        stockReceipts: stockReceiptsList,
        expenses: expensesList,
        deliveryZones: zonesMerged,
        depotSettings: mergedSettings,
        timestamp: Date.now(),
      };
      memCache = payload;
      saveLocalSnapshot({
        materials: payload.materials,
        customers: payload.customers,
        orders: payload.orders.slice(0, 100),
      });

      return { ...payload, missingSchema: false, error: null };
    } catch (error) {
      console.error("depotApi.fetchAll error:", error?.message);
      return {
        materials: memCache.materials || [],
        customers: memCache.customers || [],
        orders: memCache.orders || [],
        deliveries: memCache.deliveries || [],
        payments: memCache.payments || [],
        missingSchema: false,
        error,
      };
    }
  },

  uploadMaterialImage(file, options = {}) {
    // Reuses product-images bucket with adaptive WebP/JPEG compression (~20-55 KB catalog / ~95 KB QR)
    return adminApi.uploadImage(file, "product-images", {
      preset: options?.preset || "catalog",
    });
  },

  // ==========================================================================
  // MATERIALS CRUD & QUICK INLINE EDITS
  // ==========================================================================
  async addMaterial(payload, actorEmail = "") {
    try {
      const { image_url: legacyImgUrl, ...restPayload } = payload || {};
      const cleanPayload = {
        ...restPayload,
        ...(restPayload.image === undefined && legacyImgUrl !== undefined
          ? { image: legacyImgUrl }
          : {}),
      };
      const sectionsCopy = Array.isArray(cleanPayload.price_sections)
        ? cleanPayload.price_sections
        : [];
      let { data, error } = await supabase
        .from("depot_materials")
        .insert([cleanPayload])
        .select()
        .single();

      // Graceful fallback if DB hasn't added price_sections column yet
      if (error && isMissingPriceSectionsColumnError(error)) {
        const { price_sections: _ps, ...corePayload } = cleanPayload;
        const retry = await supabase
          .from("depot_materials")
          .insert([corePayload])
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error) throw error;
      if (sectionsCopy.length > 0 && data?.id) {
        saveLocalMaterialSections(data.id, sectionsCopy);
        data = { ...data, price_sections: sectionsCopy };
      }
      if (memCache.materials) {
        memCache.materials = [data, ...memCache.materials];
      }
      recordAdminActivity(
        "product.create",
        `[Sokleang Depot] Added material "${data.name}" (${data.retail_price_usd}/${data.base_unit})`,
        actorEmail,
      );
      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  async updateMaterial(id, updates, actorEmail = "") {
    try {
      const prevCached = (memCache.materials || []).find((m) => m.id === id);
      const previousImageUrl = prevCached?.image || prevCached?.image_url || "";
      const { image_url: legacyImgUrl, ...restUpdates } = updates || {};
      const cleanUpdates = {
        ...restUpdates,
        ...(restUpdates.image === undefined && legacyImgUrl !== undefined
          ? { image: legacyImgUrl }
          : {}),
      };
      const hasSectionsPatch = Object.prototype.hasOwnProperty.call(cleanUpdates, "price_sections");
      const sectionsCopy = hasSectionsPatch ? cleanUpdates.price_sections : null;

      let { data, error } = await supabase
        .from("depot_materials")
        .update(cleanUpdates)
        .eq("id", id)
        .select()
        .single();

      if (error && isMissingPriceSectionsColumnError(error)) {
        const { price_sections: _ps, ...coreUpdates } = cleanUpdates;
        const retry = await supabase
          .from("depot_materials")
          .update(coreUpdates)
          .eq("id", id)
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error) throw error;
      if (hasSectionsPatch) {
        saveLocalMaterialSections(id, sectionsCopy || []);
        data = { ...data, price_sections: sectionsCopy || [] };
      } else {
        data = mergeLocalSections([data])[0];
      }
      if (memCache.materials) {
        memCache.materials = memCache.materials.map((m) => (m.id === id ? data : m));
      }
      // Auto-reclaim old replaced Depot material image from Supabase Storage
      const nextImageUrl = data?.image || data?.image_url || "";
      if (previousImageUrl && previousImageUrl !== nextImageUrl) {
        const oldPath = extractStorageObjectPath(previousImageUrl, "product-images");
        const isShared =
          Boolean(oldPath) &&
          Array.isArray(memCache.materials) &&
          memCache.materials.some(
            (m) => m.id !== id && (m.image || m.image_url) === previousImageUrl,
          );
        if (oldPath && !isShared) {
          supabase.storage.from("product-images").remove([oldPath]).catch(() => {});
        }
      }
      recordAdminActivity(
        "product.update",
        `[Sokleang Depot] Updated material "${data.name}"`,
        actorEmail,
      );
      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  async deleteMaterial(id, name = "", actorEmail = "", imageUrl = "") {
    try {
      const cachedMat = (memCache.materials || []).find((m) => m.id === id);
      const targetImageUrl = imageUrl || cachedMat?.image || cachedMat?.image_url || "";
      const { error } = await supabase.from("depot_materials").delete().eq("id", id);
      if (error) throw error;
      if (memCache.materials) {
        memCache.materials = memCache.materials.filter((m) => m.id !== id);
      }
      const objPath = extractStorageObjectPath(targetImageUrl, "product-images");
      const isShared =
        Boolean(objPath) &&
        Array.isArray(memCache.materials) &&
        memCache.materials.some((m) => (m.image || m.image_url) === targetImageUrl);
      if (objPath && !isShared) {
        supabase.storage.from("product-images").remove([objPath]).catch(() => {});
      }
      recordAdminActivity("product.delete", `[Depot] Deleted material "${name || id}"`, actorEmail);
      return { error: null };
    } catch (error) {
      return { error };
    }
  },

  // ==========================================================================
  // CONTRACTORS / CUSTOMERS CRUD
  // ==========================================================================
  async saveCustomer(payload, editingId = null) {
    try {
      const query = editingId
        ? supabase
            .from("depot_customers")
            .update(payload)
            .eq("id", editingId)
            .select()
            .single()
        : supabase.from("depot_customers").insert([payload]).select().single();
      const { data, error } = await query;
      if (error) throw error;
      if (memCache.customers) {
        memCache.customers = editingId
          ? memCache.customers.map((c) => (c.id === editingId ? data : c))
          : [...memCache.customers, data].sort((a, b) =>
              String(a.name || "").localeCompare(String(b.name || "")),
            );
      }
      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  async deleteCustomer(id) {
    try {
      const { error } = await supabase.from("depot_customers").delete().eq("id", id);
      if (error) throw error;
      if (memCache.customers) {
        memCache.customers = memCache.customers.filter((c) => c.id !== id);
      }
      return { error: null };
    } catch (error) {
      return { error };
    }
  },

  /**
   * Auto-saves or enriches a Depot customer profile from Bookings, POS, Invoices, or Credit Book
   * so admins NEVER have to manually re-create repeat customers or re-enter their phone/village!
   */
  async ensureDepotCustomer({
    customerId = null,
    name = "",
    phone = "",
    siteLocation = "",
    customerType = "retail",
  } = {}) {
    const cleanName = String(name || "").trim();
    const cleanPhone = String(phone || "").trim();
    const rawLoc = String(siteLocation || "").trim();
    const cleanLoc =
      rawLoc && rawLoc !== "មកយកនៅដេប៉ូផ្ទាល់" && !/^self.?pick/i.test(rawLoc) ? rawLoc : "";

    // Never auto-create generic walk-in placeholder rows
    if (!customerId && isGenericWalkInCustomerName(cleanName)) {
      return { customer: null, customerId: null, created: false, updated: false };
    }

    try {
      let existingList = Array.isArray(memCache.customers) ? memCache.customers : null;
      if (!existingList) {
        const { data: fetched } = await supabase
          .from("depot_customers")
          .select("*")
          .limit(1000);
        existingList = Array.isArray(fetched) ? fetched : [];
        memCache.customers = existingList;
      }

      const matched = findMatchingDepotCustomer(existingList, {
        customerId,
        name: cleanName,
        phone: cleanPhone,
      });

      if (matched) {
        // Silently enrich missing phone or site_location on the matched customer record
        const patch = {};
        if (!String(matched.phone || "").trim() && cleanPhone) patch.phone = cleanPhone;
        if (!String(matched.site_location || "").trim() && cleanLoc) {
          patch.site_location = cleanLoc;
        }
        if (Object.keys(patch).length > 0) {
          const { data: updatedRow } = await supabase
            .from("depot_customers")
            .update(patch)
            .eq("id", matched.id)
            .select()
            .single();
          if (updatedRow) {
            if (memCache.customers) {
              memCache.customers = memCache.customers.map((c) =>
                c.id === updatedRow.id ? updatedRow : c,
              );
            }
            return { customer: updatedRow, customerId: updatedRow.id, created: false, updated: true };
          }
        }
        return { customer: matched, customerId: matched.id, created: false, updated: false };
      }

      const safeType =
        customerType === "contractor" || customerType === "wholesale"
          ? customerType
          : "retail";
      const { data: createdRow, error } = await supabase
        .from("depot_customers")
        .insert([
          {
            name: cleanName.slice(0, 80),
            phone: cleanPhone.slice(0, 30),
            customer_type: safeType,
            site_location: cleanLoc.slice(0, 200),
            credit_limit_usd: 0,
            notes: "",
          },
        ])
        .select()
        .single();

      if (error || !createdRow) {
        return { customer: null, customerId: customerId || null, created: false, updated: false };
      }

      if (memCache.customers) {
        memCache.customers = [...memCache.customers, createdRow].sort((a, b) =>
          String(a.name || "").localeCompare(String(b.name || "")),
        );
      }
      return { customer: createdRow, customerId: createdRow.id, created: true, updated: false };
    } catch {
      return { customer: null, customerId: customerId || null, created: false, updated: false };
    }
  },

  /**
   * Bulk-imports unsaved historical customers from past Depot invoices, phone bookings & credit entries
   * into `depot_customers` so every repeat buyer is permanently saved in the directory.
   */
  async syncHistoryCustomersToDirectory(historyCandidates = []) {
    const list = (Array.isArray(historyCandidates) ? historyCandidates : []).filter(
      (c) => c && !c.isSaved && String(c.name || "").trim(),
    );
    if (!list.length) return { savedCount: 0, createdCount: 0, error: null };
    const batch = list.slice(0, 150);
    let createdCount = 0;
    let failedCount = 0;
    for (const entry of batch) {
      const res = await depotApi.ensureDepotCustomer({
        name: entry.name,
        phone: entry.phone || "",
        siteLocation: entry.site_location || "",
        customerType: entry.customer_type || "retail",
      });
      if (res.created) createdCount += 1;
      else if (!res.customerId && !res.updated) failedCount += 1;
    }
    if (createdCount === 0 && failedCount === batch.length) {
      return {
        savedCount: 0,
        createdCount: 0,
        error: new Error("Could not sync history customers to directory"),
      };
    }
    return { savedCount: createdCount, createdCount, error: null };
  },

  // ==========================================================================
  // QUOTATIONS & SALES ORDERS
  // ==========================================================================
  async createOrder(orderPayload, { deliverImmediately = false, actorEmail = "" } = {}) {
    try {
      const isQuote = orderPayload.doc_type === "quotation";
      const customPrefix =
        memCache.depotSettings?.invoice_prefix ||
        loadLocalDepotSettings().invoice_prefix ||
        "DP";
      const id =
        orderPayload.id ||
        generateDepotDocId(isQuote ? "quotation" : "invoice", customPrefix);

      const preparedItems = (orderPayload.items || []).map((it) => ({
        ...it,
        qty_delivered: !isQuote && deliverImmediately ? round2(it.qty_ordered) : 0,
        base_qty_delivered: !isQuote && deliverImmediately ? round2(it.base_qty_ordered) : 0,
      }));

      const totalUsd = round2(orderPayload.total_usd || 0);
      const paidUsd = isQuote ? 0 : Math.min(totalUsd, Math.max(0, round2(orderPayload.paid_usd || 0)));
      const deliveryStatus = isQuote
        ? "pending"
        : deliverImmediately
          ? "pickup"
          : "pending";
      const status = isQuote
        ? "quoted"
        : paidUsd >= totalUsd - 0.009 && deliverImmediately
          ? "completed"
          : "confirmed";

      // Auto-save or enrich named customers into depot_customers so admin never retypes info
      const ensured = await depotApi.ensureDepotCustomer({
        customerId: orderPayload.customer_id || null,
        name: orderPayload.customer_name || "",
        phone: orderPayload.customer_phone || "",
        siteLocation: orderPayload.site_location || "",
        customerType: orderPayload.price_tier === "contractor" ? "contractor" : "retail",
      });

      const row = {
        id,
        doc_type: isQuote ? "quotation" : "invoice",
        status,
        customer_id: ensured.customerId || orderPayload.customer_id || null,
        customer_name: orderPayload.customer_name || "អតិថិជនទូទៅ",
        customer_phone: orderPayload.customer_phone || "",
        site_location: orderPayload.site_location || "",
        price_tier: orderPayload.price_tier || "retail",
        items: preparedItems,
        subtotal_usd: round2(orderPayload.subtotal_usd || 0),
        discount_usd: round2(orderPayload.discount_usd || 0),
        delivery_fee_usd: round2(orderPayload.delivery_fee_usd || 0),
        total_usd: totalUsd,
        paid_usd: paidUsd,
        payment_method: orderPayload.payment_method || "cash",
        delivery_status: deliveryStatus,
        notes: orderPayload.notes || "",
        created_by: actorEmail || "",
      };

      const { data, error } = await supabase
        .from("depot_orders")
        .insert([row])
        .select()
        .single();
      if (error) throw error;

      // Record initial payment / deposit in depot_payments ledger
      if (!isQuote && paidUsd > 0) {
        const initialPayMethod =
          orderPayload.deposit_method === "bank" || data.payment_method === "bank"
            ? "bank"
            : "cash";
        const payRow = {
          order_id: data.id,
          customer_id: data.customer_id || null,
          customer_name: data.customer_name,
          amount_usd: paidUsd,
          payment_method: initialPayMethod,
          reference_note: paidUsd < totalUsd ? "ប្រាក់កក់ (Deposit)" : "ទូទាត់ពេញ (Full Payment)",
          recorded_by: actorEmail || "",
        };
        const { data: savedPay } = await supabase
          .from("depot_payments")
          .insert([payRow])
          .select()
          .single();
        if (savedPay && memCache.payments) {
          memCache.payments = [savedPay, ...memCache.payments];
        }
      }

      // Deduct stock immediately when a confirmed Sales Invoice is created
      // (both for self-pickup and driver delivery — driver prepares items from Pick-List right away!)
      if (!isQuote) {
        await Promise.all(
          preparedItems
            .filter((it) => it.material_id && Number(it.base_qty_ordered) > 0)
            .map((it) => adjustMaterialStock(it.material_id, -Number(it.base_qty_ordered))),
        );
      }

      if (memCache.orders) {
        memCache.orders = [data, ...memCache.orders];
      }
      recordAdminActivity(
        "pos.sale",
        `[Depot] ${isQuote ? "Quotation" : "Invoice"} ${data.id} ($${totalUsd.toFixed(2)})`,
        actorEmail,
      );

      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  async convertQuotationToInvoice(quote, { paidUsd = 0, paymentMethod = "cash", deliverImmediately = false, actorEmail = "" } = {}) {
    if (!quote) return { data: null, error: new Error("Missing quotation") };
    const totalUsd = round2(quote.total_usd || 0);
    const safePaid = Math.min(totalUsd, Math.max(0, round2(paidUsd)));
    const nextItems = (quote.items || []).map((it) => ({
      ...it,
      qty_delivered: deliverImmediately ? round2(it.qty_ordered) : 0,
      base_qty_delivered: deliverImmediately ? round2(it.base_qty_ordered) : 0,
    }));

    try {
      const { data, error } = await supabase
        .from("depot_orders")
        .update({
          doc_type: "invoice",
          status: safePaid >= totalUsd - 0.009 && deliverImmediately ? "completed" : "confirmed",
          items: nextItems,
          paid_usd: safePaid,
          payment_method: paymentMethod,
          delivery_status: deliverImmediately ? "pickup" : "pending",
          created_at: new Date().toISOString(),
        })
        .eq("id", quote.id)
        .select()
        .single();
      if (error) throw error;

      if (safePaid > 0) {
        await supabase.from("depot_payments").insert([
          {
            order_id: data.id,
            customer_id: data.customer_id || null,
            customer_name: data.customer_name,
            amount_usd: safePaid,
            payment_method: paymentMethod === "bank" ? "bank" : "cash",
            reference_note: "បម្លែងពីសម្រង់តម្លៃ (Converted from Quote)",
            recorded_by: actorEmail || "",
          },
        ]);
      }

      // Always deduct stock on quotation -> confirmed invoice conversion
      await Promise.all(
        nextItems
          .filter((it) => it.material_id && Number(it.base_qty_ordered) > 0)
          .map((it) => adjustMaterialStock(it.material_id, -Number(it.base_qty_ordered))),
      );

      depotApi.clearCache();
      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  async voidOrder(order, actorEmail = "") {
    if (!order || order.status === "voided") return { error: null };
    const wasInvoice = order.doc_type === "invoice";
    const isLegacy = isLegacyCreditOrder(order);
    try {
      const { error } = await supabase
        .from("depot_orders")
        .update({ status: "voided" })
        .eq("id", order.id);
      if (error) throw error;

      // Clean up linked cash/bank payments & active delivery dispatches on voided invoices
      // so Daily Cash Collected, Shift Drawer & Driver COD stay 100% accurate!
      if (wasInvoice) {
        await Promise.all([
          supabase.from("depot_payments").delete().eq("order_id", order.id),
          supabase
            .from("depot_deliveries")
            .update({ status: "cancelled" })
            .eq("order_id", order.id)
            .eq("status", "dispatched"),
        ]);
      }

      // ONLY return stock to yard if this was a real Sales Invoice (never restock Quotations/Bookings
      // or Legacy Paper Credits whose stock was never deducted!)
      if (wasInvoice && !isLegacy) {
        const restockItems = (order.items || []).filter(
          (it) =>
            it.material_id &&
            Math.max(Number(it.base_qty_delivered || 0), Number(it.base_qty_ordered || 0)) > 0,
        );
        await Promise.all(
          restockItems.map((it) =>
            adjustMaterialStock(
              it.material_id,
              Math.max(Number(it.base_qty_delivered || 0), Number(it.base_qty_ordered || 0)),
            ),
          ),
        );
      }

      depotApi.clearCache();
      recordAdminActivity(
        "product.stock",
        `[Depot] Voided ${order.id}${wasInvoice && !isLegacy ? " & restocked" : ""}`,
        actorEmail,
      );
      return { error: null };
    } catch (error) {
      return { error };
    }
  },

  async deleteOrder(id) {
    try {
      await Promise.all([
        supabase.from("depot_payments").delete().eq("order_id", id),
        supabase.from("depot_deliveries").delete().eq("order_id", id),
      ]);
      const { error } = await supabase.from("depot_orders").delete().eq("id", id);
      if (error) throw error;
      depotApi.clearCache();
      return { error: null };
    } catch (error) {
      return { error };
    }
  },

  // ==========================================================================
  // MULTI-TRIP DELIVERY DISPATCH (បញ្ចេញឡានដឹកជើងទី ១, ២, ៣)
  // ==========================================================================
  async dispatchDeliveryTrip({
    order,
    requestedQtys = {},
    driverName = "",
    vehicleInfo = "",
    siteLocation = "",
    deliveryFeeUsd = 0,
    codAmountUsd = 0,
    notes = "",
    existingTripsCount = 0,
    skipStockDeduction = true,
    actorEmail = "",
  }) {
    if (!order) return { data: null, error: new Error("Missing order") };
    const { updatedItems, tripItems, stockDeductions, deliveryStatus } =
      applyDeliveryTripToOrderItems(order.items || [], requestedQtys);

    if (!tripItems.length) {
      return { data: null, error: new Error("Please enter delivery quantity for at least 1 item.") };
    }

    try {
      const deliveryCode = generateDepotDocId("delivery");
      const tripNumber = existingTripsCount + 1;

      const { data: delivery, error: delErr } = await supabase
        .from("depot_deliveries")
        .insert([
          {
            delivery_code: deliveryCode,
            order_id: order.id,
            trip_number: tripNumber,
            driver_name: driverName.trim(),
            vehicle_info: vehicleInfo.trim(),
            site_location: (siteLocation || order.site_location || "").trim(),
            items: tripItems,
            delivery_fee_usd: round2(deliveryFeeUsd),
            cod_amount_usd: round2(codAmountUsd),
            status: "dispatched",
            notes: notes.trim(),
            created_by: actorEmail || "",
          },
        ])
        .select()
        .single();
      if (delErr) throw delErr;

      const isPaidFull =
        Number(order.paid_usd || 0) >= Number(order.total_usd || 0) - 0.009;
      const nextStatus =
        deliveryStatus === "delivered" && isPaidFull ? "completed" : order.status;

      const { data: updatedOrder, error: ordErr } = await supabase
        .from("depot_orders")
        .update({
          items: updatedItems,
          delivery_status: deliveryStatus,
          status: nextStatus,
        })
        .eq("id", order.id)
        .select()
        .single();
      if (ordErr) throw ordErr;

      // createOrder() & convertBookingToInvoice() already deduct inventory on invoice creation.
      // Only deduct here when a caller explicitly passes skipStockDeduction: false.
      if (!skipStockDeduction) {
        await Promise.all(
          stockDeductions.map((d) =>
            adjustMaterialStock(d.material_id, d.delta_base_qty),
          ),
        );
      }

      depotApi.clearCache();
      recordAdminActivity(
        "product.stock",
        `[Depot] Dispatched ${deliveryCode} (Trip #${tripNumber} for ${order.id})`,
        actorEmail,
      );

      return { data: { delivery, order: updatedOrder }, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  async markDeliveryCompleted(deliveryId) {
    try {
      const { data, error } = await supabase
        .from("depot_deliveries")
        .update({ status: "delivered" })
        .eq("id", deliveryId)
        .select()
        .single();
      if (error) throw error;
      if (memCache.deliveries) {
        memCache.deliveries = memCache.deliveries.map((d) =>
          d.id === deliveryId ? data : d,
        );
      }
      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  // ==========================================================================
  // INSTALLMENT PAYMENTS & CONTRACTOR CREDIT SETTLEMENT
  // ==========================================================================
  async recordPayment({
    order,
    amountUsd,
    paymentMethod = "cash",
    referenceNote = "",
    paymentDateKey = "",
    actorEmail = "",
  }) {
    if (!order) return { data: null, error: new Error("Missing order") };
    const remaining = round2(
      Math.max(0, Number(order.total_usd || 0) - Number(order.paid_usd || 0)),
    );
    const payAmt = round2(Math.min(remaining, Math.max(0, Number(amountUsd || 0))));
    if (payAmt <= 0) {
      return { data: null, error: new Error("Invalid payment amount") };
    }

    const todayIsoKh = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Phnom_Penh" });
    const cleanPayDate = /^\d{4}-\d{2}-\d{2}$/.test(String(paymentDateKey || "").slice(0, 10))
      ? String(paymentDateKey).slice(0, 10)
      : "";
    const backdatedCreatedAt =
      cleanPayDate && cleanPayDate !== todayIsoKh ? `${cleanPayDate}T05:00:00.000Z` : undefined;

    try {
      const { data: payment, error: payErr } = await supabase
        .from("depot_payments")
        .insert([
          {
            order_id: order.id,
            customer_id: order.customer_id || null,
            customer_name: order.customer_name || "",
            amount_usd: payAmt,
            payment_method: paymentMethod === "bank" ? "bank" : "cash",
            reference_note: referenceNote.trim() || "បង់បំណុល (Credit Payment)",
            recorded_by: actorEmail || "",
            ...(backdatedCreatedAt ? { created_at: backdatedCreatedAt } : {}),
          },
        ])
        .select()
        .single();
      if (payErr) throw payErr;

      const nextPaid = round2(Number(order.paid_usd || 0) + payAmt);
      const carriedInt = Number(order?.items?.[0]?.credit_meta?.carriedInterestUsd || 0);
      const isFullyPaid = nextPaid >= Number(order.total_usd || 0) - 0.009 && carriedInt <= 0.009;
      const isDelivered =
        order.delivery_status === "delivered" ||
        order.delivery_status === "pickup" ||
        isLegacyCreditOrder(order);

      const { data: updatedOrder, error: ordErr } = await supabase
        .from("depot_orders")
        .update({
          paid_usd: nextPaid,
          status: isFullyPaid && isDelivered ? "completed" : order.status,
        })
        .eq("id", order.id)
        .select()
        .single();
      if (ordErr) throw ordErr;

      depotApi.clearCache();
      return { data: { payment, order: updatedOrder }, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  // ==========================================================================
  // DEPOT SETTINGS (PROFILE, OWN KHQR, DRIVERS, DELIVERY PREFS)
  // ==========================================================================
  async saveDepotSettings(settings, actorEmail = "") {
    const clean = saveLocalDepotSettings(settings);
    memCache.depotSettings = clean;
    const res = await adminApi.updateSetting("depot_settings", clean, actorEmail);
    return { settings: clean, synced: Boolean(res?.success) };
  },

  async updateOrderDeliveryStatus(order, deliveryStatus = "delivered", driverNote = "") {
    if (!order?.id) return { data: null, error: new Error("Missing order") };
    const isPaidFull =
      Number(order.paid_usd || 0) >= Number(order.total_usd || 0) - 0.009;
    const nextStatus =
      (deliveryStatus === "delivered" || deliveryStatus === "pickup") && isPaidFull
        ? "completed"
        : order.status === "completed" && deliveryStatus === "pending"
          ? "confirmed"
          : order.status;
    const nextItems =
      deliveryStatus === "delivered" || deliveryStatus === "pickup"
        ? (order.items || []).map((it) => ({
            ...it,
            qty_delivered: round2(Number(it.qty_ordered || 0)),
            base_qty_delivered: round2(Number(it.base_qty_ordered || 0)),
          }))
        : order.items;
    const mergedNotes = driverNote
      ? appendDepotOrderNote(order.notes, driverNote, " • ", 400)
      : order.notes;

    try {
      const { data, error } = await supabase
        .from("depot_orders")
        .update({
          delivery_status: deliveryStatus,
          status: nextStatus,
          items: nextItems,
          ...(driverNote ? { notes: mergedNotes } : {}),
        })
        .eq("id", order.id)
        .select()
        .single();
      if (error) throw error;
      if (memCache.orders) {
        memCache.orders = memCache.orders.map((o) => (o.id === order.id ? data : o));
      }
      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  // ==========================================================================
  // DELIVERY FEE ZONES (CUSTOMIZABLE PLACES / COMMUNES / DISTRICTS)
  // ==========================================================================
  async saveDeliveryZones(zonesMap, actorEmail = "") {
    const clean =
      zonesMap && typeof zonesMap === "object" && Object.keys(zonesMap).length > 0
        ? zonesMap
        : { ...DEFAULT_PREY_VENG_ZONE_FEES };
    if (!clean.other) {
      clean.other = { ...DEFAULT_PREY_VENG_ZONE_FEES.other };
    }
    saveLocalDeliveryZones(clean);
    memCache.deliveryZones = clean;
    const res = await adminApi.updateSetting("depot_delivery_zones", clean, actorEmail);
    return { zones: clean, synced: Boolean(res?.success) };
  },

  async recordContractorLumpSumPayment({
    unpaidOrders = [],
    amountUsd = 0,
    paymentMethod = "cash",
    referenceNote = "",
    paymentDateKey = "",
    actorEmail = "",
  }) {
    const plan = allocateFifoPayment(unpaidOrders, amountUsd);
    if (!plan.allocations.length) {
      return {
        settledCount: 0,
        appliedUsd: 0,
        totalPaidUsd: 0,
        allocations: [],
        error: new Error("No unpaid balance to settle"),
      };
    }
    const settled = [];
    let appliedUsd = 0;
    for (const step of plan.allocations) {
      const { error } = await depotApi.recordPayment({
        order: step.order,
        amountUsd: step.applyUsd,
        paymentMethod,
        referenceNote: referenceNote || "បង់សរុប FIFO (Lump-Sum)",
        paymentDateKey,
        actorEmail,
      });
      if (error) {
        return {
          settledCount: settled.length,
          appliedUsd,
          totalPaidUsd: appliedUsd,
          allocations: settled,
          error,
        };
      }
      settled.push(step);
      appliedUsd = round2(appliedUsd + step.applyUsd);
    }
    return {
      settledCount: settled.length,
      appliedUsd,
      totalPaidUsd: appliedUsd,
      allocations: settled,
      error: null,
    };
  },

  // ==========================================================================
  // MATERIAL RETURN / CREDIT NOTE (RESTOCKS INVENTORY + ADJUSTS DEBT / REFUND)
  // ==========================================================================
  async processMaterialReturn({
    order,
    returnQtyMap = {},
    refundMethod = "cash",
    reason = "",
    actorEmail = "",
  }) {
    if (!order?.id) return { data: null, error: new Error("Missing order") };
    const plan = computeDepotReturnPlan(order, returnQtyMap);
    if (!plan.returnedLines.length) {
      return { data: null, error: new Error("Select at least 1 item quantity to return") };
    }

    try {
      const returnSummaryText = plan.returnedLines
        .map((l) => `${l.name} ×${l.qty_returned} ${l.sale_unit}`)
        .join(", ");
      const tag = `[សងទំនិញ -$${plan.totalCreditUsd.toFixed(2)}: ${returnSummaryText}${reason.trim() ? ` • ${reason.trim()}` : ""}]`;
      const nextNotes = appendDepotOrderNote(order.notes, tag, " | ", 500);

      const isDeliveredOrPickup =
        order.delivery_status === "delivered" || order.delivery_status === "pickup";
      const nextStatus = plan.isFullReturn
        ? "voided"
        : plan.nextBalanceDueUsd <= 0.009 && isDeliveredOrPickup
          ? "completed"
          : order.status;

      const { data: updatedOrder, error: ordErr } = await supabase
        .from("depot_orders")
        .update({
          items: plan.updatedItems,
          subtotal_usd: plan.nextSubtotalUsd,
          total_usd: plan.nextTotalUsd,
          paid_usd: plan.nextPaidUsd,
          status: nextStatus,
          notes: nextNotes,
        })
        .eq("id", order.id)
        .select()
        .single();
      if (ordErr) throw ordErr;

      // Restore exact base units returned into Depot inventory
      await Promise.all(
        plan.stockRestorations.map((s) =>
          adjustMaterialStock(s.material_id, +Number(s.delta_base_qty)),
        ),
      );

      // If cash/bank was refunded back to the customer, record a positive [REFUND] row in
      // depot_payments (satisfies existing Supabase CHECK (amount_usd > 0) with zero SQL migration!)
      if (plan.cashRefundUsd > 0.009) {
        const { error: refErr } = await supabase.from("depot_payments").insert([
          {
            order_id: order.id,
            customer_id: order.customer_id || null,
            customer_name: order.customer_name || "",
            amount_usd: plan.cashRefundUsd,
            payment_method: refundMethod === "bank" ? "bank" : "cash",
            reference_note: `[REFUND] សងប្រាក់វិញ${reason.trim() ? `: ${reason.trim()}` : ""}`,
            recorded_by: actorEmail || "",
          },
        ]);
        if (refErr) {
          console.warn("Return refund ledger note failed:", refErr.message);
        }
      }

      depotApi.clearCache();
      recordAdminActivity(
        "product.stock",
        `[Depot] Return on ${order.id} (-$${plan.totalCreditUsd.toFixed(2)}, restocked ${plan.returnedLines.length} item(s))`,
        actorEmail,
      );
      return { data: { order: updatedOrder, plan }, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  // ==========================================================================
  // WHOLESALE TRUCKLOAD STOCK-IN & SUPPLIER PAYABLES
  // ==========================================================================
  async receiveWholesaleStock({
    material,
    unitLabel,
    conversion = 1,
    qtyReceived,
    unitCostUsd,
    supplierName = "",
    paidUsd = 0,
    dueDate = null,
    notes = "",
    actorEmail = "",
  }) {
    if (!material?.id) return { data: null, error: new Error("Select a material first") };
    const cleanQty = Math.max(0, round2(Number(qtyReceived || 0)));
    const conv = Math.max(0.001, Number(conversion || 1));
    const baseQtyAdded = round2(cleanQty * conv);
    if (baseQtyAdded <= 0) {
      return { data: null, error: new Error("Receive quantity must be greater than 0") };
    }

    const cleanUnitCost = Math.max(0, Number(unitCostUsd || 0));
    const totalCostUsd = round2(cleanQty * cleanUnitCost);
    const newBaseUnitCost = cleanUnitCost / conv;
    const nextAvgCost = computeWeightedAverageCost({
      currentStock: Number(material.stock_qty || 0),
      currentCostUsd: Number(material.cost_usd || 0),
      addedBaseQty: baseQtyAdded,
      newBaseUnitCostUsd: newBaseUnitCost,
    });
    const nextStock = round2(Number(material.stock_qty || 0) + baseQtyAdded);

    const safePaid = Math.min(totalCostUsd, Math.max(0, round2(Number(paidUsd || 0))));
    const paymentStatus =
      totalCostUsd <= 0 || safePaid >= totalCostUsd - 0.009
        ? "paid"
        : safePaid > 0
          ? "partial"
          : "unpaid";

    try {
      // 1. Update stock + moving average cost on depot_materials
      const { error: matErr } = await supabase
        .from("depot_materials")
        .update({
          stock_qty: nextStock,
          cost_usd: nextAvgCost,
          ...(supplierName.trim() ? { supplier: supplierName.trim() } : {}),
        })
        .eq("id", material.id);
      if (matErr) throw matErr;

      // 2. Log receipt & supplier payable (graceful local fallback if table not yet migrated)
      const receiptRow = {
        receipt_code: generateDepotDocId("receipt"),
        material_id: material.id,
        material_name: material.name,
        supplier_name: supplierName.trim() || material.supplier || "អ្នកផ្គត់ផ្គង់ទូទៅ",
        unit_label: unitLabel || material.base_unit,
        qty_received: cleanQty,
        base_qty_added: baseQtyAdded,
        unit_cost_usd: round2(cleanUnitCost),
        total_cost_usd: totalCostUsd,
        paid_usd: safePaid,
        payment_status: paymentStatus,
        due_date: dueDate || null,
        notes: notes.trim(),
        recorded_by: actorEmail || "",
      };

      const { data: dbReceipt, error: recErr } = await supabase
        .from("depot_stock_receipts")
        .insert([receiptRow])
        .select()
        .single();

      let savedReceipt = dbReceipt;
      let localOnly = false;
      if (recErr || !dbReceipt) {
        localOnly = true;
        savedReceipt = {
          ...receiptRow,
          id: `local-${Date.now()}`,
          created_at: new Date().toISOString(),
        };
        const existingLocal = loadLocalStockReceipts();
        saveLocalStockReceipts([savedReceipt, ...existingLocal]);
      }

      depotApi.clearCache();
      recordAdminActivity(
        "product.stock",
        `[Sokleang Depot] Stock-In +${baseQtyAdded} ${material.base_unit} "${material.name}" (Avg Cost $${nextAvgCost.toFixed(2)})`,
        actorEmail,
      );

      return {
        data: { receipt: savedReceipt, nextStock, nextAvgCost, localOnly },
        error: null,
      };
    } catch (error) {
      return { data: null, error };
    }
  },

  async settleSupplierPayable(receipt, addPaidUsd) {
    if (!receipt) return { error: new Error("Missing receipt") };
    const total = round2(Number(receipt.total_cost_usd || 0));
    const nextPaid = round2(
      Math.min(total, Number(receipt.paid_usd || 0) + Math.max(0, Number(addPaidUsd || 0))),
    );
    const nextStatus = nextPaid >= total - 0.009 ? "paid" : nextPaid > 0 ? "partial" : "unpaid";

    if (String(receipt.id).startsWith("local-")) {
      const updated = loadLocalStockReceipts().map((r) =>
        r.id === receipt.id ? { ...r, paid_usd: nextPaid, payment_status: nextStatus } : r,
      );
      saveLocalStockReceipts(updated);
      depotApi.clearCache();
      return { error: null };
    }

    const { error } = await supabase
      .from("depot_stock_receipts")
      .update({ paid_usd: nextPaid, payment_status: nextStatus })
      .eq("id", receipt.id);
    if (!error) depotApi.clearCache();
    return { error: error || null };
  },

  // ==========================================================================
  // DAILY OPERATING EXPENSES (FUEL / LABOR / TRUCK MAINTENANCE)
  // ==========================================================================
  async addExpense({ category, amountUsd, description = "", expenseDate = "", actorEmail = "" }) {
    const cleanAmt = round2(Math.max(0, Number(amountUsd || 0)));
    if (cleanAmt <= 0) return { data: null, error: new Error("Expense amount must be > 0") };
    const cleanDate =
      String(expenseDate || "").trim() || new Date().toISOString().slice(0, 10);
    const row = {
      category: String(category || "សាំងឡាន / ប្រេងម៉ាស៊ូត").trim(),
      amount_usd: cleanAmt,
      description: String(description || "").trim(),
      expense_date: cleanDate,
      recorded_by: actorEmail || "",
    };

    const { data: dbRow, error: dbErr } = await supabase
      .from("depot_expenses")
      .insert([row])
      .select()
      .single();

    if (!dbErr && dbRow) {
      if (memCache.expenses) {
        memCache.expenses = [dbRow, ...memCache.expenses];
      }
      return { data: dbRow, localOnly: false, error: null };
    }

    // Graceful localStorage fallback if depot_expenses table hasn't been created yet
    const localRow = {
      ...row,
      id: `local-exp-${Date.now()}`,
      created_at: new Date().toISOString(),
    };
    const nextLocal = [localRow, ...loadLocalExpenses()];
    saveLocalExpenses(nextLocal);
    if (memCache.expenses) {
      memCache.expenses = [localRow, ...memCache.expenses];
    }
    return { data: localRow, localOnly: true, error: null };
  },

  async deleteExpense(id) {
    if (!id) return { error: null };
    if (String(id).startsWith("local-")) {
      saveLocalExpenses(loadLocalExpenses().filter((e) => e.id !== id));
      if (memCache.expenses) {
        memCache.expenses = memCache.expenses.filter((e) => e.id !== id);
      }
      return { error: null };
    }
    const { error } = await supabase.from("depot_expenses").delete().eq("id", id);
    if (!error && memCache.expenses) {
      memCache.expenses = memCache.expenses.filter((e) => e.id !== id);
    }
    return { error: error || null };
  },

  // ==========================================================================
  // CAMBODIAN MULTI-YEAR CREDIT BOOK (LEGACY PAPER-BOOK DEBTS & PROMISE DATES)
  // ==========================================================================
  async recordLegacyCreditEntry({
    customerId = null,
    customerName = "",
    customerPhone = "",
    siteLocation = "",
    description = "",
    amountUsd = 0,
    paidUsd = 0,
    purchaseDate = "", // "YYYY-MM-DD" (can be 1-5 years ago!)
    dueDate = "", // Promised repayment date ("YYYY-MM-DD")
    guarantorName = "",
    guarantorPhone = "",
    nationalId = "",
    gracePeriodDays = 0,
    creditTermLabel = "",
    interestMode = "percent",
    interestRateMonthly = 0,
    interestFixedUsd = 0,
    repaymentNote = "",
    proofPhotos = [],
    notes = "",
    actorEmail = "",
  }) {
    const cleanAmt = round2(Math.max(0, Number(amountUsd || 0)));
    if (cleanAmt <= 0) return { data: null, error: new Error("Credit amount must be > 0") };
    const cleanPaid = Math.min(cleanAmt, round2(Math.max(0, Number(paidUsd || 0))));
    const cleanName = String(customerName || "").trim();
    if (!cleanName) return { data: null, error: new Error("Customer name is required") };

    const cleanDate =
      /^\d{4}-\d{2}-\d{2}$/.test(String(purchaseDate || "").trim())
        ? String(purchaseDate).trim()
        : new Date().toISOString().slice(0, 10);
    const createdAtIso = `${cleanDate}T05:00:00.000Z`; // 12:00 ICT noon on the exact historical date
    const id = `CR-${cleanDate.replace(/-/g, "")}-${String(Date.now()).slice(-4)}${Math.floor(Math.random() * 10)}`;

    const cleanProofs = Array.isArray(proofPhotos)
      ? proofPhotos
          .filter((p) => p && typeof p.url === "string" && p.url.trim())
          .slice(0, 4)
          .map((p) => ({
            url: p.url.trim(),
            label: String(p.label || "").trim().slice(0, 60),
            addedAt: String(p.addedAt || new Date().toISOString().slice(0, 10)),
          }))
      : [];

    const safeIntMode =
      interestMode === "fixed_monthly" || interestMode === "custom_usd"
        ? interestMode
        : "percent";

    const creditMeta = {
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(dueDate || "").trim()) ? String(dueDate).trim() : "",
      guarantorName: String(guarantorName || "").trim(),
      guarantorPhone: String(guarantorPhone || "").trim(),
      nationalId: String(nationalId || "").trim().slice(0, 40),
      gracePeriodDays: Math.max(0, Math.min(365, Math.floor(Number(gracePeriodDays || 0)))),
      creditTermLabel: String(creditTermLabel || "").trim().slice(0, 60),
      interestMode: safeIntMode,
      interestRateMonthly: Math.max(0, Number(interestRateMonthly || 0)),
      interestFixedUsd: Math.max(0, round2(Number(interestFixedUsd || 0))),
      repaymentNote: String(repaymentNote || "").trim(),
      proofPhotos: cleanProofs,
    };

    // Auto-save debtor profile into depot_customers so they appear in future Bookings, POS & Invoices
    const ensuredDebtor = await depotApi.ensureDepotCustomer({
      customerId: customerId ? Number(customerId) : null,
      name: cleanName,
      phone: customerPhone,
      siteLocation,
      customerType: "retail",
    });

    const row = {
      id,
      doc_type: "invoice",
      status: cleanPaid >= cleanAmt - 0.009 ? "completed" : "confirmed",
      customer_id: ensuredDebtor.customerId || (customerId ? Number(customerId) : null),
      customer_name: cleanName,
      customer_phone: String(customerPhone || "").trim(),
      site_location: String(siteLocation || "").trim(),
      price_tier: "retail",
      items: [
        {
          material_id: null,
          is_custom: true,
          is_legacy_credit: true,
          name: String(description || "បំណុលសម្ភារៈសំណង់ (សៀវភៅចាស់)").trim(),
          spec: creditMeta.repaymentNote || "",
          sale_unit: "បំណុល",
          base_unit: "បំណុល",
          conversion: 1,
          qty_ordered: 1,
          qty_delivered: 1,
          base_qty_ordered: 1,
          base_qty_delivered: 1,
          unit_price_usd: cleanAmt,
          base_cost_usd: 0,
          line_total_usd: cleanAmt,
          credit_meta: creditMeta,
        },
      ],
      subtotal_usd: cleanAmt,
      discount_usd: 0,
      delivery_fee_usd: 0,
      total_usd: cleanAmt,
      paid_usd: cleanPaid,
      payment_method: "credit",
      delivery_status: "delivered",
      notes: String(notes || "").trim(),
      created_by: actorEmail || "",
      created_at: createdAtIso,
    };

    try {
      const { data, error } = await supabase
        .from("depot_orders")
        .insert([row])
        .select()
        .single();
      if (error) throw error;

      if (cleanPaid > 0.009) {
        await supabase.from("depot_payments").insert([
          {
            order_id: data.id,
            customer_id: data.customer_id || null,
            customer_name: data.customer_name,
            amount_usd: cleanPaid,
            payment_method: "cash",
            reference_note: "ប្រាក់បានសងមុន (Opening Paid)",
            recorded_by: actorEmail || "",
            created_at: createdAtIso,
          },
        ]);
      }

      depotApi.clearCache();
      recordAdminActivity(
        "credit.create",
        `[Depot Credit] Recorded ${data.id} for ${cleanName} ($${cleanAmt.toFixed(2)}, date ${cleanDate})`,
        actorEmail,
      );
      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  async updateCreditMetadata(order, metaPatch = {}, followUpNote = "") {
    if (!order?.id) return { data: null, error: new Error("Missing order") };
    try {
      const currentItems = Array.isArray(order.items) && order.items.length > 0
        ? [...order.items]
        : [{ material_id: null, is_custom: true, name: "បំណុល", qty_ordered: 1, unit_price_usd: order.total_usd || 0, line_total_usd: order.total_usd || 0 }];
      const first = { ...(currentItems[0] || {}) };
      first.credit_meta = {
        ...(first.credit_meta || {}),
        ...metaPatch,
      };
      currentItems[0] = first;
      const nextNotes = followUpNote.trim()
        ? appendDepotOrderNote(
            order.notes,
            `[${new Date().toISOString().slice(0, 10)}] ${followUpNote.trim()}`,
            " | ",
            500,
          )
        : order.notes;

      const { data, error } = await supabase
        .from("depot_orders")
        .update({ items: currentItems, notes: nextNotes })
        .eq("id", order.id)
        .select()
        .single();
      if (error) throw error;
      depotApi.clearCache();
      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  /**
   * Syncs customer-level credit terms (Interest Mode/Rate/Fixed $, Promise Date, Guarantor)
   * across ALL active unpaid credit orders of that debtor so adding multiple credits for the
   * same customer always shares consistent interest terms.
   * Optional `freezeInterestCheckpoint: { dateKey, carriedInterestUsd }` locks accrued interest
   * up to `dateKey` on the anchor order (and zeros siblings) so changing rate or freezing to 0%
   * NEVER accidentally wipes previously accrued interest!
   */
  async updateAccountCreditTerms(
    targetOrders = [],
    metaPatch = {},
    followUpNote = "",
    { freezeInterestCheckpoint = null } = {},
  ) {
    const list = [...(targetOrders || [])]
      .filter((o) => o?.id)
      .sort((a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0));
    if (!list.length) return { error: new Error("No credit entries to update") };
    const cpDate =
      freezeInterestCheckpoint &&
      /^\d{4}-\d{2}-\d{2}$/.test(String(freezeInterestCheckpoint.dateKey || "").slice(0, 10))
        ? String(freezeInterestCheckpoint.dateKey).slice(0, 10)
        : "";
    const cpCarried = cpDate
      ? round2(Math.max(0, Number(freezeInterestCheckpoint.carriedInterestUsd || 0)))
      : 0;
    try {
      for (let i = 0; i < list.length; i += 1) {
        const ord = list[i];
        const perOrderPatch = cpDate
          ? {
              ...metaPatch,
              interestStartDate: cpDate,
              carriedInterestUsd: i === 0 ? cpCarried : 0,
              interestAccountingV2: true,
              ...(metaPatch.interestMode === "custom_usd"
                ? { interestFixedUsd: i === 0 ? cpCarried : 0 }
                : {}),
            }
          : metaPatch;
        const { error } = await depotApi.updateCreditMetadata(
          ord,
          perOrderPatch,
          i === 0 ? followUpNote : "",
        );
        if (error) throw error;
      }
      depotApi.clearCache();
      return { error: null };
    } catch (error) {
      return { error };
    }
  },

  /**
   * Authentic Cambodian multi-year credit settlement engine (Checkpoint Accounting V2):
   *  - Supports 3 real-world modes:
   *      1. "interest_first" (Default): pays accrued interest first, excess reduces principal FIFO
   *      2. "principal_first": freezes accrued interest to today, reduces principal first so future interest drops
   *      3. "interest_only": settles accrued interest only without touching principal
   *  - Saves an exact interest checkpoint (`interestStartDate`, `carriedInterestUsd`, `interestPaidTotalUsd`)
   *    inside `credit_meta` WITHOUT inflating `order.total_usd` — zero double-counting, zero lost payments!
   */
  async recordCreditSettlementWithInterest({
    unpaidOrders = [],
    amountUsd = 0,
    agreedInterestUsd = 0,
    allocationMode = "interest_first",
    settlementDateKey = "",
    paymentMethod = "cash",
    referenceNote = "",
    actorEmail = "",
  }) {
    const sorted = [...(unpaidOrders || [])].sort(
      (a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0),
    );
    const plan = computeCreditRepaymentPlan({
      unpaidOrders: sorted,
      amountUsd,
      agreedInterestUsd,
      allocationMode,
    });
    if (!sorted.length || plan.totalAppliedUsd <= 0.009) {
      return {
        settledCount: 0,
        appliedUsd: 0,
        interestPaidUsd: 0,
        principalPaidUsd: 0,
        nextCarriedInterestUsd: plan.nextCarriedInterestUsd,
        remainingPrincipalAfterUsd: plan.remainingPrincipalAfterUsd,
        remainingTotalAfterUsd: plan.remainingTotalAfterUsd,
        allocations: [],
        error: new Error("No unpaid balance or payment amount"),
      };
    }

    const realTodayKh = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Phnom_Penh" });
    const todayKey = /^\d{4}-\d{2}-\d{2}$/.test(String(settlementDateKey || "").slice(0, 10))
      ? String(settlementDateKey).slice(0, 10)
      : realTodayKh;
    const backdatedCreatedAt =
      todayKey !== realTodayKh ? `${todayKey}T05:00:00.000Z` : undefined;

    let interestPaidUsd = 0;
    const allocations = [];

    try {
      const anchor = sorted[0];
      const anchorItems =
        Array.isArray(anchor.items) && anchor.items.length > 0
          ? [...anchor.items]
          : [
              {
                material_id: null,
                is_custom: true,
                name: "បំណុល",
                qty_ordered: 1,
                unit_price_usd: anchor.total_usd || 0,
                line_total_usd: anchor.total_usd || 0,
              },
            ];
      const anchorMeta = { ...(anchorItems[0]?.credit_meta || {}) };

      // 1. Record interest payment row cleanly in depot_payments (WITHOUT inflating order.total_usd!)
      if (plan.interestPaidUsd > 0.009) {
        interestPaidUsd = plan.interestPaidUsd;
        const { error: payErr } = await supabase.from("depot_payments").insert([
          {
            order_id: anchor.id,
            customer_id: anchor.customer_id || null,
            customer_name: anchor.customer_name || "",
            amount_usd: interestPaidUsd,
            payment_method: paymentMethod === "bank" ? "bank" : "cash",
            reference_note: `[ការប្រាក់ / Interest] ${referenceNote || "ទូទាត់ការប្រាក់ព្រមព្រៀង"}`.trim(),
            recorded_by: actorEmail || "",
            ...(backdatedCreatedAt ? { created_at: backdatedCreatedAt } : {}),
          },
        ]);
        if (payErr) throw payErr;
        allocations.push({
          orderId: `${anchor.id} (ការប្រាក់)`,
          applyUsd: interestPaidUsd,
          remainingAfterUsd: plan.nextCarriedInterestUsd,
          willSettle: plan.nextCarriedInterestUsd <= 0.009,
        });
      }

      // 2. Persist exact Cambodian interest checkpoint on anchor order (and reset checkpoint on sibling orders)
      const shouldSaveCheckpoint =
        plan.agreedInterestUsd > 0.009 ||
        plan.interestPaidUsd > 0.009 ||
        Number(anchorMeta.interestRateMonthly || 0) > 0 ||
        Number(anchorMeta.interestFixedUsd || 0) > 0 ||
        Number(anchorMeta.carriedInterestUsd || 0) > 0;

      if (shouldSaveCheckpoint) {
        const nextMeta = {
          ...anchorMeta,
          interestStartDate: todayKey,
          carriedInterestUsd: plan.nextCarriedInterestUsd,
          interestPaidTotalUsd: round2(Number(anchorMeta.interestPaidTotalUsd || 0) + interestPaidUsd),
          interestAccountingV2: true,
          ...(anchorMeta.interestMode === "custom_usd"
            ? { interestFixedUsd: plan.nextCarriedInterestUsd }
            : {}),
        };
        anchorItems[0] = { ...anchorItems[0], credit_meta: nextMeta };
        const anchorPrincipalRem = round2(
          Math.max(0, Number(anchor.total_usd || 0) - Number(anchor.paid_usd || 0)),
        );
        const anchorSettled =
          anchorPrincipalRem <= 0.009 &&
          plan.nextCarriedInterestUsd <= 0.009 &&
          (anchor.delivery_status === "delivered" ||
            anchor.delivery_status === "pickup" ||
            isLegacyCreditOrder(anchor));
        const { data: updAnchor, error: ordErr } = await supabase
          .from("depot_orders")
          .update({
            items: anchorItems,
            status: anchorSettled ? "completed" : "confirmed",
          })
          .eq("id", anchor.id)
          .select()
          .single();
        if (ordErr) throw ordErr;
        sorted[0] = updAnchor || { ...anchor, items: anchorItems };

        // Reset interest checkpoint on sibling unpaid orders so interest isn't double-accrued
        for (let j = 1; j < sorted.length; j += 1) {
          const sib = sorted[j];
          const sibMeta = sib?.items?.[0]?.credit_meta || {};
          const sibPatch = {
            interestStartDate: todayKey,
            carriedInterestUsd: 0,
            interestAccountingV2: true,
            ...(sibMeta.interestMode === "custom_usd" ? { interestFixedUsd: 0 } : {}),
          };
          const sibRes = await depotApi.updateCreditMetadata(sib, sibPatch);
          if (sibRes?.data) sorted[j] = sibRes.data;
        }
      }

      // 3. Apply principal portion via FIFO (oldest unpaid credit first)
      let principalPaidUsd = 0;
      let settledCount = 0;
      if (plan.principalPaidUsd > 0.009) {
        const res = await depotApi.recordContractorLumpSumPayment({
          unpaidOrders: sorted,
          amountUsd: plan.principalPaidUsd,
          paymentMethod,
          referenceNote: referenceNote || "បង់សងបំណុល FIFO",
          paymentDateKey: todayKey,
          actorEmail,
        });
        if (res.error) throw res.error;
        principalPaidUsd = res.appliedUsd;
        settledCount = res.settledCount;
        allocations.push(...(res.allocations || []));
      }

      depotApi.clearCache();
      return {
        settledCount,
        appliedUsd: round2(interestPaidUsd + principalPaidUsd),
        interestPaidUsd,
        principalPaidUsd,
        nextCarriedInterestUsd: plan.nextCarriedInterestUsd,
        remainingPrincipalAfterUsd: plan.remainingPrincipalAfterUsd,
        remainingTotalAfterUsd: plan.remainingTotalAfterUsd,
        willFullySettle: plan.willFullySettle,
        allocations,
        error: null,
      };
    } catch (error) {
      return {
        settledCount: 0,
        appliedUsd: interestPaidUsd,
        interestPaidUsd,
        principalPaidUsd: 0,
        nextCarriedInterestUsd: plan.nextCarriedInterestUsd,
        remainingPrincipalAfterUsd: plan.principalDueUsd,
        remainingTotalAfterUsd: plan.totalDueUsd,
        allocations,
        error,
      };
    }
  },

  async updateLegacyCreditEntry(
    order,
    {
      customerId = undefined,
      customerName = "",
      customerPhone = "",
      siteLocation = "",
      description = "",
      amountUsd = 0,
      purchaseDate = "",
      dueDate = "",
      guarantorName = "",
      guarantorPhone = "",
      nationalId = "",
      gracePeriodDays = 0,
      creditTermLabel = "",
      interestMode = "percent",
      interestRateMonthly = 0,
      interestFixedUsd = 0,
      repaymentNote = "",
      proofPhotos = undefined,
      notes = "",
    } = {},
    actorEmail = "",
  ) {
    if (!order?.id) return { data: null, error: new Error("Missing credit entry") };
    const cleanAmt = round2(Math.max(0, Number(amountUsd || 0)));
    if (cleanAmt <= 0) return { data: null, error: new Error("Credit amount must be > 0") };
    const existingPaid = round2(Math.max(0, Number(order.paid_usd || 0)));
    if (cleanAmt < existingPaid - 0.009) {
      return {
        data: null,
        error: new Error(
          `ទឹកប្រាក់ជំពាក់ដើម ($${cleanAmt.toFixed(2)}) មិនអាចតិចជាងប្រាក់បានសងរួច ($${existingPaid.toFixed(2)}) ទេ!`,
        ),
      };
    }
    const cleanName = String(customerName || order.customer_name || "").trim();
    if (!cleanName) return { data: null, error: new Error("Customer name is required") };

    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(purchaseDate || "").trim())
      ? `${String(purchaseDate).trim()}T05:00:00.000Z`
      : order.created_at;

    const prevItem = (Array.isArray(order.items) && order.items[0]) || {};
    const resolvedProofs =
      proofPhotos !== undefined
        ? (Array.isArray(proofPhotos) ? proofPhotos : [])
            .filter((p) => p && typeof p.url === "string" && p.url.trim())
            .slice(0, 4)
            .map((p) => ({
              url: p.url.trim(),
              label: String(p.label || "").trim().slice(0, 60),
              addedAt: String(p.addedAt || new Date().toISOString().slice(0, 10)),
            }))
        : prevItem.credit_meta?.proofPhotos || [];
    const safeIntMode =
      interestMode === "fixed_monthly" || interestMode === "custom_usd"
        ? interestMode
        : "percent";
    const creditMeta = {
      ...(prevItem.credit_meta || {}),
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(dueDate || "").trim())
        ? String(dueDate).trim()
        : "",
      guarantorName: String(guarantorName || "").trim(),
      guarantorPhone: String(guarantorPhone || "").trim(),
      nationalId: String(nationalId || "").trim().slice(0, 40),
      gracePeriodDays: Math.max(0, Math.min(365, Math.floor(Number(gracePeriodDays || 0)))),
      creditTermLabel: String(creditTermLabel || "").trim().slice(0, 60),
      interestMode: safeIntMode,
      interestRateMonthly: Math.max(0, Number(interestRateMonthly || 0)),
      interestFixedUsd: Math.max(0, round2(Number(interestFixedUsd || 0))),
      repaymentNote: String(repaymentNote || "").trim(),
      proofPhotos: resolvedProofs,
    };

    const nextItem = {
      ...prevItem,
      material_id: null,
      is_custom: true,
      is_legacy_credit: true,
      name: String(description || prevItem.name || "បំណុលសម្ភារៈសំណង់ (សៀវភៅចាស់)").trim(),
      spec: creditMeta.repaymentNote || "",
      sale_unit: prevItem.sale_unit || "បំណុល",
      base_unit: prevItem.base_unit || "បំណុល",
      conversion: 1,
      qty_ordered: 1,
      qty_delivered: 1,
      base_qty_ordered: 1,
      base_qty_delivered: 1,
      unit_price_usd: cleanAmt,
      base_cost_usd: 0,
      line_total_usd: cleanAmt,
      credit_meta: creditMeta,
    };

    const nextStatus =
      existingPaid >= cleanAmt - 0.009 && Number(creditMeta.carriedInterestUsd || 0) <= 0.009
        ? "completed"
        : "confirmed";
    const resolvedCustId =
      customerId !== undefined ? (customerId ? Number(customerId) : null) : order.customer_id;

    try {
      const { data, error } = await supabase
        .from("depot_orders")
        .update({
          customer_id: resolvedCustId,
          customer_name: cleanName,
          customer_phone: String(customerPhone || "").trim(),
          site_location: String(siteLocation || "").trim(),
          items: [nextItem],
          subtotal_usd: cleanAmt,
          total_usd: cleanAmt,
          status: nextStatus,
          notes: String(notes ?? order.notes ?? "").trim(),
          created_at: cleanDate,
        })
        .eq("id", order.id)
        .select()
        .single();
      if (error) throw error;

      depotApi.clearCache();
      recordAdminActivity(
        "credit.update",
        `[Depot Credit] Updated ${order.id} for ${cleanName} ($${cleanAmt.toFixed(2)})`,
        actorEmail,
      );
      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  async updateDebtorProfileInfo(
    account,
    { customerName = "", customerPhone = "", siteLocation = "" } = {},
    actorEmail = "",
  ) {
    if (!account) return { error: new Error("Missing credit account") };
    const cleanName = String(customerName || "").trim();
    if (!cleanName) return { error: new Error("Customer name is required") };
    const cleanPhone = String(customerPhone || "").trim();
    const cleanSite = String(siteLocation || "").trim();

    try {
      if (account.customerId) {
        const { error: custErr } = await supabase
          .from("depot_customers")
          .update({
            name: cleanName,
            phone: cleanPhone,
            site_location: cleanSite,
          })
          .eq("id", account.customerId);
        if (custErr) throw custErr;
      }

      const orderIds = (account.allOrders || []).map((o) => o.id).filter(Boolean);
      if (orderIds.length > 0) {
        const { error: ordErr } = await supabase
          .from("depot_orders")
          .update({
            customer_name: cleanName,
            customer_phone: cleanPhone,
            site_location: cleanSite,
          })
          .in("id", orderIds);
        if (ordErr) throw ordErr;
      }

      depotApi.clearCache();
      recordAdminActivity(
        "credit.update",
        `[Depot Credit] Updated debtor profile ${cleanName}`,
        actorEmail,
      );
      return { error: null };
    } catch (error) {
      return { error };
    }
  },

  async uploadCreditProofPhoto(file) {
    // Uses crisp document preset (~65-125 KB WebP/JPEG) on credit_images with product-images fallback
    const primary = await adminApi.uploadImage(file, "credit_images", { preset: "proof" });
    if (!primary.error && primary.url) return primary;
    return adminApi.uploadImage(file, "product-images", { preset: "proof" });
  },

  async deleteCreditProofPhotoFromStorage(url) {
    if (!url || typeof url !== "string") return { error: null };
    for (const bucket of ["credit_images", "product-images"]) {
      const objPath = extractStorageObjectPath(url, bucket);
      if (objPath) {
        const { error } = await supabase.storage.from(bucket).remove([objPath]);
        return { error: error || null };
      }
    }
    return { error: null };
  },

  async deleteCreditEntry(order, actorEmail = "") {
    if (!order?.id) return { error: new Error("Missing credit entry") };
    try {
      // Remove any attached proof photos from Supabase Storage so Free Tier never bloats
      const proofs = order?.items?.[0]?.credit_meta?.proofPhotos || [];
      for (const ph of proofs) {
        if (ph?.url) {
          await depotApi.deleteCreditProofPhotoFromStorage(ph.url).catch(() => {});
        }
      }
      // Remove any linked payment rows first so reports never keep orphan cash rows
      await supabase.from("depot_payments").delete().eq("order_id", order.id);
      const { error } = await supabase.from("depot_orders").delete().eq("id", order.id);
      if (error) throw error;
      depotApi.clearCache();
      recordAdminActivity(
        "credit.delete",
        `[Depot Credit] Deleted ${order.id} (${order.customer_name || ""}, $${Number(order.total_usd || 0).toFixed(2)})`,
        actorEmail,
      );
      return { error: null };
    } catch (error) {
      return { error };
    }
  },

  async deleteCreditPayment(payment, order, actorEmail = "") {
    if (!payment?.id || !order?.id) return { error: new Error("Missing payment or order") };
    try {
      const { error: delErr } = await supabase
        .from("depot_payments")
        .delete()
        .eq("id", payment.id);
      if (delErr) throw delErr;

      const signedAmt = getSignedDepotPaymentAmount(payment);
      const existingItems = Array.isArray(order.items) && order.items.length > 0 ? [...order.items] : null;
      const existingMeta = existingItems?.[0]?.credit_meta || {};
      const isV2InterestPay =
        signedAmt > 0 &&
        isDepotInterestPaymentNote(payment.reference_note) &&
        Boolean(existingMeta.interestAccountingV2);

      if (isV2InterestPay && existingItems) {
        const restoredCarried = round2(Number(existingMeta.carriedInterestUsd || 0) + signedAmt);
        const nextIntPaid = round2(Math.max(0, Number(existingMeta.interestPaidTotalUsd || 0) - signedAmt));
        existingItems[0] = {
          ...existingItems[0],
          credit_meta: {
            ...existingMeta,
            carriedInterestUsd: restoredCarried,
            interestPaidTotalUsd: nextIntPaid,
            ...(existingMeta.interestMode === "custom_usd" ? { interestFixedUsd: restoredCarried } : {}),
          },
        };
        const { error: ordErr } = await supabase
          .from("depot_orders")
          .update({
            items: existingItems,
            status: "confirmed",
          })
          .eq("id", order.id);
        if (ordErr) throw ordErr;
      } else {
        const nextPaid = round2(Math.max(0, Number(order.paid_usd || 0) - signedAmt));
        const carriedInt = Number(existingMeta.carriedInterestUsd || 0);
        const isFullyPaid = nextPaid >= Number(order.total_usd || 0) - 0.009 && carriedInt <= 0.009;
        const isDelivered =
          order.delivery_status === "delivered" ||
          order.delivery_status === "pickup" ||
          isLegacyCreditOrder(order);

        const { error: ordErr } = await supabase
          .from("depot_orders")
          .update({
            paid_usd: nextPaid,
            status: isFullyPaid && isDelivered ? "completed" : "confirmed",
          })
          .eq("id", order.id);
        if (ordErr) throw ordErr;
      }

      depotApi.clearCache();
      recordAdminActivity(
        "credit.update",
        `[Depot Credit] Reversed payment #${payment.id} ($${Math.abs(signedAmt).toFixed(2)}) on ${order.id}`,
        actorEmail,
      );
      return { error: null };
    } catch (error) {
      return { error };
    }
  },

  // ==========================================================================
  // PHYSICAL YARD STOCKTAKE BATCH ADJUSTMENT
  // ==========================================================================
  async applyYardStocktake(adjustments = [], actorEmail = "") {
    const valid = (adjustments || []).filter(
      (a) => a?.materialId && Number.isFinite(Number(a.nextQty)) && Number(a.nextQty) >= 0,
    );
    if (!valid.length) return { updatedCount: 0, error: null };
    try {
      await Promise.all(
        valid.map((a) =>
          supabase
            .from("depot_materials")
            .update({ stock_qty: round2(Math.max(0, Number(a.nextQty))) })
            .eq("id", a.materialId),
        ),
      );
      depotApi.clearCache();
      recordAdminActivity(
        "product.stock",
        `[Depot Stocktake] Adjusted ${valid.length} material(s) in physical yard count`,
        actorEmail,
      );
      return { updatedCount: valid.length, error: null };
    } catch (error) {
      return { updatedCount: 0, error };
    }
  },

  // ==========================================================================
  // DEPOT POS OFFLINE SALES QUEUE (AUTO-SYNC WHEN BACK ONLINE)
  // ==========================================================================
  queueOfflinePosOrder(orderPayload, options = {}) {
    const entry = {
      queueId: `off-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      queuedAt: new Date().toISOString(),
      orderPayload,
      options,
    };
    const next = [...loadDepotOfflinePosQueue(), entry];
    saveDepotOfflinePosQueue(next);
    return entry;
  },

  async flushOfflinePosQueue(actorEmail = "") {
    const queue = loadDepotOfflinePosQueue();
    if (!queue.length) return { synced: 0, remaining: 0 };
    const failed = [];
    let synced = 0;
    for (const entry of queue) {
      const { error } = await depotApi.createOrder(entry.orderPayload, {
        ...(entry.options || {}),
        actorEmail: entry.options?.actorEmail || actorEmail,
      });
      if (error) {
        failed.push(entry);
      } else {
        synced += 1;
      }
    }
    saveDepotOfflinePosQueue(failed);
    return { synced, remaining: failed.length };
  },

  // ==========================================================================
  // BULK PRICE UPDATE BY CATEGORY
  // ==========================================================================
  async bulkUpdateMaterialPrices(updates = [], actorEmail = "") {
    const valid = (updates || []).filter((u) => u?.id);
    if (!valid.length) return { updatedCount: 0, error: null };
    try {
      const BATCH_SIZE = 10;
      let updatedCount = 0;
      for (let i = 0; i < valid.length; i += BATCH_SIZE) {
        const chunk = valid.slice(i, i + BATCH_SIZE);
        await Promise.all(
          chunk.map(async (u) => {
            const patch = {
              cost_usd: u.nextCostUsd,
              retail_price_usd: u.nextRetailUsd,
              contractor_price_usd: u.nextContractorUsd,
              wholesale_price_usd: u.nextWholesaleUsd,
              bulk_price_usd: u.nextBulkUsd,
              price_sections: u.nextPriceSections,
            };
            const { error } = await depotApi.updateMaterial(u.id, patch, "");
            if (error) throw error;
            updatedCount += 1;
          }),
        );
      }
      depotApi.clearCache();
      recordAdminActivity(
        "product.update",
        `[Sokleang Depot] Bulk updated prices on ${updatedCount} material(s)`,
        actorEmail,
      );
      return { updatedCount, error: null };
    } catch (error) {
      return { updatedCount: 0, error };
    }
  },

  // ==========================================================================
  // SUPPLIER PAYABLES BOOK (DIRECT FACTORY BILLS, FIFO SETTLEMENT & DELETE)
  // ==========================================================================
  async recordManualSupplierBill({
    supplierName = "",
    materialName = "",
    unitLabel = "វិក្កយបត្រ",
    qtyReceived = 1,
    totalCostUsd = 0,
    paidUsd = 0,
    dueDate = null,
    notes = "",
    actorEmail = "",
  } = {}) {
    const cleanSup = String(supplierName || "").trim();
    const cleanMat = String(materialName || "").trim();
    const cleanTotal = round2(Math.max(0, Number(totalCostUsd || 0)));
    if (!cleanSup) return { data: null, error: new Error("Supplier name is required") };
    if (cleanTotal <= 0) return { data: null, error: new Error("Bill amount must be > 0") };

    const cleanQty = Math.max(1, round2(Number(qtyReceived || 1)));
    const safePaid = Math.min(cleanTotal, Math.max(0, round2(Number(paidUsd || 0))));
    const paymentStatus =
      safePaid >= cleanTotal - 0.009 ? "paid" : safePaid > 0 ? "partial" : "unpaid";

    const receiptRow = {
      receipt_code: `SUP-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`,
      material_id: null,
      material_name: cleanMat || "វិក្កយបត្រទិញសម្ភារៈពីក្រុមហ៊ុន",
      supplier_name: cleanSup,
      unit_label: String(unitLabel || "វិក្កយបត្រ").trim(),
      qty_received: cleanQty,
      base_qty_added: cleanQty,
      unit_cost_usd: round2(cleanTotal / cleanQty),
      total_cost_usd: cleanTotal,
      paid_usd: safePaid,
      payment_status: paymentStatus,
      due_date: dueDate || null,
      notes: String(notes || "").trim(),
      recorded_by: actorEmail || "",
    };

    try {
      const { data: dbRow, error: dbErr } = await supabase
        .from("depot_stock_receipts")
        .insert([receiptRow])
        .select()
        .single();

      let saved = dbRow;
      if (dbErr || !dbRow) {
        saved = {
          ...receiptRow,
          id: `local-${Date.now()}`,
          created_at: new Date().toISOString(),
        };
        saveLocalStockReceipts([saved, ...loadLocalStockReceipts()]);
      }
      depotApi.clearCache();
      recordAdminActivity(
        "product.stock",
        `[Supplier Payable] Recorded ${saved.receipt_code} for ${cleanSup} ($${cleanTotal.toFixed(2)})`,
        actorEmail,
      );
      return { data: saved, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  async settleSupplierAccountFifo({
    unpaidReceipts = [],
    amountUsd = 0,
    note = "",
    actorEmail = "",
  } = {}) {
    const plan = allocateSupplierFifoPayment(unpaidReceipts, amountUsd);
    if (!plan.allocations.length) {
      return { settledCount: 0, appliedUsd: 0, allocations: [], error: new Error("No payable balance") };
    }
    try {
      for (const al of plan.allocations) {
        const { error } = await depotApi.settleSupplierPayable(al.receipt, al.applyUsd);
        if (error) throw error;
      }
      const supName = plan.allocations[0]?.receipt?.supplier_name || "Supplier";
      recordAdminActivity(
        "product.stock",
        `[Supplier Payable] Paid $${plan.appliedUsd.toFixed(2)} to ${supName}${note ? ` (${note})` : ""}`,
        actorEmail,
      );
      depotApi.clearCache();
      return {
        settledCount: plan.settledCount,
        appliedUsd: plan.appliedUsd,
        allocations: plan.allocations,
        error: null,
      };
    } catch (error) {
      return { settledCount: 0, appliedUsd: 0, allocations: [], error };
    }
  },

  async deleteStockReceipt(receipt, actorEmail = "") {
    if (!receipt?.id) return { error: null };
    try {
      if (String(receipt.id).startsWith("local-")) {
        saveLocalStockReceipts(loadLocalStockReceipts().filter((r) => r.id !== receipt.id));
        depotApi.clearCache();
        return { error: null };
      }
      const { error } = await supabase
        .from("depot_stock_receipts")
        .delete()
        .eq("id", receipt.id);
      if (error) throw error;
      depotApi.clearCache();
      recordAdminActivity(
        "product.delete",
        `[Supplier Payable] Deleted bill ${receipt.receipt_code || receipt.id}`,
        actorEmail,
      );
      return { error: null };
    } catch (error) {
      return { error };
    }
  },

  // ==========================================================================
  // DRIVER DISPATCH LOGGING & CASH-ON-DELIVERY (COD) RECONCILIATION
  // ==========================================================================
  async logDriverDispatch({
    order,
    driverName = "",
    vehicleInfo = "",
    codAmountUsd = 0,
    notes = "",
    actorEmail = "",
  } = {}) {
    if (!order?.id) return { data: null, error: null };
    const cleanDriver = String(driverName || "អ្នកដឹកទូទៅ").trim();
    const cleanCod = round2(Math.max(0, Number(codAmountUsd || 0)));
    try {
      // Avoid creating duplicate dispatched rows if owner re-sends pick-list for same order
      const { data: existing } = await supabase
        .from("depot_deliveries")
        .select("*")
        .eq("order_id", order.id)
        .eq("status", "dispatched")
        .limit(1);

      if (existing && existing.length > 0) {
        const { data: upd, error: updErr } = await supabase
          .from("depot_deliveries")
          .update({
            driver_name: cleanDriver,
            vehicle_info: String(vehicleInfo || "").trim(),
            site_location: order.site_location || "",
            cod_amount_usd: cleanCod,
            notes: String(notes || "").trim(),
          })
          .eq("id", existing[0].id)
          .select()
          .single();
        if (!updErr) depotApi.clearCache();
        return { data: upd || existing[0], error: updErr || null };
      }

      const row = {
        delivery_code: generateDepotDocId("delivery"),
        order_id: order.id,
        trip_number: 1,
        driver_name: cleanDriver,
        vehicle_info: String(vehicleInfo || "").trim(),
        site_location: order.site_location || "",
        items: Array.isArray(order.items) ? order.items : [],
        delivery_fee_usd: round2(Number(order.delivery_fee_usd || 0)),
        cod_amount_usd: cleanCod,
        status: "dispatched",
        notes: String(notes || "").trim(),
        created_by: actorEmail || "",
      };
      const { data, error } = await supabase
        .from("depot_deliveries")
        .insert([row])
        .select()
        .single();
      if (!error) depotApi.clearCache();
      return { data, error: error || null };
    } catch (error) {
      return { data: null, error };
    }
  },

  async reconcileDriverCodTrip({
    trip,
    cashReceivedUsd = 0,
    paymentMethod = "cash",
    note = "",
    actorEmail = "",
  } = {}) {
    if (!trip) return { error: new Error("Missing delivery trip") };
    const cleanCash = round2(Math.max(0, Number(cashReceivedUsd || 0)));
    try {
      // 1. Record handed-over COD cash/bank payment into depot_payments + depot_orders.paid_usd
      if (cleanCash > 0.009 && trip.order?.id) {
        const refNote = `[COD] អ្នកដឹក៖ ${trip.driverName}${note.trim() ? ` — ${note.trim()}` : ""}`;
        const payRes = await depotApi.recordPayment({
          order: trip.order,
          amountUsd: cleanCash,
          paymentMethod: paymentMethod === "bank" ? "bank" : "cash",
          referenceNote: refNote,
          actorEmail,
        });
        if (payRes.error) throw payRes.error;
      }

      // 2. Mark depot_deliveries row as delivered (if present)
      if (trip.delivery?.id) {
        const { error: delErr } = await supabase
          .from("depot_deliveries")
          .update({
            status: "delivered",
            notes: [trip.delivery.notes, cleanCash > 0 ? `COD ប្រគល់ $${cleanCash.toFixed(2)}` : "ដឹកដល់ (ជំពាក់)"]
              .filter(Boolean)
              .join(" | ")
              .slice(0, 300),
          })
          .eq("id", trip.delivery.id);
        if (delErr) throw delErr;
      }

      // 3. Mark depot_orders.delivery_status = 'delivered' and close status to 'completed' when fully paid
      if (trip.order?.id) {
        const finalPaid = round2(Number(trip.order.paid_usd || 0) + cleanCash);
        const isFullyPaid = finalPaid >= Number(trip.order.total_usd || 0) - 0.009;
        const nextStatus = isFullyPaid ? "completed" : trip.order.status;
        const needsUpdate =
          trip.order.delivery_status !== "delivered" || nextStatus !== trip.order.status;
        if (needsUpdate) {
          const nextItems = (trip.order.items || []).map((it) => ({
            ...it,
            qty_delivered: round2(Number(it.qty_ordered || 0)),
            base_qty_delivered: round2(Number(it.base_qty_ordered || 0)),
          }));
          const { error: ordErr } = await supabase
            .from("depot_orders")
            .update({
              delivery_status: "delivered",
              status: nextStatus,
              items: nextItems,
            })
            .eq("id", trip.order.id);
          if (ordErr) throw ordErr;
        }
      }

      depotApi.clearCache();
      recordAdminActivity(
        "order.update",
        `[Driver COD] Reconciled ${trip.orderId} (${trip.driverName}) — Cash $${cleanCash.toFixed(2)}`,
        actorEmail,
      );
      return { error: null };
    } catch (error) {
      return { error };
    }
  },

  // ==========================================================================
  // DEPOT CASHIER SHIFT & CASH-DRAWER RECONCILIATION (ZERO NEW SQL TABLES)
  // ==========================================================================
  async fetchDepotShiftState() {
    const localShift = loadLocalDepotShift();
    const localHistory = loadLocalDepotShiftHistory();
    try {
      const [activeRes, histRes] = await Promise.all([
        adminApi.getSetting("depot_active_shift").catch(() => ({ value: null })),
        adminApi.getSetting("depot_shift_history").catch(() => ({ value: null })),
      ]);
      const activeShift =
        activeRes?.value && activeRes.value.opened_at ? activeRes.value : localShift;
      const history = Array.isArray(histRes?.value) ? histRes.value : localHistory;
      try {
        if (activeShift) localStorage.setItem(LOCAL_DEPOT_SHIFT_KEY, JSON.stringify(activeShift));
        else localStorage.removeItem(LOCAL_DEPOT_SHIFT_KEY);
        localStorage.setItem(LOCAL_DEPOT_SHIFT_HISTORY_KEY, JSON.stringify(history.slice(0, 20)));
      } catch {
        // Ignore storage errors
      }
      return { activeShift, history };
    } catch {
      return { activeShift: localShift, history: localHistory };
    }
  },

  async openDepotShift({ openingFloatUsd = 0, cashierName = "", cashierEmail = "" } = {}) {
    const shift = {
      id: `DSH-${Date.now().toString().slice(-6)}`,
      opened_at: new Date().toISOString(),
      opening_float_usd: round2(Math.max(0, Number(openingFloatUsd || 0))),
      cashier_name: String(cashierName || cashierEmail || "Staff").trim(),
      cashier_email: String(cashierEmail || "").trim(),
      status: "open",
    };
    try {
      localStorage.setItem(LOCAL_DEPOT_SHIFT_KEY, JSON.stringify(shift));
      window.dispatchEvent(new Event("depot-shift-changed"));
    } catch {
      // Ignore storage errors
    }
    await adminApi.updateSetting("depot_active_shift", shift, cashierEmail).catch(() => {});
    recordAdminActivity(
      "shift.open",
      `[Sokleang Depot] Opened counter shift ${shift.id} (Float $${shift.opening_float_usd.toFixed(2)})`,
      cashierEmail,
    );
    return { data: shift, error: null };
  },

  async closeDepotShift({ shift, summary, countedUsd = 0, countedKhr = 0, notes = "", actorEmail = "" } = {}) {
    if (!shift) return { data: null, error: new Error("No open Depot shift") };
    const closedRecord = {
      ...shift,
      status: "closed",
      closed_at: new Date().toISOString(),
      closed_by: actorEmail || shift.cashier_email || "",
      expected_cash_usd: round2(Number(summary?.expectedCashInDrawerUsd || 0)),
      counted_usd: round2(Number(countedUsd || 0)),
      counted_khr: Math.round(Number(countedKhr || 0)),
      counted_total_usd: round2(Number(summary?.countedTotalUsd || 0)),
      variance_usd: round2(Number(summary?.varianceUsd || 0)),
      cash_collected_usd: round2(Number(summary?.cashCollectedUsd || 0)),
      bank_collected_usd: round2(Number(summary?.bankCollectedUsd || 0)),
      expenses_usd: round2(Number(summary?.deductedExpensesUsd || 0)),
      orders_count: Number(summary?.ordersCount || 0),
      notes: String(notes || "").trim(),
    };
    const nextHistory = [closedRecord, ...loadLocalDepotShiftHistory()].slice(0, 20);
    try {
      localStorage.removeItem(LOCAL_DEPOT_SHIFT_KEY);
      localStorage.setItem(LOCAL_DEPOT_SHIFT_HISTORY_KEY, JSON.stringify(nextHistory));
      window.dispatchEvent(new Event("depot-shift-changed"));
    } catch {
      // Ignore storage errors
    }
    await Promise.all([
      adminApi.updateSetting("depot_active_shift", null, actorEmail).catch(() => {}),
      adminApi.updateSetting("depot_shift_history", nextHistory, actorEmail).catch(() => {}),
    ]);
    recordAdminActivity(
      "shift.close",
      `[Sokleang Depot] Closed shift ${shift.id} (Expected $${closedRecord.expected_cash_usd.toFixed(2)}, Counted $${closedRecord.counted_total_usd.toFixed(2)})`,
      actorEmail,
    );
    return { data: closedRecord, history: nextHistory, error: null };
  },

  // ==========================================================================
  // CONSTRUCTION MATERIAL BUNDLES / KITS (ZERO NEW SQL TABLES)
  // ==========================================================================
  async fetchDepotBundles() {
    const local = loadLocalDepotBundles();
    try {
      const res = await adminApi.getSetting("depot_material_bundles").catch(() => ({ value: null }));
      const bundles =
        Array.isArray(res?.value) && res.value.length > 0 ? res.value : local;
      try {
        localStorage.setItem(LOCAL_DEPOT_BUNDLES_KEY, JSON.stringify(bundles));
      } catch {
        // Ignore storage errors
      }
      return bundles;
    } catch {
      return local;
    }
  },

  async saveDepotBundles(bundles = [], actorEmail = "") {
    const clean = Array.isArray(bundles) ? bundles.slice(0, 40) : [];
    try {
      localStorage.setItem(LOCAL_DEPOT_BUNDLES_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage errors
    }
    const res = await adminApi
      .updateSetting("depot_material_bundles", clean, actorEmail)
      .catch((err) => ({ success: false, error: err }));
    recordAdminActivity(
      "settings.update",
      `[Sokleang Depot] Updated material bundles (${clean.length} kit(s))`,
      actorEmail,
    );
    return { bundles: clean, synced: Boolean(res?.success), error: res?.error || null };
  },

  // ==========================================================================
  // DAMAGED / BROKEN STOCK WRITE-OFF (DEDUCTS STOCK + LOGS COST LOSS IN P&L)
  // ==========================================================================
  async recordMaterialDamageWriteOff({
    material,
    qtyDamaged = 0,
    reason = "",
    notes = "",
    expenseDate = "",
    actorEmail = "",
  } = {}) {
    const plan = computeDepotWriteOffPlan({
      material,
      qtyDamaged,
      reason,
      notes,
      expenseDate,
    });
    if (!plan.valid) {
      return { data: null, error: new Error("Invalid damaged quantity or material") };
    }
    try {
      // 1. Deduct damaged quantity from yard stock
      const { error: matErr } = await supabase
        .from("depot_materials")
        .update({ stock_qty: plan.nextStockQty })
        .eq("id", material.id);
      if (matErr) throw matErr;

      // 2. Log cost loss into depot_expenses so Net Profit P&L reflects damaged stock accurately
      if (plan.costLossUsd > 0) {
        await depotApi.addExpense({
          category: plan.expensePayload.category,
          amountUsd: plan.expensePayload.amount_usd,
          description: plan.expensePayload.description,
          expenseDate: plan.expensePayload.expense_date,
          actorEmail,
        });
      }

      depotApi.clearCache();
      recordAdminActivity(
        "product.stock",
        `[Depot Write-Off] ${material.name}: -${plan.deductedBaseQty} ${material.base_unit} (Cost loss $${plan.costLossUsd.toFixed(2)})`,
        actorEmail,
      );
      return { data: plan, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  // ==========================================================================
  // ANNUAL FREE-TIER ARCHIVER (PRUNE ARCHIVED SETTLED ORDERS > 1 YEAR)
  // ==========================================================================
  async pruneArchivedDepotOrders(orderIds = [], actorEmail = "") {
    const cleanIds = (orderIds || []).map((id) => String(id || "").trim()).filter(Boolean);
    if (!cleanIds.length) return { deletedCount: 0, error: null };
    try {
      let deletedCount = 0;
      for (let i = 0; i < cleanIds.length; i += 50) {
        const batch = cleanIds.slice(i, i + 50);
        await Promise.all([
          supabase.from("depot_payments").delete().in("order_id", batch),
          supabase.from("depot_deliveries").delete().in("order_id", batch),
        ]);
        const { error } = await supabase
          .from("depot_orders")
          .delete()
          .in("id", batch)
          .neq("status", "quoted");
        if (error) throw error;
        deletedCount += batch.length;
      }
      depotApi.clearCache();
      recordAdminActivity(
        "order.delete",
        `[Archive Maintenance] Pruned ${deletedCount} archived settled Depot invoice(s)`,
        actorEmail,
      );
      return { deletedCount, error: null };
    } catch (error) {
      return { deletedCount: 0, error };
    }
  },

  /**
   * Permanently purges ONLY voided Depot orders & cancelled Phone Bookings (status = 'voided').
   * Double-guarded by `.eq("status", "voided")` so active invoices & open debts can NEVER be touched.
   */
  async purgeVoidedDepotTrash(orderIds = [], actorEmail = "") {
    const cleanIds = (orderIds || []).map((id) => String(id || "").trim()).filter(Boolean);
    if (!cleanIds.length) return { deletedCount: 0, error: null };
    try {
      let deletedCount = 0;
      for (let i = 0; i < cleanIds.length; i += 50) {
        const batch = cleanIds.slice(i, i + 50);
        await Promise.all([
          supabase.from("depot_payments").delete().in("order_id", batch),
          supabase.from("depot_deliveries").delete().in("order_id", batch),
        ]);
        const { error } = await supabase
          .from("depot_orders")
          .delete()
          .in("id", batch)
          .eq("status", "voided");
        if (error) throw error;
        deletedCount += batch.length;
      }
      depotApi.clearCache();
      recordAdminActivity(
        "order.delete",
        `[Trash Cleaner] Purged ${deletedCount} voided Depot order(s) / cancelled booking(s)`,
        actorEmail,
      );
      return { deletedCount, error: null };
    } catch (error) {
      return { deletedCount: 0, error };
    }
  },

  // ==========================================================================
  // PHONE CALL / ADVANCE BOOKINGS (ការកក់ទំនិញតាមទូរស័ព្ទ — ZERO NEW SQL TABLES)
  // Stored in depot_orders with BK-... ID + doc_type='quotation' until converted.
  // ==========================================================================
  uploadBookingPhoto(file) {
    // Reuses product-images bucket with WebP compression (<100KB) for handwritten lists / Messenger screenshots
    return adminApi.uploadProductImage(file, "product-images");
  },

  async createBooking(bookingPayload, { actorEmail = "" } = {}) {
    try {
      const id = bookingPayload.id || generateDepotDocId("booking");
      const fulfillment = bookingPayload.fulfillment === "delivery" ? "delivery" : "pickup";
      const totalUsd = round2(bookingPayload.total_usd || 0);
      const depositUsd = Math.min(totalUsd, Math.max(0, round2(bookingPayload.deposit_usd || 0)));
      const meta = {
        stage: bookingPayload.stage || "pending",
        fulfillment,
        scheduledDate: String(bookingPayload.scheduled_date || "").slice(0, 10),
        scheduledTime: String(bookingPayload.scheduled_time || "").slice(0, 5),
        timeSlot: bookingPayload.time_slot || "anytime",
        depositUsd,
        depositMethod: bookingPayload.deposit_method === "bank" ? "bank" : "cash",
        packedIndexes: Array.isArray(bookingPayload.packed_indexes)
          ? bookingPayload.packed_indexes
          : [],
        driverName: String(bookingPayload.driver_name || "").trim(),
        bookedVia: bookingPayload.booked_via || "phone",
        referencePhotos: Array.isArray(bookingPayload.reference_photos)
          ? bookingPayload.reference_photos
          : [],
      };

      // Auto-save caller into depot_customers (name, phone, village/site) so admin never re-enters them
      const ensuredCaller = await depotApi.ensureDepotCustomer({
        customerId: bookingPayload.customer_id || null,
        name: bookingPayload.customer_name || "",
        phone: bookingPayload.customer_phone || "",
        siteLocation: bookingPayload.customer_location || bookingPayload.site_location || "",
        customerType: bookingPayload.price_tier === "contractor" ? "contractor" : "retail",
      });

      const row = {
        id,
        doc_type: "quotation",
        status: "quoted",
        customer_id: ensuredCaller.customerId || bookingPayload.customer_id || null,
        customer_name: bookingPayload.customer_name || "អតិថិជនកក់តាមទូរស័ព្ទ",
        customer_phone: bookingPayload.customer_phone || "",
        site_location:
          fulfillment === "delivery" ? bookingPayload.site_location || "" : "មកយកនៅដេប៉ូផ្ទាល់",
        price_tier: bookingPayload.price_tier || "retail",
        items: (bookingPayload.items || []).map((it) => ({
          ...it,
          qty_delivered: 0,
          base_qty_delivered: 0,
        })),
        subtotal_usd: round2(bookingPayload.subtotal_usd || 0),
        discount_usd: round2(bookingPayload.discount_usd || 0),
        delivery_fee_usd: fulfillment === "delivery" ? round2(bookingPayload.delivery_fee_usd || 0) : 0,
        total_usd: totalUsd,
        paid_usd: 0,
        payment_method: meta.depositMethod,
        delivery_status: fulfillment === "delivery" ? "pending" : "pickup",
        notes: composeDepotBookingNotes(bookingPayload.user_notes || bookingPayload.notes || "", meta),
        created_by: actorEmail || "",
      };

      const { data, error } = await supabase
        .from("depot_orders")
        .insert([row])
        .select()
        .single();
      if (error) throw error;

      if (memCache.orders) {
        memCache.orders = [data, ...memCache.orders];
      }
      recordAdminActivity(
        "order.create",
        `[Sokleang Depot Booking] Created ${data.id} for ${data.customer_name} ($${totalUsd.toFixed(2)})`,
        actorEmail,
      );
      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  async updateBooking(booking, patch = {}, actorEmail = "") {
    if (!booking?.id) return { data: null, error: new Error("Missing booking") };
    try {
      const prevMeta = extractDepotBookingMeta(booking);
      const nextFulfillment =
        patch.fulfillment !== undefined
          ? patch.fulfillment === "delivery"
            ? "delivery"
            : "pickup"
          : prevMeta.fulfillment;
      const nextTotal =
        patch.total_usd !== undefined ? round2(patch.total_usd) : round2(booking.total_usd || 0);
      const nextDeposit =
        patch.deposit_usd !== undefined
          ? Math.min(nextTotal, Math.max(0, round2(patch.deposit_usd)))
          : Math.min(nextTotal, prevMeta.depositUsd);

      const nextItemsForPack =
        patch.items !== undefined ? patch.items : Array.isArray(booking.items) ? booking.items : [];
      const rawPacked =
        patch.packed_indexes !== undefined ? patch.packed_indexes : prevMeta.packedIndexes;
      const reconciledPack =
        patch.items !== undefined || patch.packed_indexes !== undefined
          ? reconcileBookingPackingState(
              nextItemsForPack,
              rawPacked,
              patch.stage ?? prevMeta.stage,
            )
          : { packedIndexes: prevMeta.packedIndexes, stage: prevMeta.stage };

      const nextMeta = {
        ...prevMeta,
        stage: patch.stage ?? reconciledPack.stage,
        fulfillment: nextFulfillment,
        scheduledDate:
          patch.scheduled_date !== undefined
            ? String(patch.scheduled_date || "").slice(0, 10)
            : prevMeta.scheduledDate,
        scheduledTime:
          patch.scheduled_time !== undefined
            ? String(patch.scheduled_time || "").slice(0, 5)
            : prevMeta.scheduledTime,
        timeSlot: patch.time_slot ?? prevMeta.timeSlot,
        depositUsd: nextDeposit,
        depositMethod:
          patch.deposit_method !== undefined
            ? patch.deposit_method === "bank"
              ? "bank"
              : "cash"
            : prevMeta.depositMethod,
        packedIndexes: reconciledPack.packedIndexes,
        driverName:
          patch.driver_name !== undefined
            ? String(patch.driver_name || "").trim()
            : prevMeta.driverName,
        bookedVia: patch.booked_via ?? prevMeta.bookedVia,
        referencePhotos:
          patch.reference_photos !== undefined
            ? patch.reference_photos
            : prevMeta.referencePhotos || [],
      };

      const nextUserNotes =
        patch.user_notes !== undefined
          ? patch.user_notes
          : stripDepotBookingMeta(booking.notes || "");

      const dbUpdate = {
        notes: composeDepotBookingNotes(nextUserNotes, nextMeta),
        delivery_status: nextFulfillment === "delivery" ? "pending" : "pickup",
        payment_method: nextMeta.depositMethod,
      };
      if (patch.customer_id !== undefined) dbUpdate.customer_id = patch.customer_id || null;
      if (patch.customer_name !== undefined) {
        dbUpdate.customer_name = patch.customer_name || "អតិថិជនកក់តាមទូរស័ព្ទ";
      }
      if (patch.customer_phone !== undefined) dbUpdate.customer_phone = patch.customer_phone || "";
      if (patch.site_location !== undefined) {
        dbUpdate.site_location =
          nextFulfillment === "delivery"
            ? patch.site_location || ""
            : "មកយកនៅដេប៉ូផ្ទាល់";
      }
      if (patch.customer_name !== undefined || patch.customer_phone !== undefined || patch.site_location !== undefined) {
        const ensured = await depotApi.ensureDepotCustomer({
          customerId: patch.customer_id ?? booking.customer_id ?? null,
          name: patch.customer_name ?? booking.customer_name ?? "",
          phone: patch.customer_phone ?? booking.customer_phone ?? "",
          siteLocation: patch.customer_location ?? patch.site_location ?? booking.site_location ?? "",
          customerType: (patch.price_tier ?? booking.price_tier) === "contractor" ? "contractor" : "retail",
        });
        if (ensured.customerId) {
          dbUpdate.customer_id = ensured.customerId;
        }
      }
      if (patch.price_tier !== undefined) dbUpdate.price_tier = patch.price_tier;
      if (patch.items !== undefined) dbUpdate.items = patch.items;
      if (patch.subtotal_usd !== undefined) dbUpdate.subtotal_usd = round2(patch.subtotal_usd);
      if (patch.discount_usd !== undefined) dbUpdate.discount_usd = round2(patch.discount_usd);
      if (patch.delivery_fee_usd !== undefined) {
        dbUpdate.delivery_fee_usd =
          nextFulfillment === "delivery" ? round2(patch.delivery_fee_usd) : 0;
      }
      if (patch.total_usd !== undefined) dbUpdate.total_usd = nextTotal;

      const { data, error } = await supabase
        .from("depot_orders")
        .update(dbUpdate)
        .eq("id", booking.id)
        .select()
        .single();
      if (error) throw error;

      if (memCache.orders) {
        memCache.orders = memCache.orders.map((o) => (o.id === data.id ? data : o));
      }
      if (patch.items !== undefined || patch.stage !== undefined) {
        recordAdminActivity(
          "order.update",
          `[Sokleang Depot Booking] Updated ${data.id} (stage: ${nextMeta.stage})`,
          actorEmail,
        );
      }
      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  async cancelBooking(booking, actorEmail = "") {
    if (!booking?.id) return { data: null, error: new Error("Missing booking") };
    if (booking.doc_type === "invoice") {
      return { data: null, error: new Error("Booking already converted to invoice") };
    }
    try {
      const prevMeta = extractDepotBookingMeta(booking);
      const nextNotes = composeDepotBookingNotes(stripDepotBookingMeta(booking.notes || ""), {
        ...prevMeta,
        stage: "cancelled",
      });
      const { data, error } = await supabase
        .from("depot_orders")
        .update({ status: "voided", notes: nextNotes })
        .eq("id", booking.id)
        .select()
        .single();
      if (error) throw error;

      if (memCache.orders) {
        memCache.orders = memCache.orders.map((o) => (o.id === data.id ? data : o));
      }
      recordAdminActivity(
        "order.cancel",
        `[Sokleang Depot Booking] Cancelled ${booking.id} (${booking.customer_name || ""})`,
        actorEmail,
      );
      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },

  async convertBookingToInvoice(
    booking,
    { paidUsd = 0, paymentMethod = "cash", deliverImmediately = false, actorEmail = "" } = {},
  ) {
    if (!booking?.id) return { data: null, error: new Error("Missing booking") };
    if (booking.doc_type === "invoice") {
      return { data: booking, error: new Error("Already converted to Sales Invoice") };
    }
    const totalUsd = round2(Number(booking.total_usd || 0));
    const safePaid = Math.min(totalUsd, Math.max(0, round2(paidUsd)));
    const nextItems = (booking.items || []).map((it) => ({
      ...it,
      qty_delivered: deliverImmediately ? round2(it.qty_ordered) : 0,
      base_qty_delivered: deliverImmediately ? round2(it.base_qty_ordered) : 0,
    }));
    const prevMeta = extractDepotBookingMeta(booking);
    const nextNotes = composeDepotBookingNotes(stripDepotBookingMeta(booking.notes || ""), {
      ...prevMeta,
      stage: "converted",
    });
    const resolvedMethod =
      safePaid <= 0.009 && totalUsd > 0.009
        ? "credit"
        : paymentMethod === "bank"
          ? "bank"
          : "cash";

    try {
      const { data, error } = await supabase
        .from("depot_orders")
        .update({
          doc_type: "invoice",
          status:
            safePaid >= totalUsd - 0.009 && deliverImmediately ? "completed" : "confirmed",
          items: nextItems,
          paid_usd: safePaid,
          payment_method: resolvedMethod,
          delivery_status: deliverImmediately ? "pickup" : "pending",
          notes: nextNotes,
          created_at: new Date().toISOString(),
        })
        .eq("id", booking.id)
        .select()
        .single();
      if (error) throw error;

      if (safePaid > 0.009) {
        await supabase.from("depot_payments").insert([
          {
            order_id: data.id,
            customer_id: data.customer_id || null,
            customer_name: data.customer_name,
            amount_usd: safePaid,
            payment_method: resolvedMethod === "bank" ? "bank" : "cash",
            reference_note:
              safePaid >= totalUsd - 0.009
                ? "ទូទាត់ពេញ (បម្លែងពីការកក់ទំនិញ)"
                : "ប្រាក់កក់ / បង់ខ្លះ (បម្លែងពីការកក់ទំនិញ)",
            recorded_by: actorEmail || "",
          },
        ]);
      }

      // Deduct stock ONCE when the phone booking becomes an official confirmed Sales Invoice
      await Promise.all(
        nextItems
          .filter((it) => it.material_id && Number(it.base_qty_ordered) > 0)
          .map((it) => adjustMaterialStock(it.material_id, -Number(it.base_qty_ordered))),
      );

      depotApi.clearCache();
      recordAdminActivity(
        "pos.sale",
        `[Sokleang Depot Booking] Converted ${data.id} to Sales Invoice ($${totalUsd.toFixed(2)}, Paid $${safePaid.toFixed(2)})`,
        actorEmail,
      );
      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  },
};
