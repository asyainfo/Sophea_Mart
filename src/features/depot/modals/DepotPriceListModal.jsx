import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FiPrinter, FiImage, FiCopy, FiCheck, FiList, FiTag, FiUsers } from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { DEPOT_CATEGORIES } from "../data/depotCategories";
import {
  formatDepotPriceListText,
  printDepotPriceList,
  shareOrDownloadDepotPriceListImage,
} from "../utils/printer/reportsAndCatalog";
import { fmt, fmtKHR } from "../../../shared/utils/currency";

/**
 * Executive Daily Price List Sheet Exporter for Sokleang Depot.
 * Lets the owner generate & share Retail or Contractor price sheets (A4 Print, High-DPI PNG, or Text)
 * whenever cement, rebar, sand, or PVC pipe prices change.
 */
export default function DepotPriceListModal({
  open,
  onClose,
  materials = [],
  depotSettings = null,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [tier, setTier] = useState("retail"); // "retail" | "contractor"
  const [catFilter, setCatFilter] = useState("all");
  const [showSections, setShowSections] = useState(true);
  const [showStock, setShowStock] = useState(false);
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [sharingPng, setSharingPng] = useState(false);
  const [copied, setCopied] = useState(false);

  const presentCategories = useMemo(() => {
    const set = new Set(materials.map((m) => m.category).filter(Boolean));
    return DEPOT_CATEGORIES.filter((c) => set.has(c.dbValue));
  }, [materials]);

  const filteredMaterials = useMemo(() => {
    return materials.filter((m) => {
      if (m.is_active === false) return false;
      if (catFilter !== "all" && m.category !== catFilter) return false;
      if (onlyInStock && Number(m.stock_qty || 0) <= 0) return false;
      return true;
    });
  }, [materials, catFilter, onlyInStock]);

  const handleSharePng = async () => {
    if (!filteredMaterials.length || sharingPng) return;
    setSharingPng(true);
    try {
      const res = await shareOrDownloadDepotPriceListImage({
        materials: filteredMaterials,
        tier,
        showSections,
        depotSettings,
      });
      if (res.shared) {
        triggerToast?.(
          isKm ? "បានបើកផ្ទាំងចែករំលែកតារាងតម្លៃ PNG!" : "Opened share sheet for Price List PNG!",
          "success",
        );
      } else if (res.downloaded) {
        triggerToast?.(
          isKm ? "បានទាញយករូបភាពតារាងតម្លៃ (PNG)!" : "Downloaded Price List PNG!",
          "success",
        );
      }
    } finally {
      setSharingPng(false);
    }
  };

  const handleCopyText = async () => {
    if (!filteredMaterials.length) return;
    try {
      const txt = formatDepotPriceListText({
        materials: filteredMaterials,
        tier,
        showSections,
        depotSettings,
      });
      await navigator.clipboard.writeText(txt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      triggerToast?.(
        isKm ? "បានចម្លងតារាងតម្លៃជាអត្ថបទ — អាចបិទផ្ញើលើ Telegram / Messenger បានភ្លាម!" : "Copied price list text!",
        "success",
      );
    } catch {
      triggerToast?.("Clipboard unavailable", "error");
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={
        isKm
          ? "តារាងតម្លៃសម្ភារៈប្រចាំថ្ងៃ (Price List A4 / PNG)"
          : "Sokleang Depot — Daily Price List Export"
      }
      subtitle={
        isKm
          ? "បោះពុម្ព A4 ឬផ្ញើរូបភាព PNG ជូនមេជាង និងអតិថិជនពេលតម្លៃដែក/ស៊ីម៉ង់ត៍ប្រែប្រួល"
          : "Print A4 or share a crisp PNG price sheet directly to contractors & customers"
      }
    >
      <div className="space-y-4 text-xs sm:text-sm">
        {/* Tier & Category Controls */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTier("retail")}
              className={`py-2 px-3 rounded-xl text-xs font-extrabold border transition cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                tier === "retail"
                  ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              }`}
            >
              <FiTag size={13} /> {isKm ? "តារាងតម្លៃលក់រាយ (Retail)" : "Retail Price List"}
            </button>
            <button
              type="button"
              onClick={() => setTier("contractor")}
              className={`py-2 px-3 rounded-xl text-xs font-extrabold border transition cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                tier === "contractor"
                  ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              }`}
            >
              <FiUsers size={13} /> {isKm ? "តារាងតម្លៃមេជាង (Contractor)" : "Contractor Price List"}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCatFilter("all")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                catFilter === "all"
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              }`}
            >
              {isKm ? `ទាំងអស់ (${materials.length})` : `All (${materials.length})`}
            </button>
            {presentCategories.map((c) => (
              <button
                key={c.dbValue}
                type="button"
                onClick={() => setCatFilter(c.dbValue)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  catFilter === c.dbValue
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                    : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                }`}
              >
                {isKm ? c.km : c.en}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-bold text-slate-600 dark:text-slate-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showSections}
                onChange={(e) => setShowSections(e.target.checked)}
                className="accent-slate-900 dark:accent-white"
              />
              {isKm ? "បង្ហាញតម្លៃតាមខ្នាត (0.5kg / 1m / 1m³)" : "Include measurement sections"}
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyInStock}
                onChange={(e) => setOnlyInStock(e.target.checked)}
                className="accent-slate-900 dark:accent-white"
              />
              {isKm ? "តែទំនិញមានស្តុក" : "In-stock only"}
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showStock}
                onChange={(e) => setShowStock(e.target.checked)}
                className="accent-slate-900 dark:accent-white"
              />
              {isKm ? "បង្ហាញចំនួនស្តុក (A4)" : "Show stock qty (A4)"}
            </label>
          </div>
        </div>

        {/* Live Preview List */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] font-bold text-slate-500">
            <span className="flex items-center gap-1.5">
              <FiList size={12} />
              {isKm
                ? `មើលជាមុន៖ ${filteredMaterials.length} មុខសម្ភារៈ`
                : `Preview: ${filteredMaterials.length} materials`}
            </span>
            <span>
              {tier === "contractor"
                ? isKm
                  ? "តម្លៃមេជាង"
                  : "Contractor"
                : isKm
                  ? "តម្លៃលក់រាយ"
                  : "Retail"}
            </span>
          </div>
          <div className="max-h-60 overflow-y-auto custom-scroll divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {filteredMaterials.length === 0 ? (
              <div className="p-6 text-center text-slate-400">
                {isKm ? "គ្មានសម្ភារៈត្រូវនឹងជម្រើសនេះទេ" : "No materials match these filters"}
              </div>
            ) : (
              filteredMaterials.map((m, idx) => {
                const price =
                  tier === "contractor"
                    ? Number(m.contractor_price_usd ?? m.retail_price_usd ?? 0)
                    : Number(m.retail_price_usd ?? 0);
                return (
                  <div
                    key={m.id}
                    className="px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white truncate">
                        <span className="text-slate-400 mr-1.5">{idx + 1}.</span>
                        {m.name}
                        {m.spec && (
                          <span className="font-normal text-slate-500 ml-1">({m.spec})</span>
                        )}
                      </div>
                      {showSections && Array.isArray(m.price_sections) && m.price_sections.length > 0 && (
                        <div className="text-[10.5px] text-slate-500 truncate mt-0.5">
                          {m.price_sections
                            .slice(0, 4)
                            .map((s) => {
                              const sp =
                                tier === "contractor"
                                  ? Number(s.contractor_usd ?? s.retail_usd ?? 0)
                                  : Number(s.retail_usd ?? 0);
                              return `${s.label}: ${fmt(sp)}`;
                            })
                            .join(" • ")}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="font-black text-slate-900 dark:text-white">
                        {fmt(price)}{" "}
                        <span className="text-[10.5px] font-semibold text-slate-400">
                          / {m.base_unit}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-400">{fmtKHR(price)}</div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Export Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <Button variant="secondary" onClick={onClose}>
            {isKm ? "បិទ" : "Close"}
          </Button>
          <Button
            variant="secondary"
            disabled={!filteredMaterials.length}
            onClick={handleCopyText}
          >
            {copied ? <FiCheck size={14} /> : <FiCopy size={14} />}{" "}
            {copied ? (isKm ? "បានចម្លង" : "Copied") : isKm ? "ចម្លងអត្ថបទ" : "Copy Text"}
          </Button>
          <Button
            variant="secondary"
            disabled={!filteredMaterials.length || sharingPng}
            onClick={handleSharePng}
          >
            <FiImage size={14} />{" "}
            {sharingPng ? "..." : isKm ? "ផ្ញើរូបភាព PNG" : "Share PNG"}
          </Button>
          <Button
            disabled={!filteredMaterials.length}
            onClick={() =>
              printDepotPriceList({
                materials: filteredMaterials,
                tier,
                showSections,
                showStock,
                depotSettings,
              })
            }
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiPrinter size={14} /> {isKm ? "បោះពុម្ព A4" : "Print A4"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
