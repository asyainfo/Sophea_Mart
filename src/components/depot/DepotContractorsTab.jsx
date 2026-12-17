import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  FiUsers,
  FiPlus,
  FiSearch,
  FiEdit2,
  FiTrash2,
  FiPrinter,
  FiDollarSign,
  FiAlertTriangle,
  FiSend,
  FiSmartphone,
} from "react-icons/fi";
import Button from "../ui/Button";
import Modal from "../ui/Modal";
import ConfirmModal from "../ui/ConfirmModal";
import CambodiaLocationPicker from "./CambodiaLocationPicker";
import DepotKhqrModal from "./DepotKhqrModal";
import { computeContractorAccountSummary, round2 } from "../../utils/depot";
import { printContractorStatement } from "../../utils/depotPrinter";
import { sendTelegramDetailed } from "../../services/telegram";
import { depotApi } from "../../services/depotApi";
import { fmt, fmtKHR } from "../../utils/currency";

const EMPTY_CUSTOMER = {
  name: "",
  phone: "",
  customer_type: "contractor",
  site_location: "",
  credit_limit_usd: "0",
  notes: "",
};

export default function DepotContractorsTab({
  customers = [],
  orders = [],
  depotSettings = null,
  isAdmin = false,
  actorEmail = "",
  onReload,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [search, setSearch] = useState("");
  const [onlyDebtors, setOnlyDebtors] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingCust, setEditingCust] = useState(null);
  const [form, setForm] = useState(EMPTY_CUSTOMER);
  const [saving, setSaving] = useState(false);

  const [deletingCust, setDeletingCust] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Quick settle payment modal for a contractor's unpaid invoice
  const [settleCust, setSettleCust] = useState(null);
  const [settleOrderId, setSettleOrderId] = useState("");
  const [settleAmount, setSettleAmount] = useState("");
  const [settleMethod, setSettleMethod] = useState("cash");
  const [settleNote, setSettleNote] = useState("");
  const [settleBusy, setSettleBusy] = useState(false);
  const [khqrOpen, setKhqrOpen] = useState(false);
  const [sendingTgId, setSendingTgId] = useState(null);

  const handleConfirmSettlePayment = async (overrideNote = "") => {
    if (!settleCust || settleBusy) return;
    const target = settleCust.unpaidOrders.find((o) => o.id === settleOrderId);
    if (!target) return;
    setSettleBusy(true);
    const { error } = await depotApi.recordPayment({
      order: target,
      amountUsd: Number(settleAmount || 0),
      paymentMethod: settleMethod,
      referenceNote: settleNote || overrideNote,
      actorEmail,
    });
    setSettleBusy(false);
    if (error) {
      triggerToast?.(error.message || "Payment failed", "error");
      return;
    }
    setSettleCust(null);
    triggerToast?.(
      isKm ? "បានកត់ត្រាការសងបំណុលរួចរាល់!" : "Payment recorded!",
      "success",
    );
    onReload?.(true);
  };

  const enriched = useMemo(() => {
    return customers.map((c) => ({
      customer: c,
      summary: computeContractorAccountSummary(c, orders),
    }));
  }, [customers, orders]);

  const totals = useMemo(() => {
    let totalDebt = 0;
    let totalBilled = 0;
    let overLimitCount = 0;
    for (const row of enriched) {
      totalDebt = round2(totalDebt + row.summary.balanceDueUsd);
      totalBilled = round2(totalBilled + row.summary.totalBilledUsd);
      if (row.summary.isOverLimit) overLimitCount += 1;
    }
    return { totalDebt, totalBilled, overLimitCount };
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched.filter(({ customer, summary }) => {
      if (onlyDebtors && summary.balanceDueUsd <= 0.009) return false;
      if (!q) return true;
      return `${customer.name} ${customer.phone || ""} ${customer.site_location || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [enriched, search, onlyDebtors]);

  const openEditor = (cust = null) => {
    setEditingCust(cust);
    if (cust) {
      setForm({
        name: cust.name || "",
        phone: cust.phone || "",
        customer_type: cust.customer_type || "contractor",
        site_location: cust.site_location || "",
        credit_limit_usd: String(cust.credit_limit_usd ?? 0),
        notes: cust.notes || "",
      });
    } else {
      setForm(EMPTY_CUSTOMER);
    }
    setFormOpen(true);
  };

  const handleSaveCustomer = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      triggerToast?.(isKm ? "សូមបញ្ចូលឈ្មោះមេជាង / អតិថិជន!" : "Name is required!", "error");
      return;
    }
    setSaving(true);
    const { error } = await depotApi.saveCustomer(
      {
        name: form.name.trim(),
        phone: form.phone.trim(),
        customer_type: form.customer_type,
        site_location: form.site_location.trim(),
        credit_limit_usd: Math.max(0, round2(Number(form.credit_limit_usd || 0))),
        notes: form.notes.trim(),
      },
      editingCust?.id || null,
    );
    setSaving(false);
    if (error) {
      triggerToast?.(error.message || "Save failed", "error");
      return;
    }
    setFormOpen(false);
    triggerToast?.(
      editingCust
        ? isKm
          ? "បានធ្វើបច្ចុប្បន្នភាពគណនីមេជាង!"
          : "Contractor updated!"
        : isKm
          ? "បានបន្ថែមមេជាង / អតិថិជនថ្មី!"
          : "Contractor added!",
      "success",
    );
    onReload?.(true);
  };

  const openSettleModal = (customer) => {
    const unpaidOrders = orders.filter(
      (o) =>
        o.doc_type === "invoice" &&
        o.status !== "voided" &&
        Number(o.customer_id) === Number(customer.id) &&
        Number(o.total_usd || 0) - Number(o.paid_usd || 0) > 0.009,
    );
    if (!unpaidOrders.length) return;
    const first = unpaidOrders[0];
    const rem = round2(Number(first.total_usd || 0) - Number(first.paid_usd || 0));
    setSettleCust({ customer, unpaidOrders });
    setSettleOrderId(first.id);
    setSettleAmount(String(rem));
    setSettleMethod("cash");
    setSettleNote("");
  };

  const handleSendStatementTg = async (customer, summary) => {
    if (sendingTgId) return;
    setSendingTgId(customer.id);
    try {
      const esc = (v) =>
        String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const msg = [
        `💳 <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — តារាងសរុបបំណុលការដ្ឋាន</b>`,
        `📞 ទូរស័ព្ទដេប៉ូ៖ 012 239 140`,
        `----------------------------------------`,
        `👤 មេជាង / អតិថិជន៖ <b>${esc(customer.name)}</b>`,
        customer.phone ? `📞 ទូរស័ព្ទ៖ ${esc(customer.phone)}` : null,
        customer.site_location ? `📍 ការដ្ឋាន៖ ${esc(customer.site_location)}` : null,
        `🧾 វិក្កយបត្រសរុប៖ ${summary.ordersCount} (នៅជំពាក់ ${summary.unpaidCount})`,
        `💵 សរុបទិញទាំងអស់៖ ${fmt(summary.totalBilledUsd)}`,
        `✅ បានទូទាត់សរុប៖ ${fmt(summary.totalPaidUsd)}`,
        `🚨 នៅជំពាក់សរុប៖ <b>${fmt(summary.balanceDueUsd)}</b> (${fmtKHR(summary.balanceDueUsd)})`,
      ]
        .filter(Boolean)
        .join("\n");
      const res = await sendTelegramDetailed(msg, "HTML");
      triggerToast?.(
        res.ok
          ? isKm
            ? "បានផ្ញើតារាងសរុបបំណុលទៅ Telegram!"
            : "Statement sent to Telegram!"
          : `Telegram failed: ${res.error || "Check config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTgId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <FiUsers className="text-slate-700 dark:text-slate-300" />
            {isKm ? "មេជាង ការដ្ឋាន & បញ្ជីជំពាក់" : "Contractors, Sites & Credit Ledger"}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isKm
              ? "តាមដានបំណុលមេជាង កម្រិតជំពាក់ ការបង់ប្រាក់ច្រើនដង និងបោះពុម្ពតារាងសរុបបំណុល"
              : "Track contractor & construction site balances, credit limits, installment payments, and account statements"}
          </p>
        </div>

        <Button
          small
          onClick={() => openEditor(null)}
          className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
        >
          <FiPlus size={15} /> {isKm ? "បន្ថែមមេជាង / ការដ្ឋាន" : "Add Contractor / Site"}
        </Button>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="text-xs font-bold text-slate-500">
            {isKm ? "បំណុលមេជាងមិនទាន់សងសរុប" : "Total Unpaid Receivables"}
          </div>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1">
            {fmt(totals.totalDebt)}
          </div>
          <div className="text-xs font-semibold text-slate-400">{fmtKHR(totals.totalDebt)}</div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="text-xs font-bold text-slate-500">
            {isKm ? "ការលក់តាមគណនីមេជាងសរុប" : "Total Contractor Billed"}
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
            {fmt(totals.totalBilled)}
          </div>
          <div className="text-xs font-semibold text-slate-400">
            {customers.length} {isKm ? "គណនី" : "accounts"}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="text-xs font-bold text-slate-500">
            {isKm ? "លើសកម្រិតជំពាក់កំណត់" : "Over Credit Limit Alerts"}
          </div>
          <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">
            {totals.overLimitCount}
          </div>
          <div className="text-xs font-semibold text-slate-400">
            {isKm ? "គណនីត្រូវតាមដាន" : "accounts exceeding cap"}
          </div>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-52 max-w-96">
          <FiSearch
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isKm ? "ស្វែងរកឈ្មោះមេជាង ទូរស័ព្ទ ឬការដ្ឋាន..." : "Search name, phone, or site..."}
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm outline-none focus:border-amber-500"
          />
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
          <input
            type="checkbox"
            checked={onlyDebtors}
            onChange={(e) => setOnlyDebtors(e.target.checked)}
            className="accent-amber-600"
          />
          {isKm ? "បង្ហាញតែអ្នកនៅជំពាក់" : "Show unpaid balances only"}
        </label>
      </div>

      {/* Contractors Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {filtered.map(({ customer, summary }) => (
          <div
            key={customer.id}
            className={`rounded-2xl bg-white dark:bg-slate-900 border p-4 shadow-sm space-y-3 ${
              summary.isOverLimit
                ? "border-rose-300 dark:border-rose-500/40"
                : "border-slate-200 dark:border-slate-800"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                    {customer.name}
                  </h3>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10.5px] font-bold">
                    {customer.customer_type === "contractor"
                      ? isKm
                        ? "មេជាង"
                        : "Contractor"
                      : isKm
                        ? "ទូទៅ"
                        : "Retail"}
                  </span>
                  {summary.isOverLimit && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 text-[10px] font-extrabold">
                      <FiAlertTriangle size={11} />{" "}
                      {isKm ? "លើសកម្រិតជំពាក់" : "Over Limit"}
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-3">
                  {customer.phone && <span>📞 {customer.phone}</span>}
                  {customer.site_location && <span>📍 {customer.site_location}</span>}
                </div>
              </div>

              <div className="text-right shrink-0">
                <div
                  className={`text-base sm:text-lg font-black ${
                    summary.balanceDueUsd > 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {fmt(summary.balanceDueUsd)}
                </div>
                <div className="text-[10.5px] text-slate-400 font-semibold">
                  {summary.balanceDueUsd > 0
                    ? isKm
                      ? "នៅជំពាក់"
                      : "Unpaid"
                    : isKm
                      ? "គ្មានបំណុល"
                      : "Settled"}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
              <div>
                <div className="text-[10px] text-slate-400 font-bold">
                  {isKm ? "សរុបទិញ" : "Billed"}
                </div>
                <div className="font-extrabold">{fmt(summary.totalBilledUsd)}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400 font-bold">
                  {isKm ? "បានសង" : "Paid"}
                </div>
                <div className="font-extrabold text-emerald-600 dark:text-emerald-400">
                  {fmt(summary.totalPaidUsd)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400 font-bold">
                  {isKm ? "កម្រិតជំពាក់" : "Limit"}
                </div>
                <div className="font-extrabold">
                  {summary.creditLimitUsd > 0 ? fmt(summary.creditLimitUsd) : "∞"}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
              {summary.balanceDueUsd > 0.009 && (
                <Button small variant="success" onClick={() => openSettleModal(customer)}>
                  <FiDollarSign size={13} /> {isKm ? "ទទួលប្រាក់សង" : "Pay Debt"}
                </Button>
              )}
              <Button
                small
                variant="secondary"
                onClick={() =>
                  printContractorStatement(customer, orders, summary, depotSettings)
                }
              >
                <FiPrinter size={13} /> {isKm ? "តារាងបំណុល" : "Statement"}
              </Button>
              <Button
                small
                variant="secondary"
                loading={sendingTgId === customer.id}
                onClick={() => handleSendStatementTg(customer, summary)}
              >
                <FiSend size={13} />
              </Button>
              <button
                type="button"
                onClick={() => openEditor(customer)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-600 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
              >
                <FiEdit2 size={14} />
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setDeletingCust(customer)}
                  className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400 cursor-pointer"
                >
                  <FiTrash2 size={14} />
                </button>
              )}
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center text-xs sm:text-sm text-slate-400">
            {isKm ? "មិនទាន់មានគណនីមេជាង ឬការដ្ឋានទេ។" : "No contractors or sites found."}
          </div>
        )}
      </div>

      {/* Add / Edit Contractor Modal */}
      <Modal
        open={formOpen}
        onClose={() => !saving && setFormOpen(false)}
        title={
          editingCust
            ? isKm
              ? "កែប្រែគណនីមេជាង / អតិថិជនជំពាក់"
              : "Edit Contractor / Customer"
            : isKm
              ? "បន្ថែមមេជាង / អតិថិជនជំពាក់ថ្មី"
              : "Add Contractor / Customer"
        }
        size="lg"
      >
        <form onSubmit={handleSaveCustomer} className="space-y-3 text-xs sm:text-sm">
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "ឈ្មោះមេជាង / ម្ចាស់ផ្ទះ *" : "Contractor / Customer Name *"}
            </label>
            <input
              required
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder={isKm ? "ឧ. មេជាង សុខ សាន" : "e.g. Contractor Sok San"}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "លេខទូរស័ព្ទ" : "Phone"}
              </label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="012 / 096..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ប្រភេទតម្លៃ" : "Price Tier"}
              </label>
              <select
                value={form.customer_type === "retail" ? "retail" : "contractor"}
                onChange={(e) => setForm({ ...form, customer_type: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
              >
                <option value="contractor">{isKm ? "មេជាង (Contractor)" : "Contractor"}</option>
                <option value="retail">{isKm ? "អតិថិជនទូទៅ (Retail)" : "Retail"}</option>
              </select>
            </div>
          </div>
          <CambodiaLocationPicker
            value={form.site_location}
            onChange={(val) => setForm({ ...form, site_location: val })}
            defaultProvinceId="prey_veng"
            label={
              isKm
                ? "ទីតាំងការដ្ឋាន / អាសយដ្ឋានអតិថិជន (ខេត្ត / ស្រុក / ឃុំ / ភូមិ)"
                : "Customer / Site Location (Province / District / Commune / Village)"
            }
          />
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "កម្រិតជំពាក់អតិបរមា ($ 0=គ្មានកំណត់)" : "Credit Limit ($ 0 = Unlimited)"}
            </label>
            <input
              type="number"
              step="any"
              min="0"
              value={form.credit_limit_usd}
              onChange={(e) => setForm({ ...form, credit_limit_usd: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "កំណត់ចំណាំ" : "Notes"}
            </label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setFormOpen(false)} disabled={saving}>
              {isKm ? "បោះបង់" : "Cancel"}
            </Button>
            <Button type="submit" loading={saving}>
              {isKm ? "រក្សាទុក" : "Save"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Settle Contractor Payment Modal */}
      <Modal
        open={Boolean(settleCust)}
        onClose={() => !settleBusy && setSettleCust(null)}
        title={isKm ? "ទទួលប្រាក់សងបំណុលមេជាង" : "Record Contractor Payment"}
        subtitle={settleCust?.customer?.name || ""}
        size="sm"
      >
        {settleCust && (
          <div className="space-y-3 text-xs sm:text-sm">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ជ្រើសវិក្កយបត្រដែលត្រូវសង" : "Select Unpaid Invoice"}
              </label>
              <select
                value={settleOrderId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSettleOrderId(id);
                  const found = settleCust.unpaidOrders.find((o) => o.id === id);
                  if (found) {
                    setSettleAmount(
                      String(
                        round2(Number(found.total_usd || 0) - Number(found.paid_usd || 0)),
                      ),
                    );
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
              >
                {settleCust.unpaidOrders.map((o) => {
                  const rem = round2(Number(o.total_usd || 0) - Number(o.paid_usd || 0));
                  return (
                    <option key={o.id} value={o.id}>
                      {o.id} — {isKm ? "នៅខ្វះ" : "Due"} {fmt(rem)}
                    </option>
                  );
                })}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  {isKm ? "ចំនួនប្រាក់ ($)" : "Amount ($)"}
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  value={settleAmount}
                  onChange={(e) => setSettleAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-extrabold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  {isKm ? "វិធីទូទាត់" : "Method"}
                </label>
                <select
                  value={settleMethod}
                  onChange={(e) => setSettleMethod(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
                >
                  <option value="cash">{isKm ? "សាច់ប្រាក់" : "Cash"}</option>
                  <option value="bank">{isKm ? "ABA KHQR / ធនាគារ" : "ABA KHQR / Bank"}</option>
                </select>
              </div>
            </div>
            {settleMethod === "bank" && Number(settleAmount || 0) > 0 && (
              <button
                type="button"
                onClick={() => setKhqrOpen(true)}
                className="w-full py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition"
              >
                <FiSmartphone size={14} />{" "}
                {isKm
                  ? `បង្ហាញ KHQR ស្កេនសងបំណុល (${fmt(Number(settleAmount || 0))})`
                  : `Show Live KHQR (${fmt(Number(settleAmount || 0))})`}
              </button>
            )}
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "កំណត់ចំណាំ" : "Reference Note"}
              </label>
              <input
                type="text"
                value={settleNote}
                onChange={(e) => setSettleNote(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setSettleCust(null)} disabled={settleBusy}>
                {isKm ? "បោះបង់" : "Cancel"}
              </Button>
              <Button
                variant="success"
                loading={settleBusy}
                onClick={() => handleConfirmSettlePayment()}
              >
                {isKm ? "បញ្ជាក់ការបង់ប្រាក់" : "Confirm"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Contractor Confirm */}
      <ConfirmModal
        open={Boolean(deletingCust)}
        onClose={() => !deletingBusy && setDeletingCust(null)}
        title={isKm ? "លុបគណនីមេជាង" : "Delete Contractor"}
        subtitle={deletingCust?.name || ""}
        message={
          isKm
            ? `តើអ្នកចង់លុប "${deletingCust?.name || ""}" ចេញមែនទេ? (វិក្កយបត្រចាស់ៗនឹងនៅរក្សាទុកដដែល)`
            : `Delete "${deletingCust?.name || ""}"? Past invoices will remain preserved.`
        }
        confirmLabel={isKm ? "លុបចេញ" : "Delete"}
        cancelLabel={isKm ? "បោះបង់" : "Cancel"}
        loading={deletingBusy}
        onConfirm={async () => {
          if (!deletingCust) return;
          setDeletingBusy(true);
          const { error } = await depotApi.deleteCustomer(deletingCust.id);
          setDeletingBusy(false);
          if (error) {
            triggerToast?.(error.message || "Delete failed", "error");
            return;
          }
          setDeletingCust(null);
          onReload?.(true);
        }}
      />

      {/* Live ABA / Bakong KHQR for Contractor Settlement */}
      <DepotKhqrModal
        open={khqrOpen && Boolean(settleCust)}
        onClose={() => setKhqrOpen(false)}
        amountUsd={Number(settleAmount || 0)}
        billNumber={settleOrderId || ""}
        customerName={settleCust?.customer?.name || ""}
        depotSettings={depotSettings}
        onConfirmPaid={() => handleConfirmSettlePayment("ABA / Bakong KHQR")}
        triggerToast={triggerToast}
      />
    </div>
  );
}
