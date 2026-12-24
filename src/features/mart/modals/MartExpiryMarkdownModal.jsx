import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  FiClock,
  FiAlertTriangle,
  FiPercent,
  FiEyeOff,
  FiCheckSquare,
  FiSquare,
  FiCheck,
  FiTrendingDown,
  FiPackage,
  FiRotateCcw,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { supabase } from "../../../shared/services/supabase";
import { adminApi } from "../services/adminApi";
import {
  attachClearanceMeta,
  computeClearancePrice,
  computeMartExpiryAndSlowMovers,
  extractClearanceDiscount,
  getProfitMetrics,
  stripClearanceMeta,
} from "../utils/product";
import { fmt, fmtKHR } from "../../../shared/utils/currency";

const DISCOUNT_PRESETS = [10, 15, 25, 30, 50];

export default function MartExpiryMarkdownModal({
  open = false,
  onClose,
  products = [],
  actorEmail = "",
  onApplied,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [tab, setTab] = useState("expiring"); // "expiring" | "expired" | "slow" | "discounted"
  const [discountPct, setDiscountPct] = useState(25);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [recentSoldIds, setRecentSoldIds] = useState(null);
  const [loadingSales, setLoadingSales] = useState(false);
  const [applying, setApplying] = useState(false);

  // Fetch recent 30-day sold product IDs (bounded free-tier query)
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoadingSales(true);
    const cutoffIso = new Date(Date.now() - 30 * 86400000).toISOString();

    (async () => {
      try {
        // Query Orders by created_at first (order_items has no created_at column in base schema)
        const { data: recentOrders } = await supabase
          .from("Orders")
          .select("id")
          .gte("created_at", cutoffIso)
          .neq("status", "voided")
          .order("created_at", { ascending: false })
          .limit(200);

        const recentOrderIds = (recentOrders || []).map((o) => o.id).filter(Boolean);
        let data = [];
        if (recentOrderIds.length > 0) {
          const itemsRes = await supabase
            .from("order_items")
            .select("product_id")
            .in("order_id", recentOrderIds)
            .limit(1000);
          data = itemsRes.data || [];
        }

        if (!alive) return;
        const set = new Set();
        for (const row of data || []) {
          if (row?.product_id !== null && row?.product_id !== undefined) {
            set.add(String(row.product_id));
          }
        }
        setRecentSoldIds(set);
      } catch {
        if (alive) setRecentSoldIds(new Set());
      } finally {
        if (alive) setLoadingSales(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [open]);

  const analysis = useMemo(
    () =>
      computeMartExpiryAndSlowMovers({
        products,
        recentSoldProductIds: recentSoldIds,
        slowStockThreshold: 10,
      }),
    [products, recentSoldIds],
  );

  const discountedRows = useMemo(
    () =>
      (products || [])
        .map((p) => ({ ...p, clearance: extractClearanceDiscount(p) }))
        .filter((p) => p.clearance.isDiscounted),
    [products],
  );

  // Auto-select default actionable tab when opening
  useEffect(() => {
    if (!open) return;
    if (analysis.expiringSoon.length > 0) setTab("expiring");
    else if (analysis.expired.length > 0) setTab("expired");
    else if (discountedRows.length > 0) setTab("discounted");
    else setTab("slow");
  }, [open]);

  const activeRows = useMemo(() => {
    if (tab === "expired") return analysis.expired;
    if (tab === "slow") return analysis.slowMovers;
    if (tab === "discounted") return discountedRows;
    return analysis.expiringSoon;
  }, [tab, analysis, discountedRows]);

  // Reset selection when switching tab
  useEffect(() => {
    if (!open) return;
    setSelectedIds(new Set(activeRows.slice(0, 20).map((r) => r.id)));
  }, [tab, open, activeRows.length]);

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === activeRows.length && activeRows.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(activeRows.map((r) => r.id)));
    }
  };

  const selectedRows = useMemo(
    () => activeRows.filter((r) => selectedIds.has(r.id)),
    [activeRows, selectedIds],
  );

  const handleApplyMarkdown = async () => {
    if (selectedRows.length === 0 || applying) return;
    setApplying(true);
    let updated = 0;
    let failed = 0;
    try {
      for (const item of selectedRows) {
        const curPrice = Number(item.price || 0);
        const existingDisc = extractClearanceDiscount(item);
        const origPrice = existingDisc.isDiscounted ? existingDisc.originalPrice : curPrice;
        const nextPrice = computeClearancePrice(curPrice, discountPct, 0.05);
        if (nextPrice === curPrice || origPrice <= 0) continue;
        const effectivePct = Math.max(
          1,
          Math.min(95, Math.round(((origPrice - nextPrice) / origPrice) * 100)),
        );
        const nextDesc = attachClearanceMeta(item.description || "", origPrice, effectivePct);
        const { error } = await adminApi.updateProduct(
          item.id,
          { price: nextPrice, description: nextDesc },
          actorEmail,
        );
        if (error) failed += 1;
        else updated += 1;
      }
      if (updated > 0) {
        await onApplied?.();
        triggerToast?.(
          isKm
            ? `បានបញ្ចុះតម្លៃលក់លឿន (-${discountPct}%) លើទំនិញ ${updated} មុខ! តម្លៃដើម និងតម្លៃបញ្ចុះត្រូវបានបង្ហាញលើ POS។`
            : `Applied -${discountPct}% clearance markdown to ${updated} product(s)! Original & discount prices now show on POS.`,
          "success",
        );
      }
      if (failed > 0) {
        triggerToast?.(
          isKm
            ? `មានទំនិញ ${failed} មុខមិនអាចកែតម្លៃបាន`
            : `${failed} product(s) could not be updated`,
          "error",
        );
      }
    } finally {
      setApplying(false);
    }
  };

  const handleRestoreOriginalPrices = async () => {
    const targets = selectedRows.filter((r) => extractClearanceDiscount(r).isDiscounted);
    if (targets.length === 0 || applying) return;
    setApplying(true);
    let restored = 0;
    let failed = 0;
    try {
      for (const item of targets) {
        const disc = extractClearanceDiscount(item);
        const cleanDesc = stripClearanceMeta(item.description || "");
        const { error } = await adminApi.updateProduct(
          item.id,
          { price: disc.originalPrice, description: cleanDesc },
          actorEmail,
        );
        if (error) failed += 1;
        else restored += 1;
      }
      if (restored > 0) {
        await onApplied?.();
        triggerToast?.(
          isKm
            ? `បានស្តារតម្លៃដើមវិញលើទំនិញ ${restored} មុខ!`
            : `Restored original price for ${restored} product(s)!`,
          "success",
        );
      }
      if (failed > 0) {
        triggerToast?.(
          isKm
            ? `មានទំនិញ ${failed} មុខមិនអាចស្តារតម្លៃបាន`
            : `${failed} product(s) could not be restored`,
          "error",
        );
      }
    } finally {
      setApplying(false);
    }
  };

  const handleHideExpired = async () => {
    const targets = selectedRows.filter((r) => r.in_stock !== false);
    if (targets.length === 0 || applying) return;
    setApplying(true);
    let hiddenCount = 0;
    try {
      for (const item of targets) {
        const { error } = await adminApi.updateProduct(
          item.id,
          { in_stock: false },
          actorEmail,
        );
        if (!error) hiddenCount += 1;
      }
      if (hiddenCount > 0) {
        await onApplied?.();
        triggerToast?.(
          isKm
            ? `បានលាក់ទំនិញផុតកំណត់ ${hiddenCount} មុខពី POS ដោយសុវត្ថិភាព!`
            : `Hidden ${hiddenCount} expired product(s) from POS safely!`,
          "success",
        );
      }
    } finally {
      setApplying(false);
    }
  };

  const modalFooter = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="text-xs font-semibold text-slate-500">
        {isKm
          ? `បានជ្រើស ${selectedRows.length} / ${activeRows.length} មុខ`
          : `${selectedRows.length} of ${activeRows.length} selected`}
      </div>
      <div className="flex items-center gap-2">
        <Button small variant="secondary" disabled={applying} onClick={onClose}>
          {isKm ? "បិទ" : "Close"}
        </Button>
        {tab === "expired" ? (
          <Button
            small
            variant="danger"
            loading={applying}
            disabled={selectedRows.filter((r) => r.in_stock !== false).length === 0}
            onClick={handleHideExpired}
          >
            <FiEyeOff size={14} />{" "}
            {isKm
              ? `លាក់ទំនិញផុតកំណត់ (${selectedRows.filter((r) => r.in_stock !== false).length})`
              : `Hide Expired from POS (${selectedRows.filter((r) => r.in_stock !== false).length})`}
          </Button>
        ) : tab === "discounted" ? (
          <Button
            small
            variant="secondary"
            loading={applying}
            disabled={selectedRows.length === 0}
            onClick={handleRestoreOriginalPrices}
          >
            <FiRotateCcw size={14} />{" "}
            {isKm
              ? `ស្តារតម្លៃដើមវិញ (${selectedRows.length})`
              : `Restore Original (${selectedRows.length})`}
          </Button>
        ) : (
          <Button
            small
            variant="primary"
            loading={applying}
            disabled={selectedRows.length === 0}
            onClick={handleApplyMarkdown}
          >
            <FiCheck size={14} />{" "}
            {isKm
              ? `បញ្ចុះតម្លៃ -${discountPct}% (${selectedRows.length})`
              : `Apply -${discountPct}% Markdown (${selectedRows.length})`}
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={() => !applying && onClose?.()}
      title={
        <span className="flex items-center gap-2">
          <FiPercent className="text-amber-600 dark:text-amber-400" />
          {isKm
            ? "ជំនួយការបញ្ចុះតម្លៃទំនិញជិតផុតកំណត់ & លក់យឺត"
            : "Expiry & Slow-Mover Clearance Assistant"}
        </span>
      }
      maxWidth="max-w-3xl"
      footer={modalFooter}
    >
      <div className="space-y-4">
        {/* Top Summary Strip */}
        <div className="grid grid-cols-3 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30">
            <div className="text-[10.5px] font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1">
              <FiClock size={12} /> {isKm ? "ជិតផុតកំណត់ (≤30ថ្ងៃ)" : "Expiring ≤30d"}
            </div>
            <div className="text-lg font-black text-amber-900 dark:text-amber-200 mt-0.5 tabular-nums">
              {analysis.expiringSoon.length}
              {analysis.urgent7d.length > 0 && (
                <span className="ml-1.5 text-[10.5px] font-bold text-rose-600 dark:text-rose-400">
                  ({analysis.urgent7d.length} ≤7d)
                </span>
              )}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30">
            <div className="text-[10.5px] font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1">
              <FiAlertTriangle size={12} /> {isKm ? "ផុតកំណត់ហើយ" : "Expired"}
            </div>
            <div className="text-lg font-black text-rose-800 dark:text-rose-200 mt-0.5 tabular-nums">
              {analysis.expired.length}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[10.5px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1">
              <FiTrendingDown size={12} /> {isKm ? "តម្លៃស្តុកហានិភ័យ" : "At-Risk Stock Value"}
            </div>
            <div className="text-lg font-black text-slate-900 dark:text-white mt-0.5 tabular-nums">
              {fmt(analysis.atRiskValueUsd)}
            </div>
          </div>
        </div>

        {/* Category Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[
              {
                id: "expiring",
                label: isKm ? "ជិតផុតកំណត់ ≤30ថ្ងៃ" : "Expiring ≤30d",
                count: analysis.expiringSoon.length,
              },
              {
                id: "expired",
                label: isKm ? "ផុតកំណត់ (ដកចេញ)" : "Expired (Remove)",
                count: analysis.expired.length,
              },
              {
                id: "slow",
                label: isKm ? "ស្តុកលក់យឺត 30ថ្ងៃ" : "Slow-Moving (30d)",
                count: analysis.slowMovers.length,
              },
              {
                id: "discounted",
                label: isKm ? "កំពុងបញ្ចុះតម្លៃ" : "Discounted",
                count: discountedRows.length,
              },
            ].map((tItem) => (
              <button
                key={tItem.id}
                type="button"
                onClick={() => setTab(tItem.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center gap-1.5 border ${
                  tab === tItem.id
                    ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                    : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-400"
                }`}
              >
                <span>{tItem.label}</span>
                <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-black/10 dark:bg-white/15">
                  {tItem.count}
                </span>
              </button>
            ))}
          </div>

          {activeRows.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAll}
              className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              {selectedIds.size === activeRows.length ? (
                <FiCheckSquare size={14} />
              ) : (
                <FiSquare size={14} />
              )}
              {selectedIds.size === activeRows.length
                ? isKm
                  ? "ដកជម្រើសទាំងអស់"
                  : "Deselect All"
                : isKm
                  ? "ជ្រើសទាំងអស់"
                  : "Select All"}
            </button>
          )}
        </div>

        {/* Discount Preset Controls (for Expiring Soon & Slow Movers) */}
        {tab !== "expired" && tab !== "discounted" && activeRows.length > 0 && (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <FiPercent size={14} className="text-amber-600" />
              {isKm ? "ជ្រើសកម្រិតបញ្ចុះតម្លៃ៖" : "Clearance Markdown:"}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {DISCOUNT_PRESETS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setDiscountPct(pct)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-extrabold border transition cursor-pointer ${
                    discountPct === pct
                      ? "bg-amber-500 text-white border-amber-500"
                      : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-400"
                  }`}
                >
                  -{pct}%
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Product List */}
        <div className="max-h-80 overflow-y-auto space-y-2 pr-1 custom-scroll">
          {tab === "slow" && loadingSales ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {isKm ? "កំពុងវិភាគប្រវត្តិលក់ ៣០ ថ្ងៃចុងក្រោយ..." : "Analyzing 30-day sales velocity..."}
            </div>
          ) : activeRows.length === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <FiPackage size={24} className="mx-auto text-emerald-500" />
              <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                {tab === "expired"
                  ? isKm
                    ? "គ្មានទំនិញផុតកំណត់ទេ!"
                    : "No expired products found!"
                  : tab === "slow"
                    ? isKm
                      ? "គ្មានទំនិញស្តុកធំលក់យឺតក្នុង ៣០ ថ្ងៃនេះទេ!"
                      : "No high-stock slow movers in the last 30 days!"
                    : tab === "discounted"
                      ? isKm
                        ? "មិនទាន់មានទំនិញកំពុងបញ្ចុះតម្លៃទេ!"
                        : "No products currently have a clearance discount!"
                      : isKm
                        ? "គ្មានទំនិញជិតផុតកំណត់ក្នុង ៣០ ថ្ងៃខាងមុខទេ!"
                        : "No products expiring within the next 30 days!"}
              </div>
            </div>
          ) : (
            activeRows.map((p) => {
              const checked = selectedIds.has(p.id);
              const curPrice = Number(p.price || 0);
              const existingDisc = extractClearanceDiscount(p);
              const nextPrice = computeClearancePrice(curPrice, discountPct, 0.05);
              const nextMetrics = getProfitMetrics(nextPrice, p.cost_price);
              const isHidden = p.in_stock === false;

              return (
                <div
                  key={p.id}
                  onClick={() => toggleSelect(p.id)}
                  className={`p-3 rounded-xl border transition cursor-pointer flex flex-wrap items-center justify-between gap-3 ${
                    checked
                      ? "bg-blue-50/50 dark:bg-blue-500/10 border-blue-300 dark:border-blue-500/40"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="text-blue-600 dark:text-blue-400 shrink-0">
                      {checked ? <FiCheckSquare size={16} /> : <FiSquare size={16} />}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                        <span className="truncate">{p.name}</span>
                        {existingDisc.isDiscounted && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-[10px] font-extrabold shrink-0">
                            -{existingDisc.discountPct}%
                          </span>
                        )}
                        {isHidden && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[10px] font-bold">
                            {isKm ? "លាក់រួច" : "Hidden"}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2 mt-0.5">
                        <span>
                          {isKm ? "ស្តុក" : "Stock"}: <strong>{Number(p.stock || 0)}</strong>
                        </span>
                        {p.expiryHealth?.hasExpiry && (
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold ${
                              p.expiryHealth.status === "expired"
                                ? "bg-rose-600 text-white"
                                : p.expiryHealth.daysLeft <= 7
                                  ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                            }`}
                          >
                            {p.expiryHealth.status === "expired"
                              ? `${isKm ? "ផុត" : "Exp"} ${p.expiryHealth.formatted}`
                              : `${p.expiryHealth.daysLeft}d (${p.expiryHealth.formatted})`}
                          </span>
                        )}
                        {p.cost_price > 0 && (
                          <span>
                            {isKm ? "ថ្លៃដើម" : "Cost"}: {fmt(p.cost_price)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Price Preview */}
                  <div className="text-right shrink-0">
                    {tab === "expired" ? (
                      <div className="text-xs font-extrabold text-rose-600 dark:text-rose-400">
                        {fmt(curPrice)}
                        <div className="text-[10.5px] font-semibold text-slate-400">
                          {isKm ? "តម្លៃស្តុក" : "Val"} {fmt(p.stockValueUsd)}
                        </div>
                      </div>
                    ) : tab === "discounted" ? (
                      <div>
                        <div className="flex items-center justify-end gap-1.5 text-xs tabular-nums">
                          <span className="line-through text-slate-400">
                            {fmt(existingDisc.originalPrice)}
                          </span>
                          <span className="font-black text-rose-600 dark:text-rose-400 text-sm">
                            {fmt(curPrice)}
                          </span>
                        </div>
                        <div className="text-[10.5px] font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                          {isKm
                            ? `ស្តារទៅ ${fmt(existingDisc.originalPrice)}`
                            : `Restore → ${fmt(existingDisc.originalPrice)}`}
                        </div>
                      </div>
                    ) : (
                      <div>
                        <div className="flex items-center justify-end gap-1.5 text-xs tabular-nums">
                          <span className="line-through text-slate-400">{fmt(curPrice)}</span>
                          <span className="font-black text-emerald-700 dark:text-emerald-400 text-sm">
                            {fmt(nextPrice)}
                          </span>
                        </div>
                        <div className="text-[10.5px] tabular-nums flex items-center justify-end gap-1.5">
                          <span className="text-slate-400">{fmtKHR(nextPrice)}</span>
                          {nextMetrics.hasCost && (
                            <span
                              className={`font-bold ${
                                nextMetrics.isLoss
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-emerald-600 dark:text-emerald-400"
                              }`}
                            >
                              {nextMetrics.isLoss
                                ? isKm
                                  ? "ក្រោមដើម"
                                  : "Below cost"
                                : `${nextMetrics.marginPct}%`}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}
