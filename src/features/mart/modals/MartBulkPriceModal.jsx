import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  FiDollarSign,
  FiPercent,
  FiAlertTriangle,
  FiArrowRight,
  FiCheckCircle,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { adminApi } from "../services/adminApi";
import { computeMartBulkPriceUpdates } from "../utils/product";
import { getCategoryLabel } from "../data/categories";
import { fmt, fmtKHR } from "../../../shared/utils/currency";

/**
 * Bulk Category Price Updater for Sophea Mart.
 * Adjusts retail selling prices (and optional wholesale case prices) by fixed USD or percentage,
 * with clean rounding steps ($0.05/$0.10/$0.25), below-cost warnings, and live before/after preview.
 */
export default function MartBulkPriceModal({
  open,
  onClose,
  products = [],
  actorEmail = "",
  onApplied,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const lang = i18n.language || "en";
  const isKm = lang.toLowerCase().startsWith("km");

  const [category, setCategory] = useState("All");
  const [mode, setMode] = useState("amount_usd"); // "amount_usd" | "percent"
  const [valueInput, setValueInput] = useState("0.10");
  const [roundingStep, setRoundingStep] = useState(0.05);
  const [includeCasePrice, setIncludeCasePrice] = useState(true);
  const [applying, setApplying] = useState(false);

  const categories = useMemo(() => {
    const counts = new Map();
    for (const p of products) {
      const cat = String(p.category || "").trim() || "__uncategorized__";
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count);
  }, [products]);

  const plan = useMemo(
    () =>
      computeMartBulkPriceUpdates(products, {
        category,
        mode,
        value: parseFloat(valueInput) || 0,
        roundingStep,
        includeCasePrice,
      }),
    [products, category, mode, valueInput, roundingStep, includeCasePrice],
  );

  const handleApply = async () => {
    if (applying || plan.affectedCount === 0) return;
    setApplying(true);
    try {
      let successCount = 0;
      const batchSize = 5;
      for (let i = 0; i < plan.updates.length; i += batchSize) {
        const slice = plan.updates.slice(i, i + batchSize);
        const results = await Promise.all(
          slice.map((u) => {
            if (u.nextCasePrice !== null) {
              return adminApi.updateProduct(
                u.id,
                { price: u.nextPrice, case_price: u.nextCasePrice },
                actorEmail,
              );
            }
            return adminApi.quickUpdatePrice(u.id, u.nextPrice, u.name, actorEmail);
          }),
        );
        successCount += results.filter((r) => !r?.error).length;
      }

      triggerToast?.(
        isKm
          ? `បានកែតម្លៃផលិតផល ${successCount} មុខដោយជោគជ័យ!`
          : `Updated prices for ${successCount} product(s)!`,
        "success",
      );
      await onApplied?.();
      onClose?.();
    } catch (err) {
      triggerToast?.(
        isKm ? `បរាជ័យ៖ ${err.message}` : `Bulk price update failed: ${err.message}`,
        "error",
      );
    } finally {
      setApplying(false);
    }
  };

  const presets =
    mode === "amount_usd"
      ? [
          { label: "-$0.25", val: "-0.25" },
          { label: "-$0.10", val: "-0.10" },
          { label: "+$0.05", val: "0.05" },
          { label: "+$0.10", val: "0.10" },
          { label: "+$0.25", val: "0.25" },
        ]
      : [
          { label: "-10%", val: "-10" },
          { label: "-5%", val: "-5" },
          { label: "+5%", val: "5" },
          { label: "+10%", val: "10" },
          { label: "+15%", val: "15" },
        ];

  const footer = (
    <div className="flex items-center justify-between gap-2">
      <Button variant="secondary" disabled={applying} onClick={onClose}>
        {isKm ? "បោះបង់" : "Cancel"}
      </Button>
      <Button
        loading={applying}
        disabled={plan.affectedCount === 0}
        onClick={handleApply}
      >
        <FiCheckCircle size={15} />{" "}
        {isKm
          ? `អនុវត្តលើ ${plan.affectedCount} មុខ`
          : `Apply to ${plan.affectedCount} Product(s)`}
      </Button>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={() => !applying && onClose()}
      title={isKm ? "កែតម្លៃតាមប្រភេទទំនិញរហ័ស" : "Bulk Category Price Update"}
      subtitle={
        isKm
          ? "ដំឡើង ឬបញ្ចុះតម្លៃលក់តាមប្រភេទទំនិញទាំងអស់ក្នុងពេលតែមួយ"
          : "Adjust retail & wholesale prices across a category in one step"
      }
      size="lg"
      footer={footer}
    >
      <div className="space-y-4">
        {/* Category + Mode */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
              {isKm ? "ជ្រើសរើសប្រភេទទំនិញ" : "Target Category"}
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold text-slate-900 dark:text-white outline-none focus:border-blue-500"
            >
              <option value="All">
                {isKm
                  ? `ប្រភេទទាំងអស់ (${products.length})`
                  : `All Categories (${products.length})`}
              </option>
              {categories.map((c) => (
                <option key={c.value} value={c.value}>
                  {getCategoryLabel(c.value, lang)} ({c.count})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
              {isKm ? "វិធីគណនាតម្លៃ" : "Adjustment Mode"}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMode("amount_usd");
                  setValueInput("0.10");
                }}
                className={`h-10 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  mode === "amount_usd"
                    ? "border-2 border-blue-600 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300"
                    : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300"
                }`}
              >
                <FiDollarSign size={14} /> {isKm ? "ដុល្លារ ($)" : "Fixed ($)"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("percent");
                  setValueInput("5");
                }}
                className={`h-10 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  mode === "percent"
                    ? "border-2 border-blue-600 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300"
                    : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300"
                }`}
              >
                <FiPercent size={14} /> {isKm ? "ភាគរយ (%)" : "Percent (%)"}
              </button>
            </div>
          </div>
        </div>

        {/* Amount Input + Rounding Step */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
              {mode === "amount_usd"
                ? isKm
                  ? "ចំនួនដំឡើង / បញ្ចុះ ($)"
                  : "Change Amount ($)"
                : isKm
                  ? "ភាគរយដំឡើង / បញ្ចុះ (%)"
                  : "Change Percent (%)"}
            </label>
            <input
              type="number"
              step={mode === "amount_usd" ? "0.05" : "1"}
              value={valueInput}
              onChange={(e) => setValueInput(e.target.value)}
              className="w-full h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {presets.map((pr) => (
                <button
                  key={pr.label}
                  type="button"
                  onClick={() => setValueInput(pr.val)}
                  className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {pr.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                {isKm ? "បង្គត់តម្លៃ" : "Round Price To"}
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {[0.01, 0.05, 0.1, 0.25].map((step) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() => setRoundingStep(step)}
                    className={`h-10 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      roundingStep === step
                        ? "border-2 border-blue-600 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300"
                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    ${step.toFixed(2)}
                  </button>
                ))}
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeCasePrice}
                onChange={(e) => setIncludeCasePrice(e.target.checked)}
                className="rounded accent-blue-600"
              />
              {isKm
                ? "កែតម្លៃលក់ដុំតាមកេស (Case Price) ដូចគ្នា"
                : "Also adjust wholesale Case Prices proportionally"}
            </label>
          </div>
        </div>

        {/* Below-Cost Warning */}
        {plan.belowCostCount > 0 && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-300">
            <FiAlertTriangle size={16} className="shrink-0" />
            <span>
              {isKm
                ? `ប្រយ័ត្ន៖ មានទំនិញ ${plan.belowCostCount} មុខដែលតម្លៃថ្មីទាបជាងតម្លៃដើម!`
                : `Warning: ${plan.belowCostCount} product(s) will fall below cost price!`}
            </span>
          </div>
        )}

        {/* Live Preview List */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300">
            <span>{isKm ? "មើលតម្លៃថ្មីជាមុន" : "Live Price Preview"}</span>
            <span>
              {plan.affectedCount} {isKm ? "មុខ" : "item(s)"}
            </span>
          </div>
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {plan.updates.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                {isKm
                  ? "បញ្ចូលចំនួនដំឡើង ឬបញ្ចុះដើម្បីមើលតម្លៃថ្មី"
                  : "Enter a non-zero adjustment to preview updated prices."}
              </div>
            ) : (
              plan.updates.slice(0, 60).map((u) => (
                <div
                  key={u.id}
                  className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs ${
                    u.isBelowCost ? "bg-rose-50/70 dark:bg-rose-500/10" : ""
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white truncate">
                      {u.name}
                    </div>
                    {u.costPrice !== null && (
                      <div
                        className={`text-[10px] font-semibold ${
                          u.isBelowCost
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-slate-400"
                        }`}
                      >
                        {isKm ? "តម្លៃដើម៖" : "Cost:"} {fmt(u.costPrice)}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span className="text-slate-400 line-through">{fmt(u.oldPrice)}</span>
                    <FiArrowRight size={12} className="text-slate-400" />
                    <div className="text-right">
                      <div
                        className={`font-extrabold ${
                          u.isBelowCost
                            ? "text-rose-600 dark:text-rose-400"
                            : u.deltaUsd > 0
                              ? "text-blue-600 dark:text-blue-400"
                              : "text-emerald-600 dark:text-emerald-400"
                        }`}
                      >
                        {fmt(u.nextPrice)}
                      </div>
                      <div className="text-[10px] text-slate-400">{fmtKHR(u.nextPrice)}</div>
                    </div>
                  </div>
                </div>
              ))
            )}
            {plan.updates.length > 60 && (
              <div className="px-3.5 py-2 text-center text-[11px] font-semibold text-slate-400">
                {isKm
                  ? `...និង ${plan.updates.length - 60} មុខទៀត`
                  : `...and ${plan.updates.length - 60} more products`}
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
