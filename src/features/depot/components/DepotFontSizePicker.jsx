import { useTranslation } from "react-i18next";
import { FiType, FiMinus, FiPlus } from "react-icons/fi";
import {
  DEPOT_PRINT_FONT_PRESETS,
  clampPrintFontScale,
} from "../utils/depotSettings";

/**
 * Clean 1-Tap Invoice & Credit Print Font Size Control (S / M / L / XL + A- / A+ fine steps).
 * Makes printed Khmer A4/A5 invoices, statements, and debt agreements effortless to read for older customers.
 */
export default function DepotFontSizePicker({
  value = 1.0,
  onChange,
  compact = false,
  disabled = false,
  showHint = false,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");
  const scale = clampPrintFontScale(value, 1.0);
  const pct = Math.round(scale * 100);

  const stepScale = (delta) => {
    const next = clampPrintFontScale(Math.round((scale + delta) * 20) / 20, 1.0);
    onChange?.(next);
  };

  if (compact) {
    return (
      <div
        className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
        title={
          isKm
            ? "កំណត់ទំហំអក្សរវិក្កយបត្របោះពុម្ព (L / XL ងាយអានសម្រាប់មនុស្សចាស់)"
            : "Set printed invoice & agreement font size (L / XL for easier reading)"
        }
      >
        <FiType size={12} className="text-slate-500 shrink-0" />
        <span className="hidden sm:inline text-[10.5px] font-bold text-slate-500 mr-0.5">
          {isKm ? "អក្សរ:" : "Font:"}
        </span>
        {DEPOT_PRINT_FONT_PRESETS.map((p) => {
          const active = Math.abs(scale - p.scale) <= 0.03;
          return (
            <button
              key={p.id}
              type="button"
              disabled={disabled}
              onClick={() => onChange?.(p.scale)}
              className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-extrabold transition cursor-pointer disabled:opacity-50 ${
                active
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              {p.short}
            </button>
          );
        })}
        <span className="text-[10px] font-mono font-bold text-slate-400 pl-0.5 tabular-nums">
          {pct}%
        </span>
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100">
          <FiType size={14} className="text-slate-600 dark:text-slate-300" />
          <span>
            {isKm
              ? "ទំហំអក្សរវិក្កយបត្រ & លិខិតបំណុលពេលបោះពុម្ព"
              : "Print Font Size (Invoices & Debt Agreements)"}
          </span>
        </div>
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={disabled || scale <= 0.85}
            onClick={() => stepScale(-0.05)}
            className="w-7 h-7 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:border-slate-400 disabled:opacity-40 cursor-pointer"
            title={isKm ? "បន្ថយទំហំអក្សរ 5%" : "Decrease font 5%"}
          >
            <FiMinus size={12} />
          </button>
          <span className="min-w-12 text-center text-xs font-mono font-black text-slate-900 dark:text-white tabular-nums">
            {pct}%
          </span>
          <button
            type="button"
            disabled={disabled || scale >= 1.4}
            onClick={() => stepScale(0.05)}
            className="w-7 h-7 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:border-slate-400 disabled:opacity-40 cursor-pointer"
            title={isKm ? "បង្កើនទំហំអក្សរ 5%" : "Increase font 5%"}
          >
            <FiPlus size={12} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {DEPOT_PRINT_FONT_PRESETS.map((p) => {
          const active = Math.abs(scale - p.scale) <= 0.03;
          return (
            <button
              key={p.id}
              type="button"
              disabled={disabled}
              onClick={() => onChange?.(p.scale)}
              className={`px-2.5 py-2 rounded-xl border text-xs font-extrabold transition cursor-pointer disabled:opacity-50 ${
                active
                  ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white shadow-sm"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-400"
              }`}
            >
              {isKm ? p.labelKm : p.labelEn}
            </button>
          );
        })}
      </div>

      {showHint && (
        <div className="text-[11px] text-slate-500 dark:text-slate-400">
          {isKm
            ? "ណែនាំ៖ ជ្រើស «ធំ (L)» ឬ «ធំពិសេស (XL)» ដើម្បីឱ្យអតិថិជនវ័យចំណាស់អានលិខិតជំពាក់ និងវិក្កយបត្របានច្បាស់ងាយស្រួល។"
            : "Tip: Choose Large (L) or Extra Large (XL) so older customers can read printed Khmer credit agreements and invoices comfortably."}
        </div>
      )}
    </div>
  );
}
