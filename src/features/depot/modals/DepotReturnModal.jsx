import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  FiCornerUpLeft,
  FiPrinter,
  FiCheckCircle,
  FiPackage,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { computeDepotReturnPlan, round2 } from "../utils/depot";
import {
  printDepotReturnSlip,
} from "../utils/printer/invoices";
import { depotApi } from "../services/depotApi";
import { fmt, fmtKHR } from "../../../shared/utils/currency";

/**
 * Cambodian Construction Depot Material Return / Credit Note Modal.
 * Handles leftover cement bags, steel rebar, tiles, or pipes returned by contractors:
 *  - Restores exact base-unit stock back into depot inventory
 *  - Automatically reduces unpaid invoice balance FIRST, then tracks cash/ABA refund if overpaid
 *  - Prints a clean A5 Khmer Return Credit Note Slip with signatures
 */
export default function DepotReturnModal({
  open,
  onClose,
  order,
  depotSettings = null,
  actorEmail = "",
  onSuccess,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [qtyMap, setQtyMap] = useState({});
  const [refundMethod, setRefundMethod] = useState("cash");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [completedReturn, setCompletedReturn] = useState(null);

  useEffect(() => {
    if (!open) return;
    setQtyMap({});
    setRefundMethod("cash");
    setReason("");
    setCompletedReturn(null);
  }, [open, order?.id]);

  const items = useMemo(() => (Array.isArray(order?.items) ? order.items : []), [order]);

  const plan = useMemo(() => {
    if (!order) return null;
    return computeDepotReturnPlan(order, qtyMap);
  }, [order, qtyMap]);

  if (!order) return null;

  const setLineQty = (idx, val) => {
    setQtyMap((prev) => ({ ...prev, [idx]: val }));
  };

  const handleReturnAll = () => {
    const next = {};
    items.forEach((it, idx) => {
      const rem = round2(Math.max(0, Number(it.qty_ordered || 0)));
      if (rem > 0) next[idx] = String(rem);
    });
    setQtyMap(next);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!plan?.returnedLines?.length || submitting) {
      triggerToast?.(
        isKm ? "សូមបញ្ចូលចំនួនសម្ភារៈដែលត្រូវសងយ៉ាងហោចណាស់ ១ មុខ!" : "Enter return qty for at least 1 item!",
        "warning",
      );
      return;
    }

    setSubmitting(true);
    try {
      const { data, error } = await depotApi.processMaterialReturn({
        order,
        returnQtyMap: qtyMap,
        refundMethod,
        reason,
        actorEmail,
      });
      if (error) {
        triggerToast?.(error.message || "Return failed", "error");
        return;
      }
      setCompletedReturn({
        order: data.order,
        plan: data.plan,
        refundMethod,
        reason,
      });
      triggerToast?.(
        isKm
          ? `បានទទួលសម្ភារៈសងចូលស្តុក (-${fmt(data.plan.totalCreditUsd)}) រួចរាល់!`
          : `Returned & restocked items (-${fmt(data.plan.totalCreditUsd)})!`,
        "success",
      );
      onSuccess?.(data.order);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !submitting && onClose?.()}
      size="lg"
      title={
        isKm
          ? "សងទំនិញចូលឃ្លាំង / កាត់បំណុល (Material Return)"
          : "Material Return & Credit Note"
      }
      subtitle={`#${order.id} • ${order.customer_name || ""}`}
    >
      {completedReturn ? (
        <div className="space-y-4 text-center py-2">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
            <FiCheckCircle size={32} className="mx-auto text-emerald-600" />
            <div className="text-sm font-extrabold text-slate-900 dark:text-white">
              {isKm
                ? "បានបញ្ចូលទំនិញសងទៅក្នុងស្តុកដេប៉ូរួចរាល់!"
                : "Items restocked & invoice updated!"}
            </div>
            <div className="text-2xl font-black text-slate-900 dark:text-white tabular-nums">
              -{fmt(completedReturn.plan.totalCreditUsd)}
            </div>
            <div className="text-xs text-slate-500 space-y-0.5">
              {completedReturn.plan.debtReducedUsd > 0.009 && (
                <div>
                  {isKm ? "កាត់បំណុលវិក្កយបត្រ" : "Invoice Debt Reduced"}:{" "}
                  <strong>-{fmt(completedReturn.plan.debtReducedUsd)}</strong>
                </div>
              )}
              {completedReturn.plan.cashRefundUsd > 0.009 && (
                <div className="text-emerald-600 dark:text-emerald-400 font-bold">
                  {isKm ? "ត្រូវសងប្រាក់វិញជូនអតិថិជន" : "Refund to Customer"}:{" "}
                  {fmt(completedReturn.plan.cashRefundUsd)} (
                  {completedReturn.refundMethod === "bank"
                    ? "ABA / KHQR"
                    : isKm
                      ? "សាច់ប្រាក់"
                      : "Cash"}
                  )
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              variant="secondary"
              onClick={() =>
                printDepotReturnSlip({
                  order: completedReturn.order,
                  plan: completedReturn.plan,
                  refundMethod: completedReturn.refundMethod,
                  reason: completedReturn.reason,
                  depotSettings,
                })
              }
            >
              <FiPrinter size={14} />{" "}
              {isKm ? "បោះពុម្ពប័ណ្ណសងទំនិញ A5" : "Print A5 Return Slip"}
            </Button>
            <Button
              onClick={onClose}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              {isKm ? "រួចរាល់" : "Done"}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 text-xs sm:text-sm">
          {/* Quick Info & Return All */}
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300 text-xs">
              <FiPackage size={15} className="shrink-0 text-slate-500" />
              <span>
                {isKm
                  ? "បញ្ចូលចំនួនសម្ភារៈសល់ពីការដ្ឋានដែលអតិថិជនសងមកវិញ — ស្តុកនឹងបូកចូលឃ្លាំងស្វ័យប្រវត្តិ។"
                  : "Enter returned item quantities — base yard stock is restored automatically."}
              </span>
            </div>
            <button
              type="button"
              onClick={handleReturnAll}
              className="px-2.5 py-1 rounded-lg bg-slate-200/80 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {isKm ? "សងទាំងអស់" : "Return All"}
            </button>
          </div>

          {/* Items Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-bold text-slate-500">
                  <th className="p-2.5">{isKm ? "សម្ភារៈ" : "Material"}</th>
                  <th className="p-2.5 text-right">{isKm ? "ទិញ / អាចសង" : "Bought / Max"}</th>
                  <th className="p-2.5 text-right">{isKm ? "តម្លៃរាយ" : "Unit $"}</th>
                  <th className="p-2.5 w-32 text-right">{isKm ? "ចំនួនសងវិញ" : "Return Qty"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((it, idx) => {
                  const maxRet = round2(Math.max(0, Number(it.qty_ordered || 0)));
                  const prevRet = round2(Math.max(0, Number(it.qty_returned || 0)));
                  const val = qtyMap[idx] ?? "";
                  const unitLabel = it.sale_unit || it.base_unit || "";
                  return (
                    <tr key={idx}>
                      <td className="p-2.5">
                        <div className="font-bold text-slate-900 dark:text-white">{it.name}</div>
                        <div className="text-[10.5px] text-slate-400 flex flex-wrap gap-x-2">
                          {it.spec && <span>{it.spec}</span>}
                          {prevRet > 0 && (
                            <span className="text-amber-600 dark:text-amber-400 font-bold">
                              {isKm ? `ធ្លាប់សង៖ ${prevRet} ${unitLabel}` : `Prev. returned: ${prevRet} ${unitLabel}`}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-2.5 text-right whitespace-nowrap tabular-nums">
                        <span className="font-bold">
                          {maxRet} {unitLabel}
                        </span>
                      </td>
                      <td className="p-2.5 text-right whitespace-nowrap tabular-nums font-semibold">
                        {fmt(it.unit_price_usd)}
                      </td>
                      <td className="p-2.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            max={maxRet}
                            disabled={maxRet <= 0}
                            value={val}
                            onChange={(e) => setLineQty(idx, e.target.value)}
                            placeholder="0"
                            className="w-20 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-right text-base sm:text-xs font-extrabold outline-none focus:border-slate-900 dark:focus:border-slate-400 disabled:opacity-40"
                          />
                          {maxRet > 0 && (
                            <button
                              type="button"
                              onClick={() => setLineQty(idx, String(maxRet))}
                              className="px-1.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              Max
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Reason & Refund Method */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "មូលហេតុសងទំនិញ (ជម្រើស)" : "Return Reason (Optional)"}
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={isKm ? "ឧ. ទិញលើសពីការដ្ឋាន / ប្តូរទំហំ..." : "e.g. Leftover from site / Wrong size..."}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "វិធីសងប្រាក់វិញ (បើអតិថិជនបានបង់លើស)" : "Refund Method (If Paid Over)"}
              </label>
              <select
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-xs font-bold"
              >
                <option value="cash">{isKm ? "សងសាច់ប្រាក់វិញ (Cash)" : "Cash Refund"}</option>
                <option value="bank">{isKm ? "វេរ ABA / KHQR វិញ" : "ABA / Bank Refund"}</option>
              </select>
            </div>
          </div>

          {/* Live Credit / Refund Preview */}
          {plan && (
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
              <div className="flex items-center justify-between font-extrabold text-slate-900 dark:text-white">
                <span>{isKm ? "តម្លៃទំនិញសងសរុប" : "Total Return Value"}</span>
                <span className="text-base tabular-nums">
                  -{fmt(plan.totalCreditUsd)}{" "}
                  <span className="text-[11px] font-semibold text-slate-400">
                    ({fmtKHR(plan.totalCreditUsd)})
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 tabular-nums">
                <span>{isKm ? "កាត់បំណុលវិក្កយបត្រ" : "Invoice Debt Reduced"}</span>
                <span className="font-bold">-{fmt(plan.debtReducedUsd)}</span>
              </div>
              {plan.cashRefundUsd > 0.009 && (
                <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 font-extrabold tabular-nums">
                  <span>{isKm ? "ប្រាក់ត្រូវសងវិញជូនអតិថិជន" : "Cash / Bank Refund to Customer"}</span>
                  <span>{fmt(plan.cashRefundUsd)}</span>
                </div>
              )}
              <div className="flex items-center justify-between pt-1.5 border-t border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 font-bold tabular-nums">
                <span>{isKm ? "សរុបវិក្កយបត្រថ្មី / នៅខ្វះថ្មី" : "New Total / New Balance Due"}</span>
                <span>
                  {fmt(plan.nextTotalUsd)} /{" "}
                  <strong className={plan.nextBalanceDueUsd > 0 ? "text-rose-600" : "text-emerald-600"}>
                    {fmt(plan.nextBalanceDueUsd)}
                  </strong>
                </span>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" type="button" onClick={onClose} disabled={submitting}>
              {isKm ? "បោះបង់" : "Cancel"}
            </Button>
            <Button
              type="submit"
              disabled={submitting || !plan?.returnedLines?.length}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              <FiCornerUpLeft size={14} />{" "}
              {submitting
                ? isKm
                  ? "កំពុងរក្សាទុក..."
                  : "Processing..."
                : isKm
                  ? "បញ្ជាក់ការសងទំនិញ & បូកស្តុក"
                  : "Confirm Return & Restock"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
