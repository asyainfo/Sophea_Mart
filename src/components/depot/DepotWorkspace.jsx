import { useState, useEffect, useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FiDatabase, FiRefreshCw, FiLoader } from "react-icons/fi";
import Button from "../ui/Button";
import DepotMaterialsTab from "./DepotMaterialsTab";
import DepotInvoicesTab from "./DepotInvoicesTab";
import DepotDeliveriesTab from "./DepotDeliveriesTab";
import DepotContractorsTab from "./DepotContractorsTab";
import DepotReportsTab from "./DepotReportsTab";
import {
  depotApi,
  loadLocalDepotSnapshot,
  loadLocalDeliveryZones,
} from "../../services/depotApi";
import { computeRemainingDeliveryItems, getDepotStockHealth } from "../../utils/depot";

export default function DepotWorkspace({
  activeTab = "materials",
  onSelectTab,
  isAdmin = false,
  actorEmail = "",
  refreshSignal = 0,
  onBadgesChange,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [loading, setLoading] = useState(true);
  const [missingSchema, setMissingSchema] = useState(false);
  const [focusDeliveryOrderId, setFocusDeliveryOrderId] = useState(null);

  const [state, setState] = useState(() => {
    const snap = loadLocalDepotSnapshot();
    return {
      materials: snap?.materials || [],
      customers: snap?.customers || [],
      orders: snap?.orders || [],
      deliveries: [],
      payments: [],
      stockReceipts: [],
      deliveryZones: loadLocalDeliveryZones(),
    };
  });

  const handleZonesUpdated = useCallback((nextZones) => {
    setState((prev) => ({ ...prev, deliveryZones: nextZones }));
  }, []);

  const loadDepotData = useCallback(
    async (forceRefresh = false) => {
      setLoading((prev) => (state.materials.length === 0 ? true : prev));
      const res = await depotApi.fetchAll(forceRefresh);
      setMissingSchema(Boolean(res.missingSchema));
      if (!res.missingSchema && !res.error) {
        setState({
          materials: res.materials || [],
          customers: res.customers || [],
          orders: res.orders || [],
          deliveries: res.deliveries || [],
          payments: res.payments || [],
          stockReceipts: res.stockReceipts || [],
          deliveryZones: res.deliveryZones || loadLocalDeliveryZones(),
        });
      } else if (res.error && !res.missingSchema) {
        triggerToast?.(
          isKm
            ? `មិនអាចទាញទិន្នន័យដេប៉ូ៖ ${res.error.message}`
            : `Failed to load Depot data: ${res.error.message}`,
          "error",
        );
      }
      setLoading(false);
    },
    [isKm, triggerToast, state.materials.length],
  );

  useEffect(() => {
    loadDepotData(false);
  }, []);

  useEffect(() => {
    if (refreshSignal > 0) {
      loadDepotData(true);
    }
  }, [refreshSignal]);

  const badges = useMemo(() => {
    const lowStockCount = state.materials.filter((m) => {
      const h = getDepotStockHealth(m);
      return h.status === "low" || h.status === "out";
    }).length;
    const pendingDeliveriesCount = state.orders.filter(
      (o) =>
        o.doc_type === "invoice" &&
        o.status !== "voided" &&
        computeRemainingDeliveryItems(o).length > 0,
    ).length;
    return { lowStockCount, pendingDeliveriesCount };
  }, [state.materials, state.orders]);

  useEffect(() => {
    onBadgesChange?.(badges);
  }, [badges, onBadgesChange]);

  if (loading && state.materials.length === 0 && !missingSchema) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-amber-600 dark:text-amber-400 gap-3">
        <FiLoader className="animate-spin" size={28} />
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
          {isKm ? "កំពុងទាញទិន្នន័យដេប៉ូគ្រឿងសំណង់..." : "Loading Construction Depot..."}
        </span>
      </div>
    );
  }

  if (missingSchema) {
    return (
      <div className="max-w-2xl mx-auto my-8 rounded-3xl bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-amber-500/35 p-6 sm:p-8 shadow-sm space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
            <FiDatabase size={24} />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
              {isKm
                ? "ដំណើរការតារាងដេប៉ូគ្រឿងសំណង់ក្នុង Supabase (១ ជំហាន)"
                : "Activate Construction Depot Tables in Supabase (1-Step Setup)"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isKm
                ? "ប្រព័ន្ធដេប៉ូរួចរាល់ ១០០% — ដំណើរការឯកសារ SQL នេះម្តងគត់លើ Supabase Free Tier របស់អ្នក។"
                : "Depot module is ready — run this SQL file once in your Supabase Free-Tier SQL Editor."}
            </p>
          </div>
        </div>

        <ol className="list-decimal list-inside space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
          <li>
            {isKm
              ? "បើក Supabase Dashboard → SQL Editor → New Query"
              : "Open Supabase Dashboard → SQL Editor → New Query"}
          </li>
          <li>
            {isKm
              ? "ចម្លងកូដទាំងអស់ពីឯកសារ "
              : "Copy & paste the full contents of "}
            <code className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 font-mono font-bold">
              supabase/depot_v1.sql
            </code>
          </li>
          <li>
            {isKm
              ? "ចុច Run (មិនប៉ះពាល់ទិន្នន័យ Sophea Mart ចាស់ទេ!) បន្ទាប់មកចុចប៊ូតុងខាងក្រោម។"
              : "Click Run (zero impact on your existing Sophea Mart data!), then click Recheck below."}
          </li>
        </ol>

        <div className="flex justify-end">
          <Button onClick={() => loadDepotData(true)}>
            <FiRefreshCw size={15} />{" "}
            {isKm ? "ពិនិត្យ និងចាប់ផ្តើមប្រើដេប៉ូ" : "Recheck & Launch Depot"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      {activeTab === "materials" && (
        <DepotMaterialsTab
          materials={state.materials}
          isAdmin={isAdmin}
          actorEmail={actorEmail}
          onReload={loadDepotData}
          triggerToast={triggerToast}
        />
      )}
      {activeTab === "invoices" && (
        <DepotInvoicesTab
          materials={state.materials}
          customers={state.customers}
          orders={state.orders}
          deliveryZones={state.deliveryZones}
          onZonesUpdated={handleZonesUpdated}
          isAdmin={isAdmin}
          actorEmail={actorEmail}
          onReload={loadDepotData}
          onOpenDeliveries={(orderId) => {
            setFocusDeliveryOrderId(orderId);
            onSelectTab?.("deliveries");
          }}
          triggerToast={triggerToast}
        />
      )}
      {activeTab === "deliveries" && (
        <DepotDeliveriesTab
          orders={state.orders}
          deliveries={state.deliveries}
          deliveryZones={state.deliveryZones}
          onZonesUpdated={handleZonesUpdated}
          focusOrderId={focusDeliveryOrderId}
          onClearFocusOrder={() => setFocusDeliveryOrderId(null)}
          actorEmail={actorEmail}
          onReload={loadDepotData}
          triggerToast={triggerToast}
        />
      )}
      {activeTab === "contractors" && (
        <DepotContractorsTab
          customers={state.customers}
          orders={state.orders}
          isAdmin={isAdmin}
          actorEmail={actorEmail}
          onReload={loadDepotData}
          triggerToast={triggerToast}
        />
      )}
      {activeTab === "depot_reports" && isAdmin && (
        <DepotReportsTab
          materials={state.materials}
          orders={state.orders}
          deliveries={state.deliveries}
          payments={state.payments}
          stockReceipts={state.stockReceipts}
          onReload={loadDepotData}
          triggerToast={triggerToast}
        />
      )}
    </>
  );
}
