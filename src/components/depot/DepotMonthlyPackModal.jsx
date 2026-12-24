import { useState, useMemo, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  FiPrinter,
  FiSend,
  FiDownload,
  FiImage,
  FiCopy,
  FiCheck,
  FiFileText,
  FiMapPin,
} from "react-icons/fi";
import Modal from "../ui/Modal";
import Button from "../ui/Button";
import { round2 } from "../../utils/depot";
import {
  formatContractorMonthlyPackTelegram,
  printContractorMonthlyStatementPack,
  shareOrDownloadContractorStatementImage,
} from "../../utils/depotPrinter";
import { sendTelegramDetailed } from "../../services/telegram";
import { fmt, fmtKHR } from "../../utils/currency";
import { toCambodiaDateKey } from "../../utils/product";
import { sanitizeCsvCell } from "../../utils/security";

/**
 * 1-Tap Contractor Monthly Statement Pack (បិទបញ្ជីមេជាងប្រចាំខែ)
 * Filter all contractors with unpaid balances, select all or specific accounts,
 * and batch Print Combined A4 Statements, send Telegram Month-End Pack, export CSV,
 * or 1-tap share PNG + KHQR / copy Khmer reminder per contractor.
 */
export default function DepotMonthlyPackModal({
  open,
  onClose,
  enrichedContractors = [],
  orders = [],
  depotSettings = null,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");
  const todayKey = useMemo(() => toCambodiaDateKey(new Date()), []);

  const [monthLabel, setMonthLabel] = useState(() => todayKey.slice(0, 7));
  const [filterMode, setFilterMode] = useState("all_unpaid"); // "all_unpaid" | "aging30" | "over_limit"
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [sendingTg, setSendingTg] = useState(false);
  const [sharingId, setSharingId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const unpaidRows = useMemo(() => {
    return (enrichedContractors || [])
      .filter(({ summary }) => {
        if (Number(summary?.balanceDueUsd || 0) <= 0.009) return false;
        if (filterMode === "aging30" && (summary.oldestUnpaidDays || 0) < 30) return false;
        if (filterMode === "over_limit" && !summary.isOverLimit) return false;
        return true;
      })
      .sort((a, b) => (b.summary?.balanceDueUsd || 0) - (a.summary?.balanceDueUsd || 0));
  }, [enrichedContractors, filterMode]);

  useEffect(() => {
    if (!open) return;
    setSelectedIds(new Set(unpaidRows.map((r) => r.customer.id)));
  }, [open, unpaidRows]);

  const selectedRows = useMemo(
    () => unpaidRows.filter((r) => selectedIds.has(r.customer.id)),
    [unpaidRows, selectedIds],
  );

  const selectedTotalDue = useMemo(
    () => round2(selectedRows.reduce((s, r) => s + Number(r.summary?.balanceDueUsd || 0), 0)),
    [selectedRows],
  );

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedIds.size === unpaidRows.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(unpaidRows.map((r) => r.customer.id)));
    }
  };

  const handleSendPackTelegram = async () => {
    if (!selectedRows.length || sendingTg) return;
    setSendingTg(true);
    try {
      const html = formatContractorMonthlyPackTelegram(selectedRows, {
        monthLabel,
        depotSettings,
      });
      const res = await sendTelegramDetailed(html, "HTML");
      triggerToast?.(
        res.ok
          ? isKm
            ? `បានផ្ញើបញ្ជីបិទខែមេជាង (${selectedRows.length} នាក់) ទៅ Telegram!`
            : `Sent Monthly Pack (${selectedRows.length} contractors) to Telegram!`
          : `Telegram: ${res.error || "Check config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTg(false);
    }
  };

  const handleExportCsv = () => {
    if (!selectedRows.length) return;
    const headers = [
      "Contractor",
      "Phone",
      "Site Location",
      "Unpaid Invoices",
      "Oldest Aging Days",
      "Total Billed USD",
      "Total Paid USD",
      "Balance Due USD",
    ];
    const rows = selectedRows.map(({ customer, summary }) =>
      [
        customer.name,
        customer.phone || "",
        customer.site_location || "",
        summary.unpaidCount || 0,
        summary.oldestUnpaidDays || 0,
        (summary.totalBilledUsd || 0).toFixed(2),
        (summary.totalPaidUsd || 0).toFixed(2),
        (summary.balanceDueUsd || 0).toFixed(2),
      ]
        .map(sanitizeCsvCell)
        .join(","),
    );
    const blob = new Blob([`\uFEFF${headers.map(sanitizeCsvCell).join(",")}\n${rows.join("\n")}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sokleang-depot-contractor-pack-${monthLabel || todayKey}.csv`;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try {
        document.body.removeChild(a);
      } catch {
        // ignore
      }
      URL.revokeObjectURL(url);
    }, 1000);
  };

  const handleCopyReminder = async (customer, summary) => {
    const phone = depotSettings?.phone || "012 239 140";
    const depotName = depotSettings?.depot_name_km || "ដេប៉ូលក់គ្រឿងសំណង់ សុខលាង";
    const text = [
      `សួស្តីបង ${customer.name}!`,
      `នេះជាតារាងបិទបញ្ជីប្រចាំខែ ${monthLabel} ពី ${depotName} (📞 ${phone})`,
      customer.site_location ? `📍 ការដ្ឋាន៖ ${customer.site_location}` : null,
      `🧾 វិក្កយបត្រមិនទាន់សង៖ ${summary.unpaidCount} វិក្កយបត្រ`,
      `💵 សរុបនៅជំពាក់៖ ${fmt(summary.balanceDueUsd)} (${fmtKHR(summary.balanceDueUsd)})`,
      `សូមអរគុណបងច្រើនដែលតែងតែគាំទ្រដេប៉ូយើងខ្ញុំ!`,
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(customer.id);
      setTimeout(() => setCopiedId(null), 1600);
      triggerToast?.(
        isKm ? `បានចម្លងសារបិទខែសម្រាប់ ${customer.name}!` : `Copied reminder for ${customer.name}!`,
        "success",
      );
    } catch {
      triggerToast?.("Clipboard unavailable", "error");
    }
  };

  const handleSharePng = async (customer, summary) => {
    if (sharingId) return;
    setSharingId(customer.id);
    try {
      const res = await shareOrDownloadContractorStatementImage(
        customer,
        orders,
        summary,
        depotSettings,
      );
      if (res.shared || res.downloaded) {
        triggerToast?.(
          isKm ? `បានបង្កើតរូបតារាងបំណុល ${customer.name}!` : `Generated statement PNG for ${customer.name}!`,
          "success",
        );
      }
    } finally {
      setSharingId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={
        isKm
          ? "បិទបញ្ជីមេជាងប្រចាំខែ (1-Tap Monthly Statement Pack)"
          : "Contractor Monthly Statement Pack"
      }
      subtitle={
        isKm
          ? "ជ្រើសមេជាងដែលនៅជំពាក់ ដើម្បីព្រីនតារាង A4 ជុំគ្នា ផ្ញើសង្ខេបទៅ Telegram ឬផ្ញើរូប PNG + KHQR ម្នាក់ៗ"
          : "Batch print combined A4 statements, send month-end pack to Telegram, or share PNG + KHQR per contractor"
      }
    >
      <div className="space-y-4 text-xs sm:text-sm">
        {/* Controls Row */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "all_unpaid", label: isKm ? "មេជាងជំពាក់ទាំងអស់" : "All Unpaid" },
                { id: "aging30", label: isKm ? "ជំពាក់ ≥ ៣០ ថ្ងៃ" : "30+ Days" },
                { id: "over_limit", label: isKm ? "លើសដែនជំពាក់" : "Over Limit" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilterMode(t.id)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
                    filterMode === t.id
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <label className="text-[11px] font-bold text-slate-500">
                {isKm ? "ខែបិទបញ្ជី៖" : "Month:"}
              </label>
              <input
                type="month"
                value={monthLabel}
                onChange={(e) => setMonthLabel(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200/80 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={unpaidRows.length > 0 && selectedIds.size === unpaidRows.length}
                  onChange={toggleAll}
                  className="w-4 h-4 accent-slate-900 dark:accent-white"
                />
                <span>
                  {isKm
                    ? `បានជ្រើស ${selectedRows.length} / ${unpaidRows.length} នាក់`
                    : `Selected ${selectedRows.length} / ${unpaidRows.length}`}
                </span>
              </label>
              <span className="font-black text-rose-600 dark:text-rose-400 tabular-nums">
                {fmt(selectedTotalDue)} ({fmtKHR(selectedTotalDue)})
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                small
                variant="secondary"
                disabled={!selectedRows.length}
                onClick={handleExportCsv}
              >
                <FiDownload size={13} /> CSV
              </Button>
              <Button
                small
                variant="secondary"
                loading={sendingTg}
                loadingText={isKm ? "កំពុងផ្ញើ..." : "Sending..."}
                disabled={!selectedRows.length}
                onClick={handleSendPackTelegram}
              >
                <FiSend size={13} /> {isKm ? "ផ្ញើ Telegram" : "Send TG Pack"}
              </Button>
              <Button
                small
                disabled={!selectedRows.length}
                onClick={() =>
                  printContractorMonthlyStatementPack(selectedRows, orders, {
                    monthLabel,
                    depotSettings,
                  })
                }
                className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
              >
                <FiPrinter size={13} />{" "}
                {isKm ? `ព្រីនតារាង A4 (${selectedRows.length})` : `Print A4 Pack (${selectedRows.length})`}
              </Button>
            </div>
          </div>
        </div>

        {/* Contractors List */}
        {unpaidRows.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
            <FiFileText size={24} className="mx-auto mb-1.5 opacity-50" />
            {isKm
              ? "មិនមានមេជាងជំពាក់ត្រូវនឹងការចម្រោះនេះទេ!"
              : "No contractors with unpaid balances match this filter!"}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto custom-scroll">
            {unpaidRows.map(({ customer, summary }) => {
              const checked = selectedIds.has(customer.id);
              return (
                <div
                  key={customer.id}
                  className="p-3 flex flex-wrap items-center justify-between gap-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                >
                  <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelect(customer.id)}
                      className="mt-1 w-4 h-4 accent-slate-900 dark:accent-white shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-extrabold text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                        <span className="truncate">{customer.name}</span>
                        {summary.oldestUnpaidDays >= 30 && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 text-[10px] font-bold">
                            {summary.oldestUnpaidDays} {isKm ? "ថ្ងៃ" : "d"}
                          </span>
                        )}
                        {summary.isOverLimit && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 text-[10px] font-bold">
                            {isKm ? "លើសដែន" : "Over Limit"}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1.5">
                        <span>{customer.phone || "—"}</span>
                        {customer.site_location && (
                          <span className="inline-flex items-center gap-0.5 truncate">
                            • <FiMapPin size={10} className="shrink-0" /> {customer.site_location}
                          </span>
                        )}
                        <span>
                          • {summary.unpaidCount} {isKm ? "វិក្កយបត្រ" : "invoices"}
                        </span>
                      </div>
                    </div>
                  </label>

                  <div className="flex items-center gap-2 shrink-0 ml-auto">
                    <div className="text-right tabular-nums mr-1">
                      <div className="font-black text-rose-600 dark:text-rose-400">
                        {fmt(summary.balanceDueUsd)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {fmtKHR(summary.balanceDueUsd)}
                      </div>
                    </div>
                    <Button
                      small
                      variant="secondary"
                      disabled={sharingId === customer.id}
                      onClick={() => handleSharePng(customer, summary)}
                      title={isKm ? "ទាញយករូប PNG + KHQR" : "Download PNG + KHQR"}
                    >
                      <FiImage size={12} /> PNG
                    </Button>
                    <Button
                      small
                      variant="secondary"
                      onClick={() => handleCopyReminder(customer, summary)}
                      title={isKm ? "ចម្លងសាររំលឹក" : "Copy Reminder"}
                    >
                      {copiedId === customer.id ? <FiCheck size={12} /> : <FiCopy size={12} />}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
