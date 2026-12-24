import { useState, useEffect, useRef, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FiPrinter, FiTag, FiBluetooth, FiSearch, FiCheck, FiSave } from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { depotApi } from "../services/depotApi";
import {
  connectBluetoothPrinter,
  getPrinterStatus,
  isWebBluetoothSupported,
  loadPrinterPrefs,
  printBarcodeLabelsBluetooth,
  printBarcodeSheetSystem,
} from "../../../shared/utils/thermalPrinter";

let bwipLoader = null;
let bwipCached = null;
function loadBwipJs() {
  if (!bwipLoader) {
    bwipLoader = import("bwip-js").then((mod) => {
      bwipCached = mod?.default || mod;
      return bwipCached;
    });
  }
  return bwipLoader;
}

export function getDepotMaterialBarcode(mat) {
  const cleanSku = String(mat?.sku || "").trim();
  if (cleanSku) return cleanSku;
  return `DP-${String(mat?.id || "0").padStart(4, "0")}`;
}

function DepotBarcodeCanvas({ text }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !text) return;
    let active = true;
    loadBwipJs()
      .then((bwipjs) => {
        if (!active || !canvasRef.current) return;
        bwipjs.toCanvas(canvasRef.current, {
          bcid: "code128",
          text: String(text),
          scale: 2,
          height: 9,
          includetext: true,
          textxalign: "center",
          textsize: 9,
          paddingwidth: 4,
          paddingheight: 2,
          backgroundcolor: "ffffff",
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [text]);

  return (
    <canvas
      ref={canvasRef}
      className="max-w-full w-auto h-auto mx-auto block"
      style={{ maxHeight: 52 }}
    />
  );
}

/**
 * Lazy-loaded Barcode Price Sticker Printer for Sokleang Depot hardware bins & shelves
 * (nails, locks, PVC fittings, faucets, tools without factory barcodes).
 */
export default function DepotBarcodeLabelsModal({
  open,
  onClose,
  materials = [],
  initialMaterialId = null,
  depotSettings = null,
  actorEmail = "",
  onSkusSaved,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [search, setSearch] = useState("");
  const [selectedMap, setSelectedMap] = useState({});
  const [copiesMap, setCopiesMap] = useState({});
  const [labelWidth, setLabelWidth] = useState("shelf"); // "shelf" | "compact" | "40x30" | "50x30" | "58mm"
  const [priceTier, setPriceTier] = useState("retail"); // "retail" | "contractor"
  const [showStoreName, setShowStoreName] = useState(true);
  const [showSpec, setShowSpec] = useState(true);
  const [showKhr, setShowKhr] = useState(true);
  const [printingSys, setPrintingSys] = useState(false);
  const [printingBt, setPrintingBt] = useState(false);
  const [savingSkus, setSavingSkus] = useState(false);
  const [printerStatus, setPrinterStatus] = useState(() => getPrinterStatus());

  const btSupported = isWebBluetoothSupported();
  const storeName = depotSettings?.depot_name_en || "SOKLEANG DEPOT";

  useEffect(() => {
    const syncPrinter = () => setPrinterStatus(getPrinterStatus());
    window.addEventListener("thermal-printer-changed", syncPrinter);
    return () => window.removeEventListener("thermal-printer-changed", syncPrinter);
  }, []);

  useEffect(() => {
    if (!open) return;
    loadBwipJs().catch(() => {});
    setSearch("");
    const initSel = {};
    const initCopies = {};
    if (initialMaterialId) {
      initSel[initialMaterialId] = true;
      initCopies[initialMaterialId] = 2;
    } else {
      materials.slice(0, 12).forEach((m) => {
        initSel[m.id] = true;
        initCopies[m.id] = 1;
      });
    }
    setSelectedMap(initSel);
    setCopiesMap(initCopies);
  }, [open, initialMaterialId, materials]);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return materials;
    return materials.filter((m) =>
      `${m.name || ""} ${m.sku || ""} ${m.spec || ""} ${m.category || ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [materials, search]);

  const selectedMaterials = useMemo(
    () => materials.filter((m) => selectedMap[m.id]),
    [materials, selectedMap],
  );

  const missingSkuSelected = useMemo(
    () => selectedMaterials.filter((m) => !String(m.sku || "").trim()),
    [selectedMaterials],
  );

  const expandedLabels = useMemo(() => {
    const list = [];
    for (const m of selectedMaterials) {
      const count = Math.min(30, Math.max(1, parseInt(copiesMap[m.id] || 1, 10) || 1));
      const code = getDepotMaterialBarcode(m);
      const price =
        priceTier === "contractor"
          ? Number(m.contractor_price_usd ?? m.retail_price_usd ?? 0)
          : Number(m.retail_price_usd ?? 0);
      const sizeStr = [m.spec, m.base_unit ? `/ ${m.base_unit}` : ""].filter(Boolean).join(" ");
      for (let i = 0; i < count; i += 1) {
        list.push({
          key: `${m.id}-${i}`,
          product: { id: m.id, name: m.name, price },
          code,
          sizeStr,
        });
      }
    }
    return list;
  }, [selectedMaterials, copiesMap, priceTier]);

  const handleSaveMissingSkus = async () => {
    if (!missingSkuSelected.length || savingSkus) return;
    setSavingSkus(true);
    try {
      await Promise.all(
        missingSkuSelected.map((m) =>
          depotApi.updateMaterial(m.id, { sku: getDepotMaterialBarcode(m) }, actorEmail),
        ),
      );
      triggerToast?.(
        isKm
          ? `បានរក្សាទុកកូដបាកូដស្វ័យប្រវត្តិ ${missingSkuSelected.length} មុខ — អាចស្កេនលើ POS បានភ្លាមៗ!`
          : `Saved auto-SKUs for ${missingSkuSelected.length} item(s) — ready for POS barcode scan!`,
        "success",
      );
      onSkusSaved?.();
    } finally {
      setSavingSkus(false);
    }
  };

  const renderAndPrintSystem = (bwipjs) => {
    const uniqueCodes = Array.from(new Set(expandedLabels.map((l) => l.code)));
    const renderedImages = new Map();
    for (const code of uniqueCodes) {
      const offscreen = document.createElement("canvas");
      try {
        bwipjs.toCanvas(offscreen, {
          bcid: "code128",
          text: String(code),
          scale: 3,
          height: 11,
          includetext: true,
          textxalign: "center",
          textsize: 10,
          paddingwidth: 6,
          paddingheight: 2,
          backgroundcolor: "ffffff",
        });
        renderedImages.set(code, offscreen.toDataURL("image/png"));
      } catch {
        // Text fallback handled automatically
      }
    }
    printBarcodeSheetSystem({
      labels: expandedLabels,
      labelWidth,
      showStoreName,
      storeName,
      showSize: showSpec,
      showKhr,
      renderedImages,
    });
  };

  const handlePrintSystem = () => {
    if (!expandedLabels.length || printingSys) return;
    if (bwipCached) {
      renderAndPrintSystem(bwipCached);
      return;
    }
    setPrintingSys(true);
    loadBwipJs()
      .then((bwipjs) => renderAndPrintSystem(bwipjs))
      .finally(() => setPrintingSys(false));
  };

  const handlePrintBluetooth = async () => {
    if (!expandedLabels.length || printingBt) return;
    setPrintingBt(true);
    try {
      if (!getPrinterStatus().connected) {
        await connectBluetoothPrinter();
        setPrinterStatus(getPrinterStatus());
      }
      const bwipjs = bwipCached || (await loadBwipJs());
      const prefs = loadPrinterPrefs();
      await printBarcodeLabelsBluetooth(expandedLabels, {
        showStoreName,
        storeName,
        showSize: showSpec,
        showKhr,
        paperWidth: prefs.paperWidth || "58mm",
        bwipjs,
      });
      triggerToast?.(
        isKm
          ? `បានបោះពុម្ពស្លាកបាកូដ ${expandedLabels.length} សន្លឹកតាម Bluetooth!`
          : `Printed ${expandedLabels.length} barcode label(s) via Bluetooth!`,
        "success",
      );
    } catch (err) {
      if (err?.name !== "NotFoundError") {
        triggerToast?.(err?.message || "Bluetooth print failed", "error");
      }
    } finally {
      setPrintingBt(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={
        isKm
          ? "បោះពុម្ពស្លាកបាកូដ & តម្លៃសម្រាប់ធ្នើរដេប៉ូ"
          : "Sokleang Depot — Barcode & Shelf Price Stickers"
      }
      subtitle={
        isKm
          ? "បិទលើកេសដែកគោល សោ ទុយោ និងឧបករណ៍ជាង ដើម្បីស្កេនលក់រហ័សលើ Depot POS"
          : "Print CODE128 stickers for nails, locks, fittings & tools for fast Depot POS camera scanning"
      }
    >
      <div className="space-y-4 text-xs sm:text-sm">
        {/* Missing SKU Auto-Assign Helper */}
        {missingSkuSelected.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-amber-900 dark:text-amber-200">
              {isKm
                ? `សម្ភារៈ ${missingSkuSelected.length} មុខមិនទាន់មានកូដ SKU ទេ — រក្សាទុកកូដស្វ័យប្រវត្តិ (DP-XXXX) ដើម្បីស្កេនលើ POS បានភ្លាម!`
                : `${missingSkuSelected.length} selected item(s) have no SKU yet — save auto-SKUs (DP-XXXX) so POS scans them!`}
            </span>
            <Button
              small
              variant="secondary"
              disabled={savingSkus}
              onClick={handleSaveMissingSkus}
            >
              <FiSave size={13} />{" "}
              {savingSkus
                ? isKm
                  ? "កំពុងរក្សាទុក..."
                  : "Saving..."
                : isKm
                  ? "រក្សាទុកកូដ SKU ស្វ័យប្រវត្តិ"
                  : "Save Auto-SKUs"}
            </Button>
          </div>
        )}

        {/* Controls: Paper Size, Price Tier & Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
          <div className="sm:col-span-5">
            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
              {isKm ? "ទំហំក្រដាសស្ទីគ័រ (Label Size)" : "Sticker / Paper Layout"}
            </label>
            <select
              value={labelWidth}
              onChange={(e) => setLabelWidth(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold outline-none"
            >
              <option value="shelf">{isKm ? "ក្រដាស A4 — ៣ ជួរ (ធ្នើរធំ)" : "A4 Sheet — 3 Columns (Shelf)"}</option>
              <option value="compact">{isKm ? "ក្រដាស A4 — ៤ ជួរ (តូចល្មម)" : "A4 Sheet — 4 Columns (Compact)"}</option>
              <option value="40x30">{isKm ? "ម៉ាស៊ីនស្ទីគ័រ Thermal 40×30mm" : "Thermal Sticker 40×30mm"}</option>
              <option value="50x30">{isKm ? "ម៉ាស៊ីនស្ទីគ័រ Thermal 50×30mm" : "Thermal Sticker 50×30mm"}</option>
              <option value="58mm">{isKm ? "ក្រដាសរមូរ Thermal 58mm" : "Thermal Roll 58mm"}</option>
            </select>
          </div>

          <div className="sm:col-span-3">
            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
              {isKm ? "តម្លៃលើស្លាក" : "Price on Sticker"}
            </label>
            <select
              value={priceTier}
              onChange={(e) => setPriceTier(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold outline-none"
            >
              <option value="retail">{isKm ? "តម្លៃលក់រាយ (Retail)" : "Retail Price"}</option>
              <option value="contractor">{isKm ? "តម្លៃមេជាង (Contractor)" : "Contractor Price"}</option>
            </select>
          </div>

          <div className="sm:col-span-4 flex flex-wrap items-center gap-3 pt-1 sm:pt-4 font-bold text-slate-700 dark:text-slate-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showStoreName}
                onChange={(e) => setShowStoreName(e.target.checked)}
                className="accent-slate-900 dark:accent-white"
              />
              {isKm ? "ឈ្មោះដេប៉ូ" : "Depot Name"}
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showSpec}
                onChange={(e) => setShowSpec(e.target.checked)}
                className="accent-slate-900 dark:accent-white"
              />
              {isKm ? "ទំហំ/ឯកតា" : "Unit/Spec"}
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showKhr}
                onChange={(e) => setShowKhr(e.target.checked)}
                className="accent-slate-900 dark:accent-white"
              />
              KHR (៛)
            </label>
          </div>
        </div>

        {/* Material Selector + Copies */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-48">
              <FiSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isKm ? "ស្វែងរកសម្ភារៈ..." : "Filter materials..."}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs outline-none"
              />
            </div>
            <div className="flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  const all = {};
                  filteredList.forEach((m) => (all[m.id] = true));
                  setSelectedMap(all);
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                {isKm ? "ជ្រើសទាំងអស់" : "Select All"}
              </button>
              <button
                type="button"
                onClick={() => setSelectedMap({})}
                className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold text-slate-500 cursor-pointer"
              >
                {isKm ? "ដកចេញ" : "Clear"}
              </button>
            </div>
          </div>

          <div className="max-h-44 overflow-y-auto custom-scroll rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {filteredList.map((m) => {
              const checked = Boolean(selectedMap[m.id]);
              const code = getDepotMaterialBarcode(m);
              const price =
                priceTier === "contractor"
                  ? Number(m.contractor_price_usd ?? m.retail_price_usd ?? 0)
                  : Number(m.retail_price_usd ?? 0);
              return (
                <div
                  key={m.id}
                  className={`px-3 py-2 flex items-center justify-between gap-2 ${
                    checked ? "bg-slate-50 dark:bg-slate-800/40" : ""
                  }`}
                >
                  <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedMap((prev) => ({ ...prev, [m.id]: e.target.checked }))
                      }
                      className="accent-slate-900 dark:accent-white"
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white truncate">
                        {m.name}
                      </div>
                      <div className="text-[10.5px] text-slate-500 flex items-center gap-2">
                        <span className="font-mono">{code}</span>
                        <span>• {fmt(price)} / {m.base_unit}</span>
                      </div>
                    </div>
                  </label>
                  {checked && (
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[10.5px] text-slate-400 font-bold">
                        {isKm ? "ចំនួន:" : "Qty:"}
                      </span>
                      <input
                        type="number"
                        min="1"
                        max="30"
                        value={copiesMap[m.id] || 1}
                        onChange={(e) =>
                          setCopiesMap((prev) => ({ ...prev, [m.id]: e.target.value }))
                        }
                        className="w-14 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-center font-extrabold"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Live Sticker Preview (First 6) */}
        {expandedLabels.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1.5">
              <FiTag size={12} />
              {isKm
                ? `មើលជាមុន (${expandedLabels.length} ស្លាកសរុប)`
                : `Live Sticker Preview (${expandedLabels.length} labels total)`}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {expandedLabels.slice(0, 6).map((lbl) => (
                <div
                  key={lbl.key}
                  className="p-2.5 rounded-xl bg-white border border-dashed border-slate-300 text-center text-slate-900 space-y-0.5"
                >
                  {showStoreName && (
                    <div className="text-[9px] font-extrabold tracking-wider text-slate-500 uppercase">
                      {storeName}
                    </div>
                  )}
                  <div className="text-[11px] font-extrabold truncate">{lbl.product.name}</div>
                  {showSpec && lbl.sizeStr && (
                    <div className="text-[9.5px] text-slate-500 truncate">{lbl.sizeStr}</div>
                  )}
                  <div className="text-xs font-black">
                    {fmt(lbl.product.price)}{" "}
                    {showKhr && (
                      <span className="text-[9.5px] font-semibold text-slate-500">
                        ({fmtKHR(lbl.product.price)})
                      </span>
                    )}
                  </div>
                  <DepotBarcodeCanvas text={lbl.code} />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Print Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="text-xs font-bold text-slate-500">
            <FiCheck className="inline mr-1 text-emerald-600" />
            {expandedLabels.length} {isKm ? "ស្លាកត្រៀមបោះពុម្ព" : "label(s) ready"}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={onClose}>
              {isKm ? "បិទ" : "Close"}
            </Button>
            {btSupported && (
              <Button
                variant="secondary"
                disabled={!expandedLabels.length || printingBt}
                onClick={handlePrintBluetooth}
              >
                <FiBluetooth size={14} />{" "}
                {printingBt
                  ? "..."
                  : printerStatus.connected
                    ? isKm
                      ? "ព្រីន Bluetooth"
                      : "Bluetooth Print"
                    : isKm
                      ? "ភ្ជាប់ & ព្រីន BT"
                      : "Connect & Print BT"}
              </Button>
            )}
            <Button
              disabled={!expandedLabels.length || printingSys}
              onClick={handlePrintSystem}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              <FiPrinter size={14} />{" "}
              {isKm
                ? `បោះពុម្ពស្លាក (${expandedLabels.length})`
                : `Print Stickers (${expandedLabels.length})`}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
