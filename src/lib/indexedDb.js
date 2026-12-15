// src/lib/indexedDb.js
// Lightweight Promise-based IndexedDB helper for instant offline-first caching.

const DB_NAME = "sophea_mart_admin_v2";
const DB_VERSION = 1;

const STORES = {
  PRODUCTS: "products",
  META: "meta",
  POS_QUEUE: "pos_queue",
};

let dbPromise = null;

function openDb() {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORES.PRODUCTS)) {
          db.createObjectStore(STORES.PRODUCTS, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.META)) {
          db.createObjectStore(STORES.META, { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains(STORES.POS_QUEUE)) {
          db.createObjectStore(STORES.POS_QUEUE, { keyPath: "id" });
        }
      };

      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

async function runTx(storeName, mode, fn) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = fn(store);
      tx.oncomplete = () => resolve(req?.result ?? true);
      tx.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export const idbStorage = {
  async getAllProducts() {
    const res = await runTx(STORES.PRODUCTS, "readonly", (s) => s.getAll());
    return Array.isArray(res) ? res.sort((a, b) => Number(a.id) - Number(b.id)) : [];
  },

  async replaceAllProducts(products = []) {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORES.PRODUCTS, "readwrite");
        const store = tx.objectStore(STORES.PRODUCTS);
        store.clear();
        for (const p of products) {
          if (p && p.id !== undefined && p.id !== null) store.put(p);
        }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  },

  async upsertProducts(products = []) {
    if (!products.length) return true;
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORES.PRODUCTS, "readwrite");
        const store = tx.objectStore(STORES.PRODUCTS);
        for (const p of products) {
          if (p && p.id !== undefined && p.id !== null) store.put(p);
        }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  },

  async deleteProductsByIds(ids = []) {
    if (!ids.length) return true;
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORES.PRODUCTS, "readwrite");
        const store = tx.objectStore(STORES.PRODUCTS);
        for (const id of ids) {
          store.delete(id);
        }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  },

  async clearProducts() {
    return Boolean(await runTx(STORES.PRODUCTS, "readwrite", (s) => s.clear()));
  },

  async getMeta(key) {
    const row = await runTx(STORES.META, "readonly", (s) => s.get(key));
    return row?.value ?? null;
  },

  async setMeta(key, value) {
    return Boolean(
      await runTx(STORES.META, "readwrite", (s) => s.put({ key, value })),
    );
  },

  async getQueuedSales() {
    const res = await runTx(STORES.POS_QUEUE, "readonly", (s) => s.getAll());
    return Array.isArray(res)
      ? res.sort((a, b) => (a.queuedAt || 0) - (b.queuedAt || 0))
      : [];
  },

  async enqueueSale(saleRecord) {
    return Boolean(
      await runTx(STORES.POS_QUEUE, "readwrite", (s) => s.put(saleRecord)),
    );
  },

  async removeQueuedSale(id) {
    return Boolean(
      await runTx(STORES.POS_QUEUE, "readwrite", (s) => s.delete(id)),
    );
  },
};
