import { useState, useEffect, useRef, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FiPrinter, FiTag, FiBluetooth } from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { normalizeTagList } from "../utils/product";
import {
  connectBluetoothPrinter,
  getPrinterStatus,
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

function BarcodeCanvas({ text }) {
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
      .catch(() => {
        // Ignore invalid barcode characters
      });
    return () => {
      active = false;
    };
  }, [text]);

  return (
    <canvas
      ref={canvasRef}
      className="max-w-full w-auto h-auto mx-auto block"
      style={{ maxHeight: 56 }}
    />
  );
}

export default function BarcodeLabelPrinter({ open, onClose, products = [] }) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");
  const [copiesMap, setCopiesMap] = useState({});
  const [showStoreName, setShowStoreName] = useState(true);
  const [showSize, setShowSize] = useState(true);
  const [showKhr, setShowKhr] = useState(true);
  // "40x30" | "50x30" | "58mm" | "shelf" (3-col A4) | "compact" (4-col A4)
  const [labelWidth, setLabelWidth] = useState("shelf");
  const [printingSys, setPrintingSys] = useState(false);
  const [printingBt, setPrintingBt] = useState(false);
  const [printerStatus, setPrinterStatus] = useState(() => getPrinterStatus());

  useEffect(() => {
    const syncPrinter = () => setPrinterStatus(getPrinterStatus());
    window.addEventListener("thermal-printer-changed", syncPrinter);
    return () => window.removeEventListener("thermal-printer-changed", syncPrinter);
  }, []);

  useEffect(() => {
    if (!open) return;
    loadBwipJs().catch(() => {});
    const init = {};
    products.forEach((p) => {
      init[p.id] = 1;
    });
    setCopiesMap(init);
  }, [open, products]);

  const expandedLabels = useMemo(() => {
    const list = [];
    for (const p of products) {
      const count = Math.min(30, Math.max(1, parseInt(copiesMap[p.id] || 1, 10) || 1));
      const code = String(p.barcode || "").trim() || String(p.id).padStart(4, "0");
      const sizeStr = normalizeTagList(p.sizes).join(", ");
      for (let i = 0; i < count; i += 1) {
        list.push({ key: `${p.id}-${i}`, product: p, code, sizeStr });
      }
    }
    return list;
  }, [products, copiesMap]);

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
        // Leave text fallback if barcode encoding throws
      }
    }

    printBarcodeSheetSystem({
      labels: expandedLabels,
      labelWidth,
      showStoreName,
      showSize,
      showKhr,
      renderedImages,
    });
  };

  const handlePrintSystem = () => {
    if (!expandedLabels.length || printingSys) return;
    // Keep print 100% synchronous when bwip-js is already preloaded so iOS/Android tap gesture stays valid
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
      }
      const bwipjs = await loadBwipJs();
      const paperWidth =
        labelWidth === "shelf" || labelWidth === "compact"
          ? loadPrinterPrefs().paperWidth || "58mm"
          : "58mm";
      await printBarcodeLabelsBluetooth(expandedLabels, {
        showStoreName,
        showSize,
        showKhr,
        paperWidth,
        bwipjs,
      });
      window.dispatchEvent(
        new CustomEvent("global-toast", {
          detail: {
            message: isKm
              ? `បានបោះពុម្ពស្លាកបាកូដ ${expandedLabels.length} តាម Bluetooth!`
              : `Printed ${expandedLabels.length} barcode label(s) via Bluetooth!`,
            type: "success",
          },
        }),
      );
    } catch (err) {
      if (err?.name !== "NotFoundError") {
        window.dispatchEvent(
          new CustomEvent("global-toast", {
            detail: {
              message: err?.message || "Bluetooth barcode print failed",
              type: "error",
            },
          }),
        );
      }
    } finally {
      setPrintingBt(false);
    }
  };

  if (!open) return null;

  const isThermalRollMode =
    labelWidth === "40x30" || labelWidth === "50x30" || labelWidth === "58mm";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isKm ? "បោះពុម្ពស្លាកតម្លៃ និងបាកូដ" : "Printable Shelf Price & Barcode Labels"}
      subtitle={
        isKm
          ? `${products.length} ផលិតផល • ស្លាកសរុប ${expandedLabels.length}`
          : `${products.length} product(s) • ${expandedLabels.length} total label(s)`
      }
      size="xl"
    >
      <div className="space-y-4">
        {/* Options Toolbar */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={showStoreName}
                onChange={(e) => setShowStoreName(e.target.checked)}
                className="accent-blue-600"
              />
              {isKm ? "ឈ្មោះហាង" : "Store Name"}
            </label>
            <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={showSize}
                onChange={(e) => setShowSize(e.target.checked)}
                className="accent-blue-600"
              />
              {isKm ? "ទំហំ" : "Size"}
            </label>
            <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={showKhr}
                onChange={(e) => setShowKhr(e.target.checked)}
                className="accent-blue-600"
              />
              {isKm ? "តម្លៃជារៀល" : "KHR Price"}
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={labelWidth}
              onChange={(e) => setLabelWidth(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
            >
              <option value="40x30">
                {isKm ? "ស្ទីគ័រ 40×30mm (Thermal Roll)" : "40×30mm Thermal Sticker Roll"}
              </option>
              <option value="50x30">
                {isKm ? "ស្ទីគ័រ 50×30mm (Thermal Roll)" : "50×30mm Thermal Sticker Roll"}
              </option>
              <option value="58mm">
                {isKm ? "ក្រដាស 58mm (Thermal Roll)" : "58mm Continuous Thermal Roll"}
              </option>
              <option value="shelf">
                {isKm ? "3 ជួរឈរ (ស្លាកធ្នើរ A4)" : "3 Columns (A4 / Shelf Grid)"}
              </option>
              <option value="compact">
                {isKm ? "4 ជួរឈរ (ស្ទីគ័រតូច A4)" : "4 Columns (A4 Compact)"}
              </option>
            </select>

            <Button onClick={handlePrintSystem} loading={printingSys}>
              <FiPrinter size={15} /> {isKm ? "បោះពុម្ព" : "Print"} ({expandedLabels.length})
            </Button>

            {printerStatus.bleSupported && (
              <Button
                variant={printerStatus.connected ? "success" : "secondary"}
                loading={printingBt}
                onClick={handlePrintBluetooth}
                title={
                  printerStatus.connected
                    ? `Print to ${printerStatus.deviceName}`
                    : isKm
                      ? "បោះពុម្ពស្លាកតាម Bluetooth"
                      : "Print via Bluetooth Thermal"
                }
              >
                <FiBluetooth size={15} /> {isKm ? "BT" : "BT Print"}
              </Button>
            )}
          </div>
        </div>

        {/* Per-item Copies Control */}
        <div className="max-h-40 overflow-y-auto custom-scroll divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
          {products.map((p) => {
            const code = String(p.barcode || "").trim() || String(p.id).padStart(4, "0");
            return (
              <div
                key={p.id}
                className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 dark:text-white truncate">
                    {p.name}
                  </div>
                  <div className="text-slate-400 font-mono flex items-center gap-1">
                    <FiTag size={10} /> {code} • {fmt(p.price)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-slate-500">
                    {isKm ? "ចំនួនច្បាប់៖" : "Copies:"}
                  </span>
                  <input
                    type="number"
                    min="1"
                    max="30"
                    value={copiesMap[p.id] ?? 1}
                    onChange={(e) =>
                      setCopiesMap((prev) => ({ ...prev, [p.id]: e.target.value }))
                    }
                    className="w-16 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-center font-bold"
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Preview */}
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center justify-between gap-2">
            <span>
              {isKm
                ? "មើលសន្លឹកស្លាកជាមុន (រួចរាល់សម្រាប់បោះពុម្ព ស-ខ្មៅ)"
                : "Label Preview (High-Contrast Black & White Print Ready)"}
            </span>
            {isThermalRollMode && (
              <span className="text-blue-600 dark:text-blue-400 font-semibold">
                {isKm ? "១ ស្លាក / ១ ផ្ទាំងស្ទីគ័រ" : "1 label per thermal sticker"}
              </span>
            )}
          </div>
          <div
            className={`gap-2.5 max-h-72 overflow-y-auto custom-scroll p-3 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 ${
              isThermalRollMode
                ? "flex flex-wrap justify-center"
                : labelWidth === "compact"
                  ? "grid grid-cols-2 sm:grid-cols-4"
                  : "grid grid-cols-1 sm:grid-cols-3"
            }`}
          >
            {expandedLabels.slice(0, 24).map(({ key, product, code, sizeStr }) => (
              <div
                key={key}
                className={`bg-white text-slate-900 border border-dashed border-slate-300 rounded-lg p-2.5 text-center shadow-xs ${
                  isThermalRollMode ? "w-48 shrink-0" : ""
                }`}
              >
                {showStoreName && (
                  <div className="text-[9px] font-extrabold tracking-wider text-slate-500">
                    SOPHEA MART
                  </div>
                )}
                <div className="text-xs font-bold truncate mt-0.5">{product.name}</div>
                {showSize && sizeStr && (
                  <div className="text-[10px] text-slate-500">{sizeStr}</div>
                )}
                <div className="text-sm font-black text-slate-950 my-0.5">
                  {fmt(product.price)}
                  {showKhr && (
                    <span className="text-[10px] font-semibold text-slate-500 ml-1">
                      ({fmtKHR(product.price)})
                    </span>
                  )}
                </div>
                <BarcodeCanvas text={code} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
