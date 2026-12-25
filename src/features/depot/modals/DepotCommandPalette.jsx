import { useState, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  FiSearch,
  FiX,
  FiLayers,
  FiBookOpen,
  FiFileText,
  FiZap,
  FiArrowRight,
  FiPhoneCall,
} from "react-icons/fi";
import {
  buildDepotCreditBook,
  formatDebtAgeHuman,
  getDepotStockHealth,
  isLegacyCreditOrder,
} from "../utils/depot";
import { fmt, fmtKHR } from "../../../shared/utils/currency";

/**
 * Instant ⌘K / Top-Bar Quick Lookup Palette for Sokleang Construction Depot.
 * Lets the owner check any material's Retail / Contractor / Measurement section prices
 * (0.5m, 1m, 0.5kg, 1kg, 1m³), yard stock, unpaid multi-year debtor balance, or invoice in <1s!
 */
export default function DepotCommandPalette({
  open,
  onClose,
  materials = [],
  customers = [],
  orders = [],
  payments = [],
  onSelectTab,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");
  const [query, setQuery] = useState("");
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const creditBook = useMemo(
    () => (open ? buildDepotCreditBook({ customers, orders, payments }) : { accounts: [] }),
    [open, customers, orders, payments],
  );

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedMaterials = materials
      .filter((m) => {
        if (!q) return true;
        return `${m.name || ""} ${m.sku || ""} ${m.spec || ""} ${m.brand || ""} ${m.category || ""}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 6);

    const matchedDebtors = creditBook.accounts
      .filter((a) => {
        if (!q) return a.balanceDueUsd > 0.009;
        return `${a.name} ${a.phone} ${a.siteLocation} ${a.guarantorName}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 4);

    const matchedOrders = q
      ? orders
          .filter(
            (o) =>
              !isLegacyCreditOrder(o) &&
              `${o.id} ${o.customer_name || ""} ${o.customer_phone || ""} ${o.site_location || ""}`
                .toLowerCase()
                .includes(q),
          )
          .slice(0, 4)
      : [];

    return { matchedMaterials, matchedDebtors, matchedOrders };
  }, [query, materials, creditBook.accounts, orders]);

  if (!open) return null;

  const jumpTo = (tabId) => {
    onSelectTab?.(tabId);
    onClose?.();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[9998] bg-slate-950/60 backdrop-blur-sm flex items-start justify-center pt-12 sm:pt-20 p-3"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[80dvh]"
      >
        {/* Search Input */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <FiSearch size={18} className="text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isKm
                ? "ស្វែងរក សម្ភារៈ (តម្លៃ/ស្តុក), កូនបំណុល (1–5ឆ្នាំ), ឬលេខវិក្កយបត្រ..."
                : "Search materials (price/stock), debtors (1–5yr credit), or invoice ID..."
            }
            className="flex-1 bg-transparent text-base sm:text-sm font-semibold text-slate-900 dark:text-white outline-none placeholder:text-slate-400"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <FiX size={16} />
          </button>
        </div>

        {/* Results */}
        <div className="overflow-y-auto custom-scroll p-3 space-y-4 text-xs">
          {/* Quick Jump Shortcuts */}
          {!query.trim() && (
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: "depot_pos", icon: <FiZap size={12} />, label: isKm ? "គិតលុយ POS" : "Depot POS" },
                { id: "depot_bookings", icon: <FiPhoneCall size={12} />, label: isKm ? "ការកក់ទំនិញ" : "Bookings" },
                { id: "depot_credits", icon: <FiBookOpen size={12} />, label: isKm ? "បញ្ជីជំពាក់ (១–៥ឆ្នាំ)" : "Credit Book" },
                { id: "invoices", icon: <FiFileText size={12} />, label: isKm ? "វិក្កយបត្រ & លក់" : "Quotes & Sales" },
                { id: "materials", icon: <FiLayers size={12} />, label: isKm ? "សម្ភារៈ & តម្លៃ" : "Materials" },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => jumpTo(s.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-900 hover:text-white dark:bg-slate-800 dark:hover:bg-white dark:hover:text-slate-900 font-bold text-slate-700 dark:text-slate-200 transition cursor-pointer"
                >
                  {s.icon} {s.label}
                </button>
              ))}
            </div>
          )}

          {/* Materials Price & Stock Instant Check */}
          {results.matchedMaterials.length > 0 && (
            <div className="space-y-1.5">
              <div className="px-1 text-[10.5px] font-extrabold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                <span>{isKm ? "សម្ភារៈ & តម្លៃរហ័ស" : "Materials & Live Prices"}</span>
                <button
                  type="button"
                  onClick={() => jumpTo("materials")}
                  className="text-slate-500 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-0.5 cursor-pointer"
                >
                  {isKm ? "មើលទាំងអស់" : "All"} <FiArrowRight size={11} />
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                {results.matchedMaterials.map((m) => {
                  const h = getDepotStockHealth(m);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => jumpTo("depot_pos")}
                      className="w-full p-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-start justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-extrabold text-slate-900 dark:text-white truncate">
                          {m.name} {m.spec && <span className="font-normal text-slate-400">({m.spec})</span>}
                        </div>
                        <div className="text-[10.5px] text-slate-500 flex flex-wrap gap-x-2 mt-0.5">
                          <span
                            className={`font-bold ${
                              h.status === "out"
                                ? "text-rose-600"
                                : h.status === "low"
                                  ? "text-amber-600"
                                  : "text-emerald-600"
                            }`}
                          >
                            {isKm ? "ស្តុក" : "Stock"}: {m.stock_qty} {m.base_unit}
                          </span>
                          {m.sku && <span className="font-mono">#{m.sku}</span>}
                          {Array.isArray(m.price_sections) && m.price_sections.length > 0 && (
                            <span className="truncate">
                              • {m.price_sections.slice(0, 3).map((s) => `${s.label} ${fmt(s.retail_usd)}`).join(" | ")}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="font-black text-slate-900 dark:text-white">
                          {fmt(m.retail_price_usd)}
                          <span className="text-[10px] font-normal text-slate-400">/{m.base_unit}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {isKm ? "មេជាង" : "Contr"}: {fmt(m.contractor_price_usd)} • {fmtKHR(m.retail_price_usd)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Unpaid Credit Book Accounts */}
          {results.matchedDebtors.length > 0 && (
            <div className="space-y-1.5">
              <div className="px-1 text-[10.5px] font-extrabold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                <span>{isKm ? "បញ្ជីជំពាក់ (Credit Book)" : "Credit & Debt Book"}</span>
                <button
                  type="button"
                  onClick={() => jumpTo("depot_credits")}
                  className="text-slate-500 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-0.5 cursor-pointer"
                >
                  {isKm ? "បើកសៀវភៅជំពាក់" : "Open Book"} <FiArrowRight size={11} />
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                {results.matchedDebtors.map((acc) => (
                  <button
                    key={acc.accountKey}
                    type="button"
                    onClick={() => jumpTo("depot_credits")}
                    className="w-full p-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-extrabold text-slate-900 dark:text-white truncate">
                        {acc.name}
                        {acc.oldestUnpaidDays > 0 && (
                          <span className="ml-2 text-[10px] font-bold text-rose-600 dark:text-rose-400">
                            ({formatDebtAgeHuman(acc.oldestUnpaidDays, isKm)})
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px] text-slate-500 truncate">
                        {[acc.phone, acc.siteLocation].filter(Boolean).join(" • ")}
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="font-black text-rose-600 dark:text-rose-400">
                        {fmt(acc.balanceDueUsd)}
                      </div>
                      <div className="text-[10px] text-slate-400">{fmtKHR(acc.balanceDueUsd)}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Matching Invoices */}
          {results.matchedOrders.length > 0 && (
            <div className="space-y-1.5">
              <div className="px-1 text-[10.5px] font-extrabold uppercase tracking-wider text-slate-400">
                {isKm ? "វិក្កយបត្រ" : "Invoices"}
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                {results.matchedOrders.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => jumpTo("invoices")}
                    className="w-full p-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {o.id}
                      </span>
                      <span className="ml-2 font-semibold text-slate-600 dark:text-slate-300">
                        {o.customer_name}
                      </span>
                    </div>
                    <span className="font-black tabular-nums text-slate-900 dark:text-white">
                      {fmt(o.total_usd)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {results.matchedMaterials.length === 0 &&
            results.matchedDebtors.length === 0 &&
            results.matchedOrders.length === 0 && (
              <div className="py-10 text-center text-slate-400">
                {isKm ? "រកមិនឃើញលទ្ធផលទេ" : "No matching materials, debtors, or invoices"}
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
