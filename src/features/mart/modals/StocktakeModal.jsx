import { useState, useMemo, lazy, Suspense } from "react";
import { FiClipboard, FiMaximize, FiTrash2, FiCheck } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { adminApi } from "../services/adminApi";
import { fmt } from "../../../shared/utils/currency";
import { getStockHealth } from "../utils/product";

const BarcodeScanner = lazy(() => import("../../../shared/components/scanner/BarcodeScanner"));

export default function StocktakeModal({
  open,
  onClose,
  products = [],
  user,
  onApplied,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [query, setQuery] = useState("");
  const [rows, setRows] = useState([]);
  const [logShrinkage, setLogShrinkage] = useState(true);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const addProductRow = (p) => {
    if (!p?.id) return;
    setRows((prev) => {
      if (prev.some((r) => r.product_id === p.id)) return prev;
      return [
        {
          product_id: p.id,
          name: p.name,
          system_stock: Math.max(0, Number(p.stock || 0)),
          counted_stock: Math.max(0, Number(p.stock || 0)),
          cost_price: Number(p.cost_price || 0),
          reason: "adjustment",
        },
        ...prev,
      ];
    });
  };

  const handleScanOrSearch = (code) => {
    const clean = String(code || "").trim().toLowerCase();
    if (!clean) return;
    const match = products.find(
      (p) =>
        String(p.barcode || "").trim().toLowerCase() === clean ||
        String(p.case_barcode || "").trim().toLowerCase() === clean ||
        (p.name || "").toLowerCase().includes(clean),
    );
    if (match) {
      addProductRow(match);
      setQuery("");
      setScannerOpen(false);
    } else {
      triggerToast?.(`Not found: ${code}`, "info");
      setScannerOpen(false);
    }
  };

  const handleLoadLowStock = () => {
    const low = products.filter((p) => {
      const h = getStockHealth(p);
      return h.status === "low" || h.status === "out";
    });
    low.slice(0, 25).forEach(addProductRow);
  };

  const changedRows = useMemo(
    () => rows.filter((r) => Number(r.counted_stock) !== Number(r.system_stock)),
    [rows],
  );

  const shrinkageCost = useMemo(
    () =>
      changedRows.reduce((sum, r) => {
        const diff = Number(r.counted_stock) - Number(r.system_stock);
        if (diff < 0 && Number(r.cost_price) > 0) {
          return sum + Math.abs(diff) * Number(r.cost_price);
        }
        return sum;
      }, 0),
    [changedRows],
  );

  const handleApply = async () => {
    if (!changedRows.length || saving) return;
    setSaving(true);
    try {
      const { data, error } = await adminApi.applyStocktakeBatch({
        adjustments: changedRows,
        logShrinkage,
        actorEmail: user?.email || "",
      });
      if (error) throw error;

      triggerToast?.(
        isKm
          ? `បានកែតម្រូវស្តុកចំនួន ${data.updated_count} មុខរួចរាល់!`
          : `Stocktake applied to ${data.updated_count} product(s)!`,
        "success",
      );
      setRows([]);
      onApplied?.();
      onClose?.();
    } catch (err) {
      triggerToast?.(`Stocktake failed: ${err.message}`, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={() => !saving && onClose?.()}
        title={isKm ? "រាប់ស្តុកជាក់ស្តែង (Physical Stocktake)" : "Physical Stocktake & Shrinkage Audit"}
        subtitle={
          isKm
            ? "ស្កេនបាកូដលើធ្នើរដើម្បីផ្ទៀងផ្ទាត់ស្តុកប្រព័ន្ធ និងចំនួនជាក់ស្តែង"
            : "Count shelves and reconcile system stock vs physical quantity"
        }
        size="lg"
      >
        <div className="space-y-4 text-xs sm:text-sm">
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && query.trim()) {
                  e.preventDefault();
                  handleScanOrSearch(query);
                }
              }}
              placeholder={isKm ? "វាយបាកូដ ឬឈ្មោះផលិតផល រួចចុច Enter..." : "Type barcode or name + Enter..."}
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
            <Button small variant="secondary" onClick={() => setScannerOpen(true)}>
              <FiMaximize size={14} /> {isKm ? "ស្កេនកាមេរ៉ា" : "Scan"}
            </Button>
            <Button small variant="secondary" onClick={handleLoadLowStock}>
              <FiClipboard size={14} /> {isKm ? "ទំនិញស្តុកទាប" : "Load Low Stock"}
            </Button>
          </div>

          <div className="max-h-72 overflow-y-auto custom-scroll border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
            {rows.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                {isKm
                  ? "ស្កេនបាកូដ ឬចុច 'ទំនិញស្តុកទាប' ដើម្បីចាប់ផ្តើមរាប់ស្តុក"
                  : "Scan a product barcode or click 'Load Low Stock' to begin counting."}
              </div>
            ) : (
              rows.map((row) => {
                const diff = Number(row.counted_stock) - Number(row.system_stock);
                return (
                  <div
                    key={row.product_id}
                    className="p-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 bg-white dark:bg-slate-900"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 dark:text-white truncate">
                        {row.name}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {isKm ? "ស្តុកក្នុងប្រព័ន្ធ" : "System"}: <strong>{row.system_stock}</strong>
                        {diff !== 0 && (
                          <span
                            className={`ml-2 font-extrabold ${
                              diff > 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            ({diff > 0 ? `+${diff}` : diff})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min="0"
                        value={row.counted_stock}
                        onChange={(e) => {
                          const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                          setRows((prev) =>
                            prev.map((r) =>
                              r.product_id === row.product_id
                                ? { ...r, counted_stock: val }
                                : r,
                            ),
                          );
                        }}
                        className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-center font-bold text-slate-900 dark:text-white outline-none"
                      />
                      <select
                        value={row.reason}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) =>
                              r.product_id === row.product_id
                                ? { ...r, reason: e.target.value }
                                : r,
                            ),
                          )
                        }
                        className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px] text-slate-700 dark:text-slate-200"
                      >
                        <option value="adjustment">{isKm ? "កែតម្រូវ" : "Count Adj"}</option>
                        <option value="damaged">{isKm ? "ខូច / បែក" : "Damaged"}</option>
                        <option value="expired">{isKm ? "ផុតកំណត់" : "Expired"}</option>
                        <option value="missing">{isKm ? "បាត់បង់" : "Missing"}</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setRows((prev) => prev.filter((r) => r.product_id !== row.product_id))
                        }
                        className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <FiTrash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={logShrinkage}
                onChange={(e) => setLogShrinkage(e.target.checked)}
                className="rounded accent-blue-600"
              />
              <span>
                {isKm
                  ? `កត់ត្រាការបាត់បង់/ខូចខាត (${fmt(shrinkageCost)}) ទៅក្នុងចំណាយហាង`
                  : `Log shrinkage cost (${fmt(shrinkageCost)}) to Store Expenses`}
              </span>
            </label>

            <Button
              variant="primary"
              disabled={!changedRows.length}
              loading={saving}
              onClick={handleApply}
            >
              <FiCheck size={14} />{" "}
              {isKm
                ? `អនុវត្តការកែតម្រូវ (${changedRows.length})`
                : `Apply Adjustments (${changedRows.length})`}
            </Button>
          </div>
        </div>
      </Modal>

      {scannerOpen && (
        <Suspense fallback={null}>
          <BarcodeScanner
            onClose={() => setScannerOpen(false)}
            onScanSuccess={handleScanOrSearch}
          />
        </Suspense>
      )}
    </>
  );
}
