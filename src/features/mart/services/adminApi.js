// src/services/adminApi.js
import { supabase } from "../../../shared/services/supabase";
import { idbStorage } from "../../../shared/lib/indexedDb";
import {
  syncProductsFromServer,
  loadLocalProductsSnapshot,
  getSchemaCapabilities,
  inferSchemaCapabilities,
  markProductTagArraysSupported,
  stripUnsupportedProductFields,
  clearLocalCatalogCache,
} from "./syncEngine";
import { formatProductPayloadForDb } from "../utils/product";
import { validateImageFile, recordAdminActivity } from "../../../shared/utils/security";

const cache = {
  products: { data: null, timestamp: 0 },
  settings: new Map(),
};

const CACHE_TTL = 5 * 60 * 1000;
let jsonSettingSupported = true;

function notifyProductsChanged() {
  try {
    window.dispatchEvent(new Event("admin-products-changed"));
  } catch {
    // Ignore event errors
  }
}

function notifyOfflineQueueChanged() {
  try {
    window.dispatchEvent(new Event("pos-offline-queue-changed"));
  } catch {
    // Ignore event errors
  }
}

export function extractStorageFileName(url, bucketName = "product-images") {
  if (!url || typeof url !== "string") return null;
  const marker = `/storage/v1/object/public/${bucketName}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(url.slice(idx + marker.length).split("?")[0]);
}

export const IMAGE_COMPRESSION_PRESETS = {
  // Catalog thumbnails (Mart products + Depot materials): ~20-55 KB WebP -> 1,000 items ~= 35 MB on Free Tier
  catalog: { maxSize: 560, quality: 0.72, maxBytes: 75 * 1024 },
  // Credit proof documents (old paper book, ID card, thumbprint paper): crisp handwriting in ~65-125 KB
  proof: { maxSize: 920, quality: 0.74, maxBytes: 135 * 1024 },
  // Static bank QR photos: sharp scannable modules in <95 KB
  qr: { maxSize: 640, quality: 0.85, maxBytes: 95 * 1024 },
};

export function resolveImageCompressionOptions(maxSizeOrOptions = 560, quality = 0.72) {
  if (maxSizeOrOptions && typeof maxSizeOrOptions === "object") {
    const preset = IMAGE_COMPRESSION_PRESETS[maxSizeOrOptions.preset] || IMAGE_COMPRESSION_PRESETS.catalog;
    return {
      maxSize: Number(maxSizeOrOptions.maxSize || preset.maxSize),
      quality: Number(maxSizeOrOptions.quality || preset.quality),
      maxBytes: Number(maxSizeOrOptions.maxBytes || preset.maxBytes),
    };
  }
  return {
    maxSize: Number(maxSizeOrOptions || 560),
    quality: Number(quality || 0.72),
    maxBytes: 75 * 1024,
  };
}

function encodeCanvasSafe(canvas, targetQuality) {
  return new Promise((resolve) => {
    canvas.toBlob(
      (webpBlob) => {
        if (webpBlob && webpBlob.type === "image/webp") {
          return resolve({ blob: webpBlob, mime: "image/webp", ext: "webp" });
        }
        // Older iOS Safari silently falls back from WebP to huge PNG — force compact JPEG instead!
        canvas.toBlob(
          (jpgBlob) => {
            if (jpgBlob) return resolve({ blob: jpgBlob, mime: "image/jpeg", ext: "jpg" });
            resolve(webpBlob ? { blob: webpBlob, mime: webpBlob.type || "image/png", ext: "png" } : null);
          },
          "image/jpeg",
          Math.min(0.84, targetQuality),
        );
      },
      "image/webp",
      targetQuality,
    );
  });
}

export async function compressImage(file, maxSizeOrOptions = 560, quality = 0.72) {
  if (!file || !file.type?.startsWith("image/")) return file;
  const opts = resolveImageCompressionOptions(maxSizeOrOptions, quality);
  if (file.type === "image/webp" && file.size <= Math.min(45 * 1024, opts.maxBytes)) return file;

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.src = objectUrl;

    img.onload = async () => {
      URL.revokeObjectURL(objectUrl);
      try {
        const canvas = document.createElement("canvas");
        const longestSide = Math.max(img.width, img.height) || 1;
        const scale = Math.min(1, opts.maxSize / longestSide);
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));

        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        let encoded = await encodeCanvasSafe(canvas, opts.quality);
        // 2nd adaptive pass if photo is dense & still above Free-Tier KB budget
        if (encoded?.blob && encoded.blob.size > opts.maxBytes) {
          const lowerQ = Math.max(0.5, Math.round((opts.quality - 0.16) * 100) / 100);
          const second = await encodeCanvasSafe(canvas, lowerQ);
          if (second?.blob && second.blob.size < encoded.blob.size) {
            encoded = second;
          }
        }
        if (!encoded?.blob) return resolve(file);
        const cleanName = `${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${encoded.ext}`;
        resolve(new File([encoded.blob], cleanName, { type: encoded.mime }));
      } catch {
        resolve(file);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
  });
}

function isMissingColumnError(error) {
  const msg = String(error?.message || "").toLowerCase();
  return (
    error?.code === "PGRST204" ||
    error?.code === "42703" ||
    msg.includes("could not find") ||
    msg.includes("column")
  );
}

function isMalformedArrayError(error) {
  const msg = String(error?.message || "").toLowerCase();
  return (
    error?.code === "22P02" ||
    msg.includes("malformed array literal") ||
    msg.includes("array value must start with")
  );
}

function isMissingRpcError(error) {
  if (!error) return false;
  const msg = String(error?.message || "").toLowerCase();
  return (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    msg.includes("could not find the function")
  );
}

async function executePosSaleOnline({ orderPayload, orderItemsPayload }) {
  const rpcItems = orderItemsPayload.map((i) => ({
    product_id: i.product_id,
    product_name: i.product_name,
    quantity: i.quantity,
    price: i.price,
    pack_qty: Number(i.pack_qty || 1),
  }));

  const rpcPayload = {
    p_order_id: orderPayload.id,
    p_payment_method: orderPayload.payment_method,
    p_total_usd: orderPayload.total_usd,
    p_total_items: orderPayload.total_items,
    p_items: rpcItems,
    p_discount_usd: Number(orderPayload.discount_usd || 0),
    p_status: orderPayload.status || "completed",
  };

  let { data: rpcData, error: rpcError } = await supabase.rpc(
    "complete_pos_sale",
    rpcPayload,
  );

  // Backwards compatibility if user still has v3.0 6-arg RPC
  if (rpcError && isMissingRpcError(rpcError)) {
    const { p_status: _st, ...v3Payload } = rpcPayload;
    const retryV3 = await supabase.rpc("complete_pos_sale", v3Payload);
    rpcData = retryV3.data;
    rpcError = retryV3.error;
  }

  // Backwards compatibility if user still has v2.0 5-arg RPC
  if (rpcError && isMissingRpcError(rpcError)) {
    const { p_status: _st, p_discount_usd: _d, ...baseRpcPayload } = rpcPayload;
    const retryV2 = await supabase.rpc("complete_pos_sale", baseRpcPayload);
    rpcData = retryV2.data;
    rpcError = retryV2.error;
  }

  const rpcMissing = isMissingRpcError(rpcError);

  if (!rpcError) {
    return { data: rpcData, error: null, via: "rpc" };
  }
  if (!rpcMissing) {
    return { data: null, error: rpcError, via: "rpc" };
  }

  // Fallback for base schema without RPC (also strip optional columns cleanly)
  const cleanOrderItems = orderItemsPayload.map(
    ({ pack_qty: _pq, ...dbItem }) => dbItem,
  );

  let { error: orderErr } = await supabase.from("Orders").insert([orderPayload]);
  if (orderErr && isMissingColumnError(orderErr)) {
    const { discount_usd: _disc, ...coreOrder } = orderPayload;
    const retryInsert = await supabase.from("Orders").insert([coreOrder]);
    orderErr = retryInsert.error;
  }
  if (orderErr) return { data: null, error: orderErr, via: "fallback" };

  const { error: itemsErr } = await supabase
    .from("order_items")
    .insert(cleanOrderItems);
  if (itemsErr) return { data: null, error: itemsErr, via: "fallback" };

  await Promise.all(
    orderItemsPayload.map(async (item) => {
      if (!item.product_id) return;
      const { data: liveProd } = await supabase
        .from("products")
        .select("stock")
        .eq("id", item.product_id)
        .maybeSingle();

      if (!liveProd) return;
      const units = Number(item.quantity || 0) * Math.max(1, Number(item.pack_qty || 1));
      const nextStock = Math.max(0, Number(liveProd.stock || 0) - units);
      await supabase
        .from("products")
        .update({ stock: nextStock })
        .eq("id", item.product_id);
    }),
  );

  return { data: orderPayload, error: null, via: "fallback" };
}

function isDuplicateKeyError(error) {
  if (!error) return false;
  const msg = String(error?.message || "").toLowerCase();
  return error.code === "23505" || msg.includes("duplicate key");
}

async function ensurePosCreditRecord(orderId, creditPayload) {
  if (!creditPayload?.customerName || !orderId) return { error: null };
  try {
    const { data: existing } = await supabase
      .from("customer_credits")
      .select("id")
      .ilike("items_desc", `%[${orderId}]%`)
      .limit(1);
    if (Array.isArray(existing) && existing.length > 0) {
      return { error: null, alreadyExists: true };
    }
    const { error } = await supabase.from("customer_credits").insert([
      {
        customer_name: String(creditPayload.customerName || "").trim(),
        items_desc: String(creditPayload.itemsDesc || "").trim(),
        total_usd: Math.round(Math.max(0, Number(creditPayload.totalUsd || 0)) * 100) / 100,
        due_date: creditPayload.dueDate || null,
        status: "Unpaid",
        image_url: null,
      },
    ]);
    return { error: error || null };
  } catch (err) {
    return { error: err };
  }
}

export const adminApi = {
  clearCache: () => {
    cache.products = { data: null, timestamp: 0 };
    cache.settings.clear();
    clearLocalCatalogCache().catch(() => {});
  },

  syncRealtimeProduct: (eventType, newRow, oldRow) => {
    if (!Array.isArray(cache.products.data)) return;
    if (eventType === "INSERT" && newRow) {
      const exists = cache.products.data.some((p) => p.id === newRow.id);
      cache.products = {
        data: exists
          ? cache.products.data.map((p) =>
              p.id === newRow.id ? { ...p, ...newRow } : p,
            )
          : [...cache.products.data, newRow].sort((a, b) => a.id - b.id),
        timestamp: Date.now(),
      };
    } else if (eventType === "UPDATE" && newRow) {
      cache.products = {
        data: cache.products.data.map((p) =>
          p.id === newRow.id ? { ...p, ...newRow } : p,
        ),
        timestamp: Date.now(),
      };
    } else if (eventType === "DELETE" && oldRow?.id !== undefined) {
      cache.products = {
        data: cache.products.data.filter((p) => p.id !== oldRow.id),
        timestamp: Date.now(),
      };
    }
  },

  getCachedProducts: () => cache.products.data,

  loadLocalSnapshot: () => loadLocalProductsSnapshot(),

  getSchemaCapabilities: () => getSchemaCapabilities(),

  // ==========================================
  // PRODUCTS API (IndexedDB + Delta Sync)
  // ==========================================
  fetchProducts: async (forceFull = false) => {
    const res = await syncProductsFromServer({ forceFull });
    if (Array.isArray(res.data)) {
      cache.products = { data: res.data, timestamp: Date.now() };
    }
    return res;
  },

  addProduct: async (productData, actorEmail = "") => {
    try {
      let caps = await getSchemaCapabilities();
      if (Array.isArray(cache.products.data) && cache.products.data.length > 0) {
        caps = inferSchemaCapabilities(cache.products.data) || caps;
      }
      let payload = formatProductPayloadForDb(
        stripUnsupportedProductFields(productData, caps),
        caps,
      );

      let { data, error } = await supabase
        .from("products")
        .insert([payload])
        .select();

      // Auto-convert sizes/variants to Postgres text[] array when schema uses array columns
      if (error && isMalformedArrayError(error)) {
        caps = markProductTagArraysSupported();
        const arrayPayload = formatProductPayloadForDb(
          stripUnsupportedProductFields(productData, caps),
          caps,
          true,
        );
        const retryArr = await supabase.from("products").insert([arrayPayload]).select();
        data = retryArr.data;
        error = retryArr.error;
      }

      // Safety retry if DB lacks optional v2 columns
      if (error && isMissingColumnError(error)) {
        const corePayload = formatProductPayloadForDb(
          stripUnsupportedProductFields(productData, {}),
          caps,
        );
        const retry = await supabase.from("products").insert([corePayload]).select();
        data = retry.data;
        error = retry.error;
        if (error && isMalformedArrayError(error)) {
          caps = markProductTagArraysSupported();
          const retryCoreArr = await supabase
            .from("products")
            .insert([formatProductPayloadForDb(stripUnsupportedProductFields(productData, {}), caps, true)])
            .select();
          data = retryCoreArr.data;
          error = retryCoreArr.error;
        }
      }

      if (error) throw error;

      if (data?.[0]) {
        await idbStorage.upsertProducts([data[0]]);
        if (cache.products.data) {
          cache.products = {
            data: [...cache.products.data, data[0]].sort((a, b) => a.id - b.id),
            timestamp: Date.now(),
          };
        }
      }

      recordAdminActivity(
        "product.create",
        `Added "${productData.name}" ($${Number(productData.price || 0).toFixed(2)}, stock ${productData.stock ?? 0})`,
        actorEmail,
      );
      notifyProductsChanged();
      return { data, error: null };
    } catch (error) {
      console.error("API Error (addProduct):", error.message);
      return { data: null, error };
    }
  },

  updateProduct: async (id, productData, actorEmail = "") => {
    try {
      const prevCachedProduct = Array.isArray(cache.products.data)
        ? cache.products.data.find((p) => p.id === id)
        : null;
      const previousImageUrl = prevCachedProduct?.image || "";
      let caps = await getSchemaCapabilities();
      if (Array.isArray(cache.products.data) && cache.products.data.length > 0) {
        caps = inferSchemaCapabilities(cache.products.data) || caps;
      }
      let payload = formatProductPayloadForDb(
        stripUnsupportedProductFields(productData, caps),
        caps,
      );

      let { data, error } = await supabase
        .from("products")
        .update(payload)
        .eq("id", id)
        .select();

      // Auto-convert sizes/variants to Postgres text[] array when schema uses array columns
      if (error && isMalformedArrayError(error)) {
        caps = markProductTagArraysSupported();
        const arrayPayload = formatProductPayloadForDb(
          stripUnsupportedProductFields(productData, caps),
          caps,
          true,
        );
        const retryArr = await supabase
          .from("products")
          .update(arrayPayload)
          .eq("id", id)
          .select();
        data = retryArr.data;
        error = retryArr.error;
      }

      if (error && isMissingColumnError(error)) {
        const corePayload = formatProductPayloadForDb(
          stripUnsupportedProductFields(productData, {}),
          caps,
        );
        const retry = await supabase
          .from("products")
          .update(corePayload)
          .eq("id", id)
          .select();
        data = retry.data;
        error = retry.error;
        if (error && isMalformedArrayError(error)) {
          caps = markProductTagArraysSupported();
          const retryCoreArr = await supabase
            .from("products")
            .update(formatProductPayloadForDb(stripUnsupportedProductFields(productData, {}), caps, true))
            .eq("id", id)
            .select();
          data = retryCoreArr.data;
          error = retryCoreArr.error;
        }
      }

      if (error) throw error;

      if (data?.[0]) {
        await idbStorage.upsertProducts([data[0]]);
        if (cache.products.data) {
          cache.products = {
            data: cache.products.data.map((p) => (p.id === id ? data[0] : p)),
            timestamp: Date.now(),
          };
        }
        // Automatically reclaim old replaced Storage photo so Supabase Free Tier never bloats
        const nextImageUrl = data[0].image || "";
        if (previousImageUrl && previousImageUrl !== nextImageUrl) {
          const oldPath = extractStorageFileName(previousImageUrl, "product-images");
          const stillShared =
            Boolean(oldPath) &&
            Array.isArray(cache.products.data) &&
            cache.products.data.some((p) => p.id !== id && p.image === previousImageUrl);
          if (oldPath && !stillShared) {
            supabase.storage.from("product-images").remove([oldPath]).catch(() => {});
          }
        }
      }

      recordAdminActivity(
        "product.update",
        `Updated #${id} "${data?.[0]?.name || productData.name || "Product"}"`,
        actorEmail,
      );
      notifyProductsChanged();
      return { data, error: null };
    } catch (error) {
      console.error("API Error (updateProduct):", error.message);
      return { data: null, error };
    }
  },

  deleteProduct: async (id, productName = "", imageUrl = "", actorEmail = "") => {
    try {
      const { error } = await supabase.from("products").delete().eq("id", id);
      if (error) throw error;

      await idbStorage.deleteProductsByIds([id]);
      const remainingProducts = Array.isArray(cache.products.data)
        ? cache.products.data.filter((p) => p.id !== id)
        : null;
      if (remainingProducts) {
        cache.products = {
          data: remainingProducts,
          timestamp: Date.now(),
        };
      }

      const filePath = extractStorageFileName(imageUrl, "product-images");
      const imageStillShared =
        Boolean(filePath) &&
        Array.isArray(remainingProducts) &&
        remainingProducts.some((p) => p.image === imageUrl);
      if (filePath && !imageStillShared) {
        supabase.storage.from("product-images").remove([filePath]).catch(() => {});
      }

      recordAdminActivity(
        "product.delete",
        `Deleted #${id} "${productName || "Product"}"`,
        actorEmail,
      );
      notifyProductsChanged();
      return { success: true, error: null };
    } catch (error) {
      console.error("API Error (deleteProduct):", error.message);
      return { success: false, error };
    }
  },

  toggleStock: async (id, currentStockStatus, productName = "", actorEmail = "") => {
    try {
      const newStatus = !currentStockStatus;
      const { data, error } = await supabase
        .from("products")
        .update({ in_stock: newStatus })
        .eq("id", id)
        .select();

      if (error) throw error;

      if (data?.[0]) await idbStorage.upsertProducts([data[0]]);
      if (cache.products.data) {
        cache.products = {
          data: cache.products.data.map((p) =>
            p.id === id ? { ...p, ...(data?.[0] || {}), in_stock: newStatus } : p,
          ),
          timestamp: Date.now(),
        };
      }

      recordAdminActivity(
        "product.visibility",
        `Set "${productName || `#${id}`}" to ${newStatus ? "Visible" : "Hidden"}`,
        actorEmail,
      );
      notifyProductsChanged();
      return { newStatus, error: null };
    } catch (error) {
      console.error("API Error (toggleStock):", error.message);
      return { newStatus: null, error };
    }
  },

  quickAdjustStock: async (id, nextStock, productName = "", actorEmail = "") => {
    try {
      const safeStock = Math.max(0, parseInt(nextStock, 10) || 0);
      const { data, error } = await supabase
        .from("products")
        .update({ stock: safeStock, in_stock: safeStock > 0 })
        .eq("id", id)
        .select();

      if (error) throw error;

      if (data?.[0]) {
        await idbStorage.upsertProducts([data[0]]);
        if (cache.products.data) {
          cache.products = {
            data: cache.products.data.map((p) => (p.id === id ? data[0] : p)),
            timestamp: Date.now(),
          };
        }
        // Automatically reclaim old replaced Storage photo so Supabase Free Tier never bloats
        const nextImageUrl = data[0].image || "";
        if (previousImageUrl && previousImageUrl !== nextImageUrl) {
          const oldPath = extractStorageFileName(previousImageUrl, "product-images");
          const stillShared =
            Boolean(oldPath) &&
            Array.isArray(cache.products.data) &&
            cache.products.data.some((p) => p.id !== id && p.image === previousImageUrl);
          if (oldPath && !stillShared) {
            supabase.storage.from("product-images").remove([oldPath]).catch(() => {});
          }
        }
      }

      recordAdminActivity(
        "product.stock",
        `Stock of "${productName || `#${id}`}" -> ${safeStock}`,
        actorEmail,
      );
      notifyProductsChanged();
      return { data: data?.[0] || null, error: null };
    } catch (error) {
      console.error("API Error (quickAdjustStock):", error.message);
      return { data: null, error };
    }
  },

  quickUpdatePrice: async (id, nextPrice, productName = "", actorEmail = "") => {
    try {
      const safePrice = Math.max(
        0,
        Math.round((parseFloat(nextPrice) || 0) * 100) / 100,
      );
      const { data, error } = await supabase
        .from("products")
        .update({ price: safePrice })
        .eq("id", id)
        .select();

      if (error) throw error;

      if (data?.[0]) {
        await idbStorage.upsertProducts([data[0]]);
        if (cache.products.data) {
          cache.products = {
            data: cache.products.data.map((p) => (p.id === id ? data[0] : p)),
            timestamp: Date.now(),
          };
        }
        // Automatically reclaim old replaced Storage photo so Supabase Free Tier never bloats
        const nextImageUrl = data[0].image || "";
        if (previousImageUrl && previousImageUrl !== nextImageUrl) {
          const oldPath = extractStorageFileName(previousImageUrl, "product-images");
          const stillShared =
            Boolean(oldPath) &&
            Array.isArray(cache.products.data) &&
            cache.products.data.some((p) => p.id !== id && p.image === previousImageUrl);
          if (oldPath && !stillShared) {
            supabase.storage.from("product-images").remove([oldPath]).catch(() => {});
          }
        }
      }

      recordAdminActivity(
        "product.price",
        `Price of "${productName || `#${id}`}" -> $${safePrice.toFixed(2)}`,
        actorEmail,
      );
      notifyProductsChanged();
      return { data: data?.[0] || null, error: null };
    } catch (error) {
      console.error("API Error (quickUpdatePrice):", error.message);
      return { data: null, error };
    }
  },

  bulkUpdateProducts: async (ids = [], patch = {}, actorEmail = "") => {
    try {
      if (!ids.length) return { success: true, error: null };

      const { data, error } = await supabase
        .from("products")
        .update(patch)
        .in("id", ids)
        .select();

      if (error) throw error;

      if (Array.isArray(data) && data.length > 0) {
        await idbStorage.upsertProducts(data);
        if (cache.products.data) {
          const updatedMap = new Map(data.map((item) => [item.id, item]));
          cache.products = {
            data: cache.products.data.map((p) => updatedMap.get(p.id) || p),
            timestamp: Date.now(),
          };
        }
      }

      recordAdminActivity(
        "product.bulk_update",
        `Bulk updated ${ids.length} products (${Object.keys(patch).join(", ")})`,
        actorEmail,
      );
      notifyProductsChanged();
      return { data, error: null };
    } catch (error) {
      console.error("API Error (bulkUpdateProducts):", error.message);
      return { data: null, error };
    }
  },

  // ==========================================
  // POS ATOMIC SALE + OFFLINE QUEUE
  // ==========================================
  completePosSale: async ({
    orderPayload,
    orderItemsPayload,
    creditPayload = null,
    actorEmail = "",
  }) => {
    const applyLocalStockDeduction = async () => {
      const currentList =
        cache.products.data || (await idbStorage.getAllProducts()) || [];
      const qtyByProductId = new Map();
      for (const item of orderItemsPayload) {
        if (!item.product_id) continue;
        const units = Number(item.quantity || 0) * Math.max(1, Number(item.pack_qty || 1));
        qtyByProductId.set(
          item.product_id,
          (qtyByProductId.get(item.product_id) || 0) + units,
        );
      }
      const changed = [];
      const nextList = currentList.map((p) => {
        const bought = qtyByProductId.get(p.id);
        if (!bought) return p;
        const updated = {
          ...p,
          stock: Math.max(0, Number(p.stock || 0) - bought),
        };
        changed.push(updated);
        return updated;
      });
      if (changed.length > 0) {
        await idbStorage.upsertProducts(changed);
      }
      cache.products = { data: nextList, timestamp: Date.now() };
      notifyProductsChanged();
    };

    const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (isOffline) {
      await idbStorage.enqueueSale({
        id: orderPayload.id,
        queuedAt: Date.now(),
        orderPayload,
        orderItemsPayload,
        creditPayload,
      });
      await applyLocalStockDeduction();
      notifyOfflineQueueChanged();
      recordAdminActivity(
        "pos.queued_offline",
        `Queued offline POS ${orderPayload.id} ($${Number(orderPayload.total_usd || 0).toFixed(2)})`,
        actorEmail,
      );
      return { data: orderPayload, queuedOffline: true, creditError: null, error: null };
    }

    try {
      const res = await executePosSaleOnline({ orderPayload, orderItemsPayload });
      if (res.error) {
        const msg = String(res.error.message || "").toLowerCase();
        const looksLikeNetwork =
          msg.includes("failed to fetch") ||
          msg.includes("network") ||
          msg.includes("timeout");
        if (looksLikeNetwork) {
          await idbStorage.enqueueSale({
            id: orderPayload.id,
            queuedAt: Date.now(),
            orderPayload,
            orderItemsPayload,
            creditPayload,
          });
          await applyLocalStockDeduction();
          notifyOfflineQueueChanged();
          return { data: orderPayload, queuedOffline: true, creditError: null, error: null };
        }
        throw res.error;
      }

      let creditError = null;
      if (creditPayload) {
        const credRes = await ensurePosCreditRecord(orderPayload.id, creditPayload);
        creditError = credRes.error || null;
      }

      await applyLocalStockDeduction();
      recordAdminActivity(
        "pos.sale",
        `POS ${orderPayload.id} ($${Number(orderPayload.total_usd || 0).toFixed(2)})`,
        actorEmail,
      );
      return { data: res.data, queuedOffline: false, creditError, error: null };
    } catch (error) {
      console.error("API Error (completePosSale):", error.message);
      return { data: null, queuedOffline: false, creditError: null, error };
    }
  },

  getOfflineQueue: () => idbStorage.getQueuedSales(),

  flushOfflineQueue: async (actorEmail = "") => {
    const queued = await idbStorage.getQueuedSales();
    if (!queued.length) return { synced: 0, remaining: 0 };

    let synced = 0;
    for (const sale of queued) {
      const { error } = await executePosSaleOnline({
        orderPayload: sale.orderPayload,
        orderItemsPayload: sale.orderItemsPayload,
      });
      if (!error || isDuplicateKeyError(error)) {
        if (sale.creditPayload) {
          await ensurePosCreditRecord(sale.orderPayload?.id || sale.id, sale.creditPayload);
        }
        await idbStorage.removeQueuedSale(sale.id);
        synced += 1;
      } else {
        break; // Stop on first network/server error to preserve order
      }
    }

    if (synced > 0) {
      recordAdminActivity(
        "pos.sync_offline",
        `Synced ${synced} offline POS receipt(s)`,
        actorEmail,
      );
    }
    notifyOfflineQueueChanged();
    const remaining = (await idbStorage.getQueuedSales()).length;
    return { synced, remaining };
  },

  receiveStockDelivery: async ({
    product,
    addedUnits = 0,
    nextCostPrice = null,
    nextExpiryDate = null,
    nextSupplierName = null,
    logExpense = false,
    invoiceAmountUsd = 0,
    invoiceTitle = "",
    actorEmail = "",
  }) => {
    if (!product?.id || addedUnits <= 0) {
      return { data: null, error: new Error("Invalid product or quantity") };
    }
    try {
      const { data: liveProd } = await supabase
        .from("products")
        .select("*")
        .eq("id", product.id)
        .maybeSingle();

      const baseStock = Number(liveProd?.stock ?? product.stock ?? 0);
      const nextStock = Math.max(0, baseStock + Math.round(addedUnits));
      const caps = await getSchemaCapabilities();

      const rawPatch = {
        stock: nextStock,
        in_stock: true,
        ...(nextCostPrice !== null && nextCostPrice !== ""
          ? { cost_price: Math.max(0, Number(nextCostPrice) || 0) }
          : {}),
        ...(nextExpiryDate ? { expiry_date: nextExpiryDate } : {}),
        ...(nextSupplierName ? { supplier_name: nextSupplierName.trim() } : {}),
      };
      const patch = stripUnsupportedProductFields(rawPatch, caps);

      const { data, error } = await supabase
        .from("products")
        .update(patch)
        .eq("id", product.id)
        .select();

      if (error) throw error;

      if (data?.[0]) {
        await idbStorage.upsertProducts([data[0]]);
        if (cache.products.data) {
          cache.products = {
            data: cache.products.data.map((p) => (p.id === product.id ? data[0] : p)),
            timestamp: Date.now(),
          };
        }
      }

      if (logExpense && Number(invoiceAmountUsd) > 0) {
        try {
          await supabase.from("store_expenses").insert([
            {
              title: invoiceTitle || `Restock: ${product.name} (+${addedUnits})`,
              category: "restock",
              amount_usd: Math.round(Number(invoiceAmountUsd) * 100) / 100,
              notes: nextSupplierName
                ? `Supplier: ${nextSupplierName}`
                : undefined,
            },
          ]);
        } catch {
          // Ignore if store_expenses table hasn't been migrated yet
        }
      }

      recordAdminActivity(
        "product.stock",
        `Received +${addedUnits} "${product.name}" (Stock: ${baseStock} → ${nextStock})`,
        actorEmail,
      );
      notifyProductsChanged();
      return { data: data?.[0] || null, nextStock, error: null };
    } catch (error) {
      console.error("API Error (receiveStockDelivery):", error.message);
      return { data: null, error };
    }
  },

  applyStocktakeBatch: async ({
    adjustments = [],
    logShrinkage = false,
    actorEmail = "",
  }) => {
    if (!adjustments.length) {
      return { data: { updated_count: 0, shrinkage_loss_usd: 0 }, error: null };
    }
    try {
      const rpcPayload = adjustments.map((a) => ({
        product_id: a.product_id,
        counted_stock: Math.max(0, parseInt(a.counted_stock, 10) || 0),
        reason: a.reason || "adjustment",
      }));

      const { data: rpcData, error: rpcError } = await supabase.rpc(
        "record_stocktake_batch",
        {
          p_adjustments: rpcPayload,
          p_log_shrinkage: Boolean(logShrinkage),
        },
      );

      let updatedCount = 0;
      let shrinkageLossUsd = 0;

      if (!rpcError && rpcData) {
        updatedCount = Number(rpcData.updated_count || 0);
        shrinkageLossUsd = Number(rpcData.shrinkage_loss_usd || 0);
      } else if (isMissingRpcError(rpcError)) {
        for (const item of adjustments) {
          const nextStock = Math.max(0, parseInt(item.counted_stock, 10) || 0);
          const { error: uErr } = await supabase
            .from("products")
            .update({ stock: nextStock, in_stock: nextStock > 0 })
            .eq("id", item.product_id);
          if (!uErr) {
            updatedCount += 1;
            const diff = nextStock - Number(item.system_stock || 0);
            const unitCost = Number(item.cost_price || 0);
            if (diff < 0 && unitCost > 0) {
              shrinkageLossUsd += Math.abs(diff) * unitCost;
            }
          }
        }
        if (logShrinkage && shrinkageLossUsd > 0) {
          try {
            await supabase.from("store_expenses").insert([
              {
                title: "Inventory Stocktake Shrinkage",
                category: "other",
                amount_usd: Math.round(shrinkageLossUsd * 100) / 100,
                notes: `Stocktake (${updatedCount} SKU adjustments)`,
              },
            ]);
          } catch {
            // Ignore if store_expenses table hasn't been migrated yet
          }
        }
      } else if (rpcError) {
        throw rpcError;
      }

      // Update local IndexedDB cache immediately
      const adjMap = new Map(adjustments.map((a) => [a.product_id, Math.max(0, parseInt(a.counted_stock, 10) || 0)]));
      const currentList =
        cache.products.data || (await idbStorage.getAllProducts()) || [];
      const changedRows = [];
      const nextList = currentList.map((p) => {
        if (!adjMap.has(p.id)) return p;
        const nextStock = adjMap.get(p.id);
        const updated = { ...p, stock: nextStock, in_stock: nextStock > 0 };
        changedRows.push(updated);
        return updated;
      });
      if (changedRows.length > 0) {
        await idbStorage.upsertProducts(changedRows);
      }
      cache.products = { data: nextList, timestamp: Date.now() };
      notifyProductsChanged();

      recordAdminActivity(
        "product.stock",
        `Stocktake updated ${updatedCount} product(s)`,
        actorEmail,
      );

      return {
        data: {
          updated_count: updatedCount,
          shrinkage_loss_usd: Math.round(shrinkageLossUsd * 100) / 100,
        },
        error: null,
      };
    } catch (error) {
      console.error("API Error (applyStocktakeBatch):", error.message);
      return { data: null, error };
    }
  },

  // ==========================================
  // SETTINGS & IMAGES
  // ==========================================
  getSetting: async (settingKey, forceRefresh = false) => {
    try {
      const cachedSetting = cache.settings.get(settingKey);
      if (
        !forceRefresh &&
        cachedSetting &&
        Date.now() - cachedSetting.timestamp < CACHE_TTL
      ) {
        return { value: cachedSetting.value, error: null };
      }

      const { data, error } = await supabase
        .from("store_settings")
        .select("*")
        .eq("setting_key", settingKey)
        .maybeSingle();

      if (error) throw error;

      let value = null;
      if (data) {
        jsonSettingSupported = Object.prototype.hasOwnProperty.call(
          data,
          "setting_json",
        );
        value =
          data.setting_json !== null && data.setting_json !== undefined
            ? data.setting_json
            : (data.setting_value ?? null);
      }

      cache.settings.set(settingKey, { value, timestamp: Date.now() });
      return { value, error: null };
    } catch (error) {
      console.error("API Error (getSetting):", error.message);
      return { value: null, error };
    }
  },

  updateSetting: async (settingKey, newValue, actorEmail = "") => {
    try {
      const isBooleanSetting = typeof newValue === "boolean";
      if (!isBooleanSetting && !jsonSettingSupported) {
        cache.settings.set(settingKey, {
          value: newValue,
          timestamp: Date.now(),
        });
        return { success: false, localOnly: true, error: null };
      }

      const payload = isBooleanSetting
        ? { setting_key: settingKey, setting_value: newValue }
        : {
            setting_key: settingKey,
            setting_value: true,
            setting_json: newValue,
          };

      const { error } = await supabase
        .from("store_settings")
        .upsert(payload, { onConflict: "setting_key" });

      if (error) {
        if (!isBooleanSetting && isMissingColumnError(error)) {
          jsonSettingSupported = false;
          cache.settings.set(settingKey, {
            value: newValue,
            timestamp: Date.now(),
          });
          return { success: false, localOnly: true, error: null };
        }
        throw error;
      }

      cache.settings.set(settingKey, {
        value: newValue,
        timestamp: Date.now(),
      });
      const summaryValue =
        typeof newValue === "object" && newValue !== null
          ? newValue.bakong_account_id || "JSON config"
          : String(newValue);
      recordAdminActivity(
        "settings.update",
        `Updated setting "${settingKey}" -> ${summaryValue}`,
        actorEmail,
      );
      return { success: true, localOnly: false, error: null };
    } catch (error) {
      console.error("API Error (updateSetting):", error.message);
      return { success: false, localOnly: false, error };
    }
  },

  uploadImage: async (file, bucketName = "product-images", options = {}) => {
    try {
      const validation = validateImageFile(file);
      if (!validation.valid) {
        throw new Error(validation.error);
      }

      const preset =
        options?.preset || (bucketName === "credit_images" ? "proof" : "catalog");
      const optimizedFile = await compressImage(file, { preset });
      const fileExt = optimizedFile.name.split(".").pop() || "webp";
      const filePath = `${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from(bucketName)
        .upload(filePath, optimizedFile, {
          cacheControl: "31536000",
          contentType: optimizedFile.type || "image/webp",
          upsert: false,
        });

      if (uploadError) throw uploadError;

      const { data } = supabase.storage.from(bucketName).getPublicUrl(filePath);
      return { url: data.publicUrl, error: null };
    } catch (error) {
      console.error(`API Error (uploadImage to ${bucketName}):`, error.message);
      return { url: null, error };
    }
  },

  uploadProductImage: (file, bucketName = "product-images", options = {}) =>
    adminApi.uploadImage(file, bucketName, { preset: "catalog", ...options }),
};
