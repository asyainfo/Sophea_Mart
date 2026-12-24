import { useState, useEffect, useMemo, lazy, Suspense } from "react";
import { FiPackage, FiMaximize, FiCheck, FiCheckCircle, FiPrinter } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { adminApi } from "../services/adminApi";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { toCambodiaDateKey, formatCambodiaDateTime } from "../utils/product";

const BarcodeScanner = lazy(() => import("../../../shared/components/scanner/BarcodeScanner"));

export default function StockReceiveModal({
  open,
  onClose,
  products = [],
  user,
  onReceived,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [casesCount, setCasesCount] = useState("1");
  const [unitsPerCase, setUnitsPerCase] = useState("1");
  const [costPrice, setCostPrice] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [logExpense, setLogExpense] = useState(true);
  const [invoiceTotal, setInvoiceTotal] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [receivedSession, setReceivedSession] = useState([]);

  const selectedProduct = useMemo(
    () => products.find((p) => String(p.id) === String(selectedId)) || null,
    [products, selectedId],
  );

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products.slice(0, 60);
    return products
      .filter(
        (p) =>
          (p.name || "").toLowerCase().includes(q) ||
          String(p.barcode || "").toLowerCase().includes(q) ||
          String(p.case_barcode || "").toLowerCase().includes(q),
      )
      .slice(0, 60);
  }, [products, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedId("");
    setCasesCount("1");
    setUnitsPerCase("1");
    setCostPrice("");
    setExpiryDate("");
    setSupplierName("");
    setInvoiceTotal("");
    setLogExpense(true);
  }, [open]);

  const selectProductObj = (p, fromCaseBarcode = false) => {
    if (!p) return;
    setSelectedId(String(p.id));
    const pack =
      fromCaseBarcode || Number(p.case_pack_qty || 1) > 1
        ? Math.max(1, Number(p.case_pack_qty || 1))
        : 1;
    setCasesCount("1");
    setUnitsPerCase(String(pack));
    setCostPrice(p.cost_price != null ? String(p.cost_price) : "");
    setExpiryDate(p.expiry_date ? String(p.expiry_date).slice(0, 10) : "");
    setSupplierName(p.supplier_name || "");
    if (p.cost_price != null && Number(p.cost_price) > 0) {
      setInvoiceTotal((pack * Number(p.cost_price)).toFixed(2));
    } else {
      setInvoiceTotal("");
    }
  };

  const handleBarcodeLookup = (code) => {
    const clean = String(code || "").trim().toLowerCase();
    if (!clean) return;
    const caseMatch = products.find(
      (p) => String(p.case_barcode || "").trim().toLowerCase() === clean,
    );
    if (caseMatch) {
      selectProductObj(caseMatch, true);
      setScannerOpen(false);
      return;
    }
    const unitMatch = products.find(
      (p) => String(p.barcode || "").trim().toLowerCase() === clean,
    );
    if (unitMatch) {
      selectProductObj(unitMatch, false);
      setScannerOpen(false);
    } else {
      setQuery(code);
      setScannerOpen(false);
      triggerToast?.(`Barcode not found: ${code}`, "info");
    }
  };

  const addedUnits = useMemo(() => {
    const c = Math.max(0, parseInt(casesCount, 10) || 0);
    const u = Math.max(1, parseInt(unitsPerCase, 10) || 1);
    return c * u;
  }, [casesCount, unitsPerCase]);

  const recalcInvoice = (units, unitCost) => {
    const c = parseFloat(unitCost);
    if (Number.isFinite(c) && c > 0 && units > 0) {
      setInvoiceTotal((units * c).toFixed(2));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedProduct || addedUnits <= 0 || saving) return;

    setSaving(true);
    try {
      const { nextStock, error } = await adminApi.receiveStockDelivery({
        product: selectedProduct,
        addedUnits,
        nextCostPrice: costPrice.trim() !== "" ? costPrice : null,
        nextExpiryDate: expiryDate || null,
        nextSupplierName: supplierName.trim() || null,
        logExpense: logExpense && Number(invoiceTotal) > 0,
        invoiceAmountUsd: parseFloat(invoiceTotal) || 0,
        invoiceTitle: `Restock: ${selectedProduct.name} (+${addedUnits})`,
        actorEmail: user?.email || "",
      });

      if (error) throw error;

      triggerToast?.(
        isKm
          ? `បន្ថែម +${addedUnits} ស្តុក "${selectedProduct.name}" (ស្តុកថ្មី៖ ${nextStock})`
          : `Added +${addedUnits} to "${selectedProduct.name}" (Stock: ${nextStock})`,
        "success",
      );
      setReceivedSession((prev) => [
        {
          uid: `${selectedProduct.id}-${Date.now()}`,
          name: selectedProduct.name,
          barcode: selectedProduct.barcode || selectedProduct.case_barcode || "",
          addedUnits,
          nextStock,
          supplierName: supplierName.trim() || selectedProduct.supplier_name || "-",
          invoiceUsd: Math.round((parseFloat(invoiceTotal) || 0) * 100) / 100,
          expiryDate: expiryDate || "",
        },
        ...prev,
      ]);
      onReceived?.();
      setSelectedId("");
      setQuery("");
      setInvoiceTotal("");
    } catch (err) {
      triggerToast?.(`Receive failed: ${err.message}`, "error");
    } finally {
      setSaving(false);
    }
  };

  const sessionInvoiceTotal = useMemo(
    () =>
      Math.round(
        receivedSession.reduce((s, r) => s + Number(r.invoiceUsd || 0), 0) * 100,
      ) / 100,
    [receivedSession],
  );

  return (
    <>
      {/* Printable Delivery / Good Receipt Slip */}
      {receivedSession.length > 0 && (
        <div
          id="stock-receive-print-sheet"
          className="hidden print:block p-6 bg-white text-slate-900 text-xs"
        >
          <div className="flex items-start justify-between border-b-2 border-slate-900 pb-4 mb-4">
            <div>
              <h1 className="text-xl font-black">SOPHEA MART</h1>
              <p className="text-[11px] text-slate-600">
                Stock Delivery / Good Receipt Note
              </p>
            </div>
            <div className="text-right text-[11px]">
              <div className="font-bold">
                {formatCambodiaDateTime(new Date().toISOString(), "en")} (ICT)
              </div>
              <div>Received by: {user?.email || "Admin"}</div>
            </div>
          </div>

          <table className="w-full border-collapse border border-slate-300 text-[11px]">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300 text-left">
                <th className="p-2 border-r border-slate-300">#</th>
                <th className="p-2 border-r border-slate-300">Product</th>
                <th className="p-2 border-r border-slate-300">Supplier</th>
                <th className="p-2 border-r border-slate-300 text-right">Added</th>
                <th className="p-2 border-r border-slate-300 text-right">New Stock</th>
                <th className="p-2 text-right">Invoice USD</th>
              </tr>
            </thead>
            <tbody>
              {receivedSession.map((r, idx) => (
                <tr key={r.uid} className="border-b border-slate-200">
                  <td className="p-1.5 border-r border-slate-300">{idx + 1}</td>
                  <td className="p-1.5 border-r border-slate-300 font-semibold">
                    {r.name} {r.expiryDate ? `(Exp: ${r.expiryDate})` : ""}
                  </td>
                  <td className="p-1.5 border-r border-slate-300">{r.supplierName}</td>
                  <td className="p-1.5 border-r border-slate-300 text-right font-bold">
                    +{r.addedUnits}
                  </td>
                  <td className="p-1.5 border-r border-slate-300 text-right">
                    {r.nextStock}
                  </td>
                  <td className="p-1.5 text-right font-bold">{fmt(r.invoiceUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-5 pt-3 border-t border-slate-900 flex justify-between items-center">
            <div className="text-[11px] text-slate-600">
              Total SKUs Received: <strong>{receivedSession.length}</strong>
            </div>
            <div className="text-right">
              <div className="text-base font-black">{fmt(sessionInvoiceTotal)}</div>
              <div className="text-[11px] text-slate-600">
                ≈ {fmtKHR(sessionInvoiceTotal)}
              </div>
            </div>
          </div>
        </div>
      )}

      <Modal
        open={open}
        onClose={() => !saving && onClose?.()}
        title={isKm ? "ទទួលទំនិញចូលស្តុក (Stock In)" : "Receive Wholesale Delivery (Stock In)"}
        subtitle={
          isKm
            ? "ស្កេនបាកូដកេស ឬរាយ ដើម្បីបន្ថែមចំនួនស្តុក និងកត់ត្រាវិក្កយបត្រចំណាយ"
            : "Add cases or units, update latest cost/expiry, and optionally log the supplier bill"
        }
        size="md"
      >
        <form onSubmit={handleSubmit} className="space-y-4 text-xs sm:text-sm">
          {/* Product Picker / Scanner */}
          <div className="space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && query.trim()) {
                    e.preventDefault();
                    handleBarcodeLookup(query);
                  }
                }}
                placeholder={isKm ? "ស្វែងរកឈ្មោះ ឬស្កេនបាកូដ..." : "Search product or scan unit/case barcode..."}
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
              <Button
                small
                variant="secondary"
                onClick={() => setScannerOpen(true)}
                title="Scan Barcode"
              >
                <FiMaximize size={14} /> {isKm ? "ស្កេន" : "Scan"}
              </Button>
            </div>

            <select
              required
              value={selectedId}
              onChange={(e) => {
                const found = products.find((p) => String(p.id) === e.target.value);
                selectProductObj(found, false);
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold text-slate-900 dark:text-white outline-none focus:border-blue-500"
            >
              <option value="">
                {isKm ? "-- ជ្រើសរើសផលិតផល --" : "-- Select product to restock --"}
              </option>
              {filteredProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({isKm ? "ស្តុក" : "Stock"}: {p.stock ?? 0})
                </option>
              ))}
            </select>
          </div>

          {selectedProduct && (
            <>
              <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 flex items-center justify-between text-xs">
                <div className="font-bold text-blue-900 dark:text-blue-200 flex items-center gap-2">
                  <FiPackage size={15} />
                  <span>
                    {selectedProduct.name} • {isKm ? "បច្ចុប្បន្ន" : "Current"}:{" "}
                    {selectedProduct.stock ?? 0}
                  </span>
                </div>
                <span className="font-black text-emerald-700 dark:text-emerald-300">
                  → {(Number(selectedProduct.stock || 0) + addedUnits)} (+{addedUnits})
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {isKm ? "ចំនួនកេស / យួរ" : "Cases / Packs"}
                  </label>
                  <input
                    required
                    type="number"
                    min="1"
                    value={casesCount}
                    onChange={(e) => {
                      setCasesCount(e.target.value);
                      const u = (parseInt(e.target.value, 10) || 0) * Math.max(1, parseInt(unitsPerCase, 10) || 1);
                      recalcInvoice(u, costPrice);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {isKm ? "ឯកតា / ១កេស" : "Units / Case"}
                  </label>
                  <input
                    required
                    type="number"
                    min="1"
                    value={unitsPerCase}
                    onChange={(e) => {
                      setUnitsPerCase(e.target.value);
                      const u = Math.max(1, parseInt(casesCount, 10) || 1) * (parseInt(e.target.value, 10) || 0);
                      recalcInvoice(u, costPrice);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {isKm ? "ថ្លៃដើម/ឯកតា ($)" : "Unit Cost ($)"}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={costPrice}
                    onChange={(e) => {
                      setCostPrice(e.target.value);
                      recalcInvoice(addedUnits, e.target.value);
                    }}
                    placeholder={selectedProduct.cost_price ?? "0.00"}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {isKm ? "ថ្ងៃផុតកំណត់ថ្មី" : "New Expiry Date"}
                  </label>
                  <input
                    type="date"
                    min={toCambodiaDateKey(new Date())}
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {isKm ? "អ្នកផ្គត់ផ្គង់" : "Supplier Name"}
                  </label>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="Distributor..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={logExpense}
                    onChange={(e) => setLogExpense(e.target.checked)}
                    className="rounded accent-blue-600"
                  />
                  <span>
                    {isKm
                      ? "កត់ត្រាវិក្កយបត្រទិញស្តុកចូលក្នុងចំណាយហាង (Expenses)"
                      : "Log supplier invoice amount into Store Expenses"}
                  </span>
                </label>
                {logExpense && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isKm ? "សរុបវិក្កយបត្រទិញ ($)" : "Total Restock Cost ($ USD)"}:
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={invoiceTotal}
                      onChange={(e) => setInvoiceTotal(e.target.value)}
                      placeholder={fmt(addedUnits * Number(costPrice || 0))}
                      className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-right font-extrabold text-slate-900 dark:text-white outline-none"
                    />
                  </div>
                )}
              </div>

              <Button type="submit" full loading={saving} disabled={addedUnits <= 0}>
                <FiCheck size={14} />{" "}
                {isKm
                  ? `បន្ថែម +${addedUnits} ឯកតាចូលស្តុក`
                  : `Receive +${addedUnits} Units Into Stock`}
              </Button>
            </>
          )}

          {receivedSession.length > 0 && (
            <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
                <FiCheckCircle size={14} className="shrink-0" />
                <span>
                  {isKm
                    ? `បានទទួល ${receivedSession.length} មុខ (${fmt(sessionInvoiceTotal)})`
                    : `Received ${receivedSession.length} item(s) this session (${fmt(sessionInvoiceTotal)})`}
                </span>
              </div>
              <Button small variant="secondary" onClick={() => window.print()}>
                <FiPrinter size={13} />{" "}
                {isKm ? "បោះពុម្ពវិក្កយបត្រទទួលទំនិញ" : "Print Delivery Slip (PDF)"}
              </Button>
            </div>
          )}
        </form>
      </Modal>

      {scannerOpen && (
        <Suspense fallback={null}>
          <BarcodeScanner
            onClose={() => setScannerOpen(false)}
            onScanSuccess={handleBarcodeLookup}
          />
        </Suspense>
      )}
    </>
  );
}
