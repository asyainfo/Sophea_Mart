import {
  createContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { supabase } from "../services/supabase";
import { adminApi } from "../../features/mart/services/adminApi";
import { idbStorage } from "../lib/indexedDb";
import { useAuth } from "../hooks/useAuth";

export const StoreContext = createContext(null);

export function StoreProvider({ children }) {
  const { user, isStaff, loading: authLoading } = useAuth();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [syncMode, setSyncMode] = useState("idle"); // idle | cache | delta | full | offline
  const [error, setError] = useState(null);
  const isFetchingRef = useRef(false);

  const fetchProducts = useCallback(
    async (forceFull = false) => {
      if (!user || !isStaff) {
        setProducts([]);
        setLoading(false);
        return [];
      }
      if (isFetchingRef.current) return null;

      isFetchingRef.current = true;
      setError(null);

      try {
        // Hydrate immediately from IndexedDB (<15ms) on initial mount
        const snap = await adminApi.loadLocalSnapshot();
        if (snap.products.length > 0) {
          setProducts(snap.products);
          setLoading(false);
        } else {
          setLoading(true);
        }

        const res = await adminApi.fetchProducts(forceFull);
        if (res.error && (!res.data || res.data.length === 0)) {
          throw res.error;
        }
        if (Array.isArray(res.data)) {
          setProducts(res.data);
        }
        setSyncMode(res.mode || "cache");
        return res.data || [];
      } catch (err) {
        setError(err.message);
        return null;
      } finally {
        isFetchingRef.current = false;
        setLoading(false);
      }
    },
    [user, isStaff],
  );

  const refreshProducts = useCallback(
    () => fetchProducts(true),
    [fetchProducts],
  );

  const syncProductsDelta = useCallback(
    () => fetchProducts(false),
    [fetchProducts],
  );

  useEffect(() => {
    if (authLoading) return;
    if (!user || !isStaff) {
      setProducts([]);
      setLoading(false);
      return;
    }
    fetchProducts(false);
  }, [authLoading, user, isStaff, fetchProducts]);

  // Listen for in-app adminApi product mutations
  useEffect(() => {
    const syncFromApiCache = () => {
      const cached = adminApi.getCachedProducts();
      if (Array.isArray(cached)) {
        setProducts(cached);
      } else if (user && isStaff) {
        fetchProducts(false);
      }
    };
    window.addEventListener("admin-products-changed", syncFromApiCache);
    return () =>
      window.removeEventListener("admin-products-changed", syncFromApiCache);
  }, [user, isStaff, fetchProducts]);

  // Live Supabase Realtime sync for products (patches memory & IndexedDB in 0 DB queries)
  useEffect(() => {
    if (!user || !isStaff) return;

    const channel = supabase
      .channel("admin-products-sync")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products" },
        (payload) => {
          const { eventType, new: newRow, old: oldRow } = payload;
          adminApi.syncRealtimeProduct(eventType, newRow, oldRow);
          setProducts((prev) => {
            if (eventType === "INSERT" && newRow) {
              idbStorage.upsertProducts([newRow]).catch(() => {});
              if (prev.some((p) => p.id === newRow.id)) {
                return prev.map((p) =>
                  p.id === newRow.id ? { ...p, ...newRow } : p,
                );
              }
              return [...prev, newRow].sort((a, b) => a.id - b.id);
            }
            if (eventType === "UPDATE" && newRow) {
              idbStorage.upsertProducts([newRow]).catch(() => {});
              return prev.map((p) =>
                p.id === newRow.id ? { ...p, ...newRow } : p,
              );
            }
            if (eventType === "DELETE" && oldRow?.id !== undefined) {
              idbStorage.deleteProductsByIds([oldRow.id]).catch(() => {});
              return prev.filter((p) => p.id !== oldRow.id);
            }
            return prev;
          });
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, isStaff]);

  const contextValue = useMemo(
    () => ({
      products,
      setProducts,
      loading,
      syncMode,
      error,
      refreshProducts,
      syncProductsDelta,
    }),
    [products, loading, syncMode, error, refreshProducts, syncProductsDelta],
  );

  return (
    <StoreContext.Provider value={contextValue}>
      {children}
    </StoreContext.Provider>
  );
}
