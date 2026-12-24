// src/services/syncEngine.js
// Free-tier optimized sync engine:
// 1. Hydrates catalog from IndexedDB in <15ms (zero network delay)
// 2. Uses incremental Delta Sync RPC (only downloads changed/deleted products) when available
// 3. Falls back cleanly to TTL-gated full sync if SQL migration hasn't been applied yet
// 4. Detects optional v2 product columns (cost_price, expiry_date, supplier_name) dynamically

import { supabase } from "../../../shared/services/supabase";
import { idbStorage } from "../../../shared/lib/indexedDb";

const META_LAST_SYNC = "products_last_synced_at";
const META_LAST_FULL = "products_last_full_at";
const META_SCHEMA_CAPS = "products_schema_caps";
const FULL_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes between fallback full refreshes
const DELTA_RPC_UNSUPPORTED_KEY = "sophea_delta_rpc_unsupported_v1";

function isDeltaRpcKnownUnsupported() {
  try {
    return typeof sessionStorage !== "undefined" && sessionStorage.getItem(DELTA_RPC_UNSUPPORTED_KEY) === "1";
  } catch {
    return false;
  }
}

function markDeltaRpcUnsupported() {
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(DELTA_RPC_UNSUPPORTED_KEY, "1");
    }
  } catch {
    // ignore storage restrictions
  }
}

const OPTIONAL_V2_COLUMNS = [
  "cost_price",
  "expiry_date",
  "supplier_name",
  "case_barcode",
  "case_pack_qty",
  "case_price",
];

let cachedSchemaCaps = null;

export function inferSchemaCapabilities(rows = []) {
  if (!Array.isArray(rows) || rows.length === 0) return cachedSchemaCaps;
  const sample = rows[0];
  const sizesIsArray =
    rows.some((r) => Array.isArray(r?.sizes)) || Boolean(cachedSchemaCaps?.sizes_is_array);
  const variantsIsArray =
    rows.some((r) => Array.isArray(r?.variants)) || Boolean(cachedSchemaCaps?.variants_is_array);

  const caps = {
    cost_price: Object.prototype.hasOwnProperty.call(sample, "cost_price"),
    expiry_date: Object.prototype.hasOwnProperty.call(sample, "expiry_date"),
    supplier_name: Object.prototype.hasOwnProperty.call(sample, "supplier_name"),
    case_barcode: Object.prototype.hasOwnProperty.call(sample, "case_barcode"),
    case_pack_qty: Object.prototype.hasOwnProperty.call(sample, "case_pack_qty"),
    case_price: Object.prototype.hasOwnProperty.call(sample, "case_price"),
    updated_at: Object.prototype.hasOwnProperty.call(sample, "updated_at"),
    sizes_is_array: sizesIsArray,
    variants_is_array: variantsIsArray,
  };
  cachedSchemaCaps = caps;
  idbStorage.setMeta(META_SCHEMA_CAPS, caps).catch(() => {});
  return caps;
}

export function markProductTagArraysSupported() {
  cachedSchemaCaps = {
    ...(cachedSchemaCaps || {}),
    sizes_is_array: true,
    variants_is_array: true,
  };
  idbStorage.setMeta(META_SCHEMA_CAPS, cachedSchemaCaps).catch(() => {});
  return cachedSchemaCaps;
}

export async function getSchemaCapabilities() {
  if (cachedSchemaCaps) return cachedSchemaCaps;
  const stored = await idbStorage.getMeta(META_SCHEMA_CAPS);
  if (stored) {
    cachedSchemaCaps = stored;
    return stored;
  }
  return {
    cost_price: false,
    expiry_date: false,
    supplier_name: false,
    case_barcode: false,
    case_pack_qty: false,
    case_price: false,
    updated_at: false,
  };
}

export function stripUnsupportedProductFields(payload, caps) {
  const clean = { ...payload };
  for (const col of OPTIONAL_V2_COLUMNS) {
    if (!caps?.[col]) {
      delete clean[col];
    }
  }
  return clean;
}

export async function loadLocalProductsSnapshot() {
  const [products, lastSyncedAt, caps] = await Promise.all([
    idbStorage.getAllProducts(),
    idbStorage.getMeta(META_LAST_SYNC),
    idbStorage.getMeta(META_SCHEMA_CAPS),
  ]);
  if (caps) cachedSchemaCaps = caps;
  return { products, lastSyncedAt };
}

export async function syncProductsFromServer({ forceFull = false } = {}) {
  const [lastSyncedAt, lastFullAt, localProducts] = await Promise.all([
    idbStorage.getMeta(META_LAST_SYNC),
    idbStorage.getMeta(META_LAST_FULL),
    idbStorage.getAllProducts(),
  ]);

  // 1. Try Delta Sync RPC if we already have a local snapshot and aren't forcing a full rebuild
  if (!forceFull && lastSyncedAt && localProducts.length > 0) {
    let deltaData = null;
    let deltaErr = null;
    if (!isDeltaRpcKnownUnsupported()) {
      const res = await supabase.rpc("get_products_delta", { p_since: lastSyncedAt });
      deltaData = res.data;
      deltaErr = res.error;
      if (
        deltaErr &&
        (deltaErr.code === "PGRST202" ||
          deltaErr.code === "42883" ||
          String(deltaErr.message || "").toLowerCase().includes("could not find the function"))
      ) {
        markDeltaRpcUnsupported();
      }
    }

    if (!deltaErr && deltaData) {
      const changed = Array.isArray(deltaData.upserted) ? deltaData.upserted : [];
      const deletedIds = Array.isArray(deltaData.deleted_ids)
        ? deltaData.deleted_ids
        : [];
      const serverTime = deltaData.server_time || new Date().toISOString();

      if (changed.length > 0) {
        inferSchemaCapabilities(changed);
        await idbStorage.upsertProducts(changed);
      }
      if (deletedIds.length > 0) {
        await idbStorage.deleteProductsByIds(deletedIds);
      }
      await idbStorage.setMeta(META_LAST_SYNC, serverTime);

      const merged = await idbStorage.getAllProducts();
      return {
        data: merged,
        mode: "delta",
        changedCount: changed.length + deletedIds.length,
        error: null,
      };
    }

    // If RPC is not installed yet, respect 10-min TTL to save Supabase Free Tier egress
    if (lastFullAt && Date.now() - Number(lastFullAt) < FULL_CACHE_TTL_MS) {
      return {
        data: localProducts,
        mode: "cache",
        changedCount: 0,
        error: null,
      };
    }
  }

  // 2. Full catalog fetch (paginated in 1000-row chunks so Supabase 1000-row default limit never truncates large catalogs!)
  const pageSize = 1000;
  let allRows = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from("products")
      .select("*")
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) {
      return { data: localProducts, mode: "offline-fallback", error };
    }

    const batch = data || [];
    allRows = allRows.concat(batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }

  inferSchemaCapabilities(allRows);
  await idbStorage.replaceAllProducts(allRows);
  const nowIso = new Date().toISOString();
  await Promise.all([
    idbStorage.setMeta(META_LAST_SYNC, nowIso),
    idbStorage.setMeta(META_LAST_FULL, Date.now()),
  ]);

  return {
    data: allRows,
    mode: "full",
    changedCount: allRows.length,
    error: null,
  };
}

export async function clearLocalCatalogCache() {
  cachedSchemaCaps = null;
  await Promise.all([
    idbStorage.clearProducts(),
    idbStorage.setMeta(META_LAST_SYNC, null),
    idbStorage.setMeta(META_LAST_FULL, null),
  ]);
}
