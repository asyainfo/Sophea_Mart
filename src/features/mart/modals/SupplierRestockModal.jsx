import { useState, useMemo } from "react";
import {
  FiPackage,
  FiSend,
  FiCopy,
  FiCheck,
  FiAlertTriangle,
  FiPrinter,
} from "react-icons/fi";
import { useTranslation } from "react-i18next";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { getStockHealth, toCambodiaDateKey, formatCambodiaDateTime } from "../utils/product";
import { sendTelegramDetailed } from "../../../shared/services/telegram";

export default function SupplierRestockModal({
  open,
  onClose,
  products = [],
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [onlyOut, setOnlyOut] = useState(false);
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [qtyOverrides, setQtyOverrides] = useState({});
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);

  const unassignedLabel = isKm
    ? "មិនទាន់កំណត់អ្នកផ្គត់ផ្គង់"
    : "Unassigned Supplier";

  const { supplierOptions, filteredGroups, totalAlerts, grandEstimatedCost } =
    useMemo(() => {
      const groups = new Map();
      for (const p of products) {
        const h = getStockHealth(p);
        const include = onlyOut
          ? h.status === "out"
          : h.status === "out" || h.status === "low";
        if (!include) continue;

        const sup = String(p.supplier_name || "").trim() || unassignedLabel;
        if (!groups.has(sup)) groups.set(sup, []);
        const defaultSuggested = Math.max(6, 15 - h.qty);
        const orderQty = Math.max(
          1,
          parseInt(qtyOverrides[p.id] ?? defaultSuggested, 10) || defaultSuggested,
        );
        const unitCost = Number(p.cost_price || p.price || 0);
        groups.get(sup).push({
          id: p.id,
          name: p.name,
          barcode: p.barcode || p.case_barcode || "",
          stock: h.qty,
          cost: unitCost,
          orderQty,
          lineTotal: Math.round(unitCost * orderQty * 100) / 100,
          status: h.status,
        });
      }

      const sortedEntries = Array.from(groups.entries()).sort((a, b) =>
        a[0].localeCompare(b[0]),
      );
      const allSuppliers = sortedEntries.map(([s]) => s);
      const activeEntries =
        supplierFilter === "all"
          ? sortedEntries
          : sortedEntries.filter(([s]) => s === supplierFilter);

      let alerts = 0;
      let totalCost = 0;
      for (const [, items] of activeEntries) {
        alerts += items.length;
        for (const it of items) totalCost += it.lineTotal;
      }

      return {
        supplierOptions: allSuppliers,
        filteredGroups: activeEntries,
        totalAlerts: alerts,
        grandEstimatedCost: Math.round(totalCost * 100) / 100,
      };
    }, [products, onlyOut, supplierFilter, qtyOverrides, unassignedLabel]);

  const poNumber = useMemo(
    () => `PO-${toCambodiaDateKey(new Date()).replace(/-/g, "")}`,
    [],
  );

  const telegramHtml = useMemo(() => {
    if (!filteredGroups.length) return "";
    const esc = (v) =>
      String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    const lines = [
      `🛒 <b>[SOPHEA MART] — បញ្ជីកុម្ម៉ង់ទិញស្តុក (${poNumber})</b>`,
    ];
    for (const [supplier, items] of filteredGroups) {
      const khSupplier =
        supplier === "Unassigned Supplier"
          ? "មិនទាន់កំណត់អ្នកផ្គត់ផ្គង់"
          : supplier;
      lines.push("");
      lines.push(`🏢 <b>${esc(khSupplier)}</b> (${items.length} មុខ)`);
      for (const item of items.slice(0, 15)) {
        lines.push(
          `  • ${esc(item.name)} (នៅសល់៖ ${item.stock}) → កុម្ម៉ង់ <b>×${item.orderQty}</b> (${fmt(item.lineTotal)})`,
        );
      }
      if (items.length > 15) {
        lines.push(`  • ...និង ${items.length - 15} មុខទៀត`);
      }
    }
    lines.push("");
    lines.push(
      `💵 សរុបប៉ាន់ស្មាន៖ <b>${fmt(grandEstimatedCost)}</b> (${fmtKHR(grandEstimatedCost)})`,
    );
    return lines.join("\n");
  }, [filteredGroups, poNumber, grandEstimatedCost]);

  const handleCopy = async () => {
    if (!telegramHtml) return;
    try {
      await navigator.clipboard.writeText(telegramHtml.replace(/<[^>]*>/g, ""));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      triggerToast?.(
        isKm ? "បានចម្លងបញ្ជីបញ្ជាទិញស្តុក!" : "Purchase order list copied!",
        "success",
      );
    } catch {
      triggerToast?.("Clipboard unavailable", "error");
    }
  };

  const handleSendTelegram = async () => {
    if (!telegramHtml || sending) return;
    setSending(true);
    try {
      const res = await sendTelegramDetailed(telegramHtml, "HTML");
      triggerToast?.(
        res.ok
          ? isKm
            ? "បានផ្ញើបញ្ជីកុម្ម៉ង់ស្តុកទៅ Telegram!"
            : "Purchase order sent to Telegram!"
          : isKm
            ? `មិនអាចផ្ញើ Telegram៖ ${res.error || "សូមពិនិត្យ Vercel Env"}`
            : `Telegram failed: ${res.error || "Check Vercel env config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSending(false);
    }
  };

  if (!open) return null;

  return (
    <>
      {/* Printable A4 Purchase Order / Save as PDF */}
      <div
        id="purchase-order-print-sheet"
        className="hidden print:block p-6 bg-white text-slate-900 text-xs"
      >
        <div className="flex items-start justify-between border-b-2 border-slate-900 pb-4 mb-5">
          <div>
            <h1 className="text-xl font-black tracking-tight">SOPHEA MART</h1>
            <p className="text-[11px] text-slate-600">
              Phnom Penh, Cambodia • Tel: +855 61 470 636
            </p>
          </div>
          <div className="text-right">
            <div className="text-base font-black uppercase">PURCHASE ORDER</div>
            <div className="font-mono font-bold text-slate-700">{poNumber}</div>
            <div className="text-[11px] text-slate-500">
              {formatCambodiaDateTime(new Date().toISOString(), "en")} (ICT)
            </div>
          </div>
        </div>

        <div className="space-y-5">
          {filteredGroups.map(([supplier, items]) => {
            const supTotal = items.reduce((s, it) => s + it.lineTotal, 0);
            return (
              <div key={supplier} className="break-inside-avoid">
                <div className="flex items-center justify-between bg-slate-100 px-3 py-1.5 border border-slate-300 font-bold">
                  <span>Supplier: {supplier}</span>
                  <span>
                    {items.length} SKU(s) • Subtotal: {fmt(supTotal)}
                  </span>
                </div>
                <table className="w-full border-collapse border border-slate-300 text-[11px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-300 text-left">
                      <th className="p-2 border-r border-slate-300 w-8">#</th>
                      <th className="p-2 border-r border-slate-300">Barcode</th>
                      <th className="p-2 border-r border-slate-300">Product Name</th>
                      <th className="p-2 border-r border-slate-300 text-right">Stock</th>
                      <th className="p-2 border-r border-slate-300 text-right">Order Qty</th>
                      <th className="p-2 border-r border-slate-300 text-right">Unit Cost</th>
                      <th className="p-2 text-right">Est. Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it, idx) => (
                      <tr key={it.id} className="border-b border-slate-200">
                        <td className="p-1.5 border-r border-slate-300">{idx + 1}</td>
                        <td className="p-1.5 border-r border-slate-300 font-mono">
                          {it.barcode || `#${it.id}`}
                        </td>
                        <td className="p-1.5 border-r border-slate-300 font-semibold">
                          {it.name}
                        </td>
                        <td className="p-1.5 border-r border-slate-300 text-right">
                          {it.stock}
                        </td>
                        <td className="p-1.5 border-r border-slate-300 text-right font-bold">
                          {it.orderQty}
                        </td>
                        <td className="p-1.5 border-r border-slate-300 text-right">
                          {fmt(it.cost)}
                        </td>
                        <td className="p-1.5 text-right font-bold">
                          {fmt(it.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>

        <div className="mt-6 pt-4 border-t-2 border-slate-900 flex items-center justify-between">
          <div className="grid grid-cols-2 gap-12 text-[11px] pt-4">
            <div className="border-t border-slate-400 pt-1 w-40 text-center">
              Prepared By (Manager)
            </div>
            <div className="border-t border-slate-400 pt-1 w-40 text-center">
              Supplier Confirmation
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] uppercase font-bold text-slate-500">
              Estimated PO Grand Total
            </div>
            <div className="text-xl font-black">{fmt(grandEstimatedCost)}</div>
            <div className="text-xs font-bold text-slate-600">
              ≈ {fmtKHR(grandEstimatedCost)}
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={open}
        onClose={onClose}
        title={
          isKm
            ? "បញ្ជីកុម្ម៉ង់ទំនិញជិតអស់ស្តុកតាមអ្នកផ្គត់ផ្គង់ (Purchase Order)"
            : "Supplier Purchase Order & Restock List"
        }
        subtitle={
          isKm
            ? `${totalAlerts} មុខ • ប៉ាន់ស្មានសរុប ${fmt(grandEstimatedCost)} (${fmtKHR(grandEstimatedCost)})`
            : `${totalAlerts} low or out-of-stock item(s) • Est. PO Total ${fmt(grandEstimatedCost)} (${fmtKHR(grandEstimatedCost)})`
        }
        size="xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setOnlyOut(false)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                  !onlyOut
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                {isKm ? "ស្តុកទាប & អស់ស្តុក" : "Low & Out of Stock"}
              </button>
              <button
                type="button"
                onClick={() => setOnlyOut(true)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                  onlyOut
                    ? "bg-rose-600 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                {isKm ? "អស់ស្តុក (0) ប៉ុណ្ណោះ" : "Out of Stock Only"}
              </button>

              <select
                value={supplierFilter}
                onChange={(e) => setSupplierFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none"
              >
                <option value="all">
                  {isKm ? "អ្នកផ្គត់ផ្គង់ទាំងអស់" : "All Suppliers"}
                </option>
                {supplierOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button small variant="secondary" onClick={handleCopy} disabled={!totalAlerts}>
                {copied ? <FiCheck size={13} /> : <FiCopy size={13} />}
                {copied ? (isKm ? "បានចម្លង" : "Copied") : isKm ? "ចម្លង" : "Copy"}
              </Button>
              <Button small variant="secondary" onClick={() => window.print()} disabled={!totalAlerts}>
                <FiPrinter size={13} />{" "}
                {isKm ? "បោះពុម្ព PO PDF" : "Print PO / PDF"}
              </Button>
              <Button
                small
                variant="primary"
                onClick={handleSendTelegram}
                loading={sending}
                disabled={!totalAlerts}
              >
                <FiSend size={13} /> Telegram
              </Button>
            </div>
          </div>

          <div className="max-h-[54vh] overflow-y-auto custom-scroll space-y-3">
            {filteredGroups.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400 space-y-2">
                <FiPackage size={28} className="mx-auto opacity-40" />
                <p>
                  {isKm
                    ? "គ្មានទំនិញស្តុកទាប ឬអស់ស្តុកទេ!"
                    : "All products have healthy stock levels!"}
                </p>
              </div>
            ) : (
              filteredGroups.map(([supplier, items]) => {
                const subTotal = items.reduce((s, it) => s + it.lineTotal, 0);
                return (
                  <div
                    key={supplier}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
                  >
                    <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-extrabold text-slate-800 dark:text-slate-200">
                      <span className="flex items-center gap-1.5">
                        <FiAlertTriangle size={13} className="text-amber-500" />
                        {supplier}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {items.length} SKU • {fmt(subTotal)}
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {items.map((it) => (
                        <div
                          key={it.id}
                          className="px-4 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-slate-900 dark:text-white truncate">
                              {it.name}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {it.barcode ? `#${it.barcode} • ` : ""}
                              Est. Unit: {fmt(it.cost)} • Line:{" "}
                              <strong className="text-blue-600 dark:text-blue-400">
                                {fmt(it.lineTotal)}
                              </strong>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`px-2 py-0.5 rounded-md font-bold ${
                                it.status === "out"
                                  ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                              }`}
                            >
                              {isKm ? `នៅសល់ ${it.stock}` : `${it.stock} left`}
                            </span>
                            <label className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500">
                              <span>{isKm ? "កុម្ម៉ង់:" : "Order:"}</span>
                              <input
                                type="number"
                                min="1"
                                max="9999"
                                value={qtyOverrides[it.id] ?? it.orderQty}
                                onChange={(e) =>
                                  setQtyOverrides((prev) => ({
                                    ...prev,
                                    [it.id]: e.target.value,
                                  }))
                                }
                                className="w-16 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-center font-extrabold text-blue-600 dark:text-blue-400 outline-none"
                              />
                            </label>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </Modal>
    </>
  );
}
