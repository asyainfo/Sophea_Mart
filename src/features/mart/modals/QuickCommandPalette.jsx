import { useState, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  FiSearch,
  FiX,
  FiImage,
  FiEdit2,
  FiEye,
  FiTag,
  FiBox,
} from "react-icons/fi";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import {
  normalizeImageUrl,
  normalizeTagList,
  getStockHealth,
} from "../utils/product";
import {
  getCategoryLabel,
  getCategorySearchString,
  getCategoryBadgeClass,
} from "../data/categories";

export default function QuickCommandPalette({
  open,
  onClose,
  products = [],
  isAdmin = false,
  onInspectProduct,
  onEditProduct,
}) {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const lang = i18n.language || "en";

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Show low-stock items & first items immediately for instant glance
      return [...products]
        .sort((a, b) => Number(a.stock || 0) - Number(b.stock || 0))
        .slice(0, 12);
    }

    return products
      .filter((p) => {
        const sizeText = normalizeTagList(p.sizes).join(" ").toLowerCase();
        const varText = normalizeTagList(p.variants).join(" ").toLowerCase();
        const catText = getCategorySearchString(p.category);
        return (
          String(p.name || "").toLowerCase().includes(q) ||
          String(p.barcode || "").toLowerCase().includes(q) ||
          String(p.case_barcode || "").toLowerCase().includes(q) ||
          String(p.id || "").toLowerCase().includes(q) ||
          catText.includes(q) ||
          sizeText.includes(q) ||
          varText.includes(q)
        );
      })
      .slice(0, 20);
  }, [products, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) =>
          matches.length ? (prev + 1) % matches.length : 0,
        );
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) =>
          matches.length ? (prev - 1 + matches.length) % matches.length : 0,
        );
      } else if (e.key === "Enter" && matches[activeIndex]) {
        e.preventDefault();
        onInspectProduct?.(matches[activeIndex]);
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, matches, activeIndex, onClose, onInspectProduct]);

  if (!open) return null;

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[10000] bg-slate-950/60 backdrop-blur-sm flex items-start justify-center pt-[8vh] px-3 sm:px-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100"
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-100 dark:border-slate-800">
          <FiSearch size={19} className="text-blue-600 dark:text-blue-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              lang.startsWith("km")
                ? "ស្វែងរករហ័ស៖ ឈ្មោះ បាកូដ ប្រភេទ ឬទំហំ (ឧ. 330ml, ភេសជ្ជៈ)..."
                : "Quick lookup: name, barcode, category (EN/KM), or size (e.g. 330ml)..."
            }
            className="flex-1 bg-transparent text-base outline-none text-slate-900 dark:text-white placeholder:text-slate-400 min-w-0"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <FiX size={16} />
            </button>
          )}
          <kbd className="hidden sm:inline-flex items-center px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-[60dvh] overflow-y-auto custom-scroll divide-y divide-slate-100 dark:divide-slate-800/80">
          {matches.length === 0 ? (
            <div className="py-12 text-center text-slate-400 dark:text-slate-500">
              <FiBox size={32} className="mx-auto mb-2 opacity-40" />
              <p className="text-sm font-medium">
                {t("command_palette.no_matches", "No matching products found")}
              </p>
              <p className="text-xs mt-0.5">
                {t(
                  "command_palette.no_matches_hint",
                  "Try searching by barcode, English/Khmer category, or size",
                )}
              </p>
            </div>
          ) : (
            matches.map((p, idx) => {
              const imgUrl = normalizeImageUrl(p);
              const sizes = normalizeTagList(p.sizes);
              const health = getStockHealth(p);
              const isSelected = idx === activeIndex;

              const stockChip =
                health.status === "hidden"
                  ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                  : health.status === "out"
                    ? "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                    : health.status === "low"
                      ? "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                      : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300";

              return (
                <div
                  key={p.id}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onInspectProduct?.(p);
                    onClose();
                  }}
                  className={`flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors ${
                    isSelected
                      ? "bg-blue-50/80 dark:bg-blue-500/10"
                      : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  }`}
                >
                  <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0">
                    {imgUrl ? (
                      <img
                        src={imgUrl}
                        alt={p.name}
                        className="w-full h-full object-contain p-1 bg-white dark:bg-slate-900"
                      />
                    ) : (
                      <FiImage className="text-slate-400" size={18} />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                        {p.name}
                      </span>
                      {p.barcode && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                          <FiTag size={10} /> {p.barcode}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ring-1 ring-inset ${getCategoryBadgeClass(p.category)}`}
                      >
                        {getCategoryLabel(p.category, lang)}
                      </span>
                      {sizes.slice(0, 3).map((sz) => (
                        <span
                          key={sz}
                          className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300"
                        >
                          {sz}
                        </span>
                      ))}
                      <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${stockChip}`}>
                        {health.status === "hidden"
                          ? t("products_table.hidden", "Hidden")
                          : health.status === "out"
                            ? t("command_palette.out_zero", "Out (0)")
                            : `${t("command_palette.stock_label", "Stock")}: ${health.qty}`}
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-sm font-extrabold text-blue-600 dark:text-blue-400">
                      {fmt(p.price)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {fmtKHR(p.price)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspectProduct?.(p);
                        onClose();
                      }}
                      title="Inspect photo & details"
                      className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      <FiEye size={14} />
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditProduct?.(p);
                          onClose();
                        }}
                        title="Edit product"
                        className="p-2 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 text-blue-600 dark:text-blue-400 cursor-pointer"
                      >
                        <FiEdit2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            {query
              ? t("command_palette.matches_shown", "{{count}} matches shown", {
                  count: matches.length,
                })
              : t(
                  "command_palette.lowest_stock_hint",
                  "Showing lowest-stock items first",
                )}
          </span>
          <span className="hidden sm:inline">
            {t(
              "command_palette.kbd_hint",
              "↑↓ navigate • Enter inspect • ⌘K / / toggle",
            )}
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
