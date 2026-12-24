import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  FiTruck,
  FiSend,
  FiPrinter,
  FiImage,
  FiCopy,
  FiCheck,
  FiExternalLink,
  FiUser,
  FiPhone,
  FiMapPin,
  FiDollarSign,
  FiCheckCircle,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { DEPOT_VEHICLES } from "../data/depotCategories";
import {
  formatDriverPickListPlainText,
  formatDriverPickListTelegram,
  printDriverPickList,
  shareOrDownloadDriverPickListImage,
} from "../utils/printer/invoices";
import { sendTelegramDetailed } from "../../../shared/services/telegram";
import { depotApi } from "../services/depotApi";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { round2 } from "../utils/depot";

/**
 * 1-Tap Driver Pick-List Receipt Modal:
 * Owner sends a clean checklist receipt (Image PNG, Telegram Bot, Direct Telegram Share, or A5 Print)
 * straight to the driver so they prepare & load items without any phone calls!
 */
export default function DriverPickListModal({
  open,
  onClose,
  order,
  depotSettings,
  onOrderUpdated,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const savedDrivers = Array.isArray(depotSettings?.drivers) ? depotSettings.drivers : [];

  const [driverName, setDriverName] = useState("");
  const [driverTelegram, setDriverTelegram] = useState("");
  const [vehicleInfo, setVehicleInfo] = useState(DEPOT_VEHICLES[2].value);
  const [hidePrices, setHidePrices] = useState(
    depotSettings?.hide_prices_on_driver_slip !== false,
  );
  const [showCod, setShowCod] = useState(depotSettings?.show_cod_on_driver_slip !== false);
  const [driverNote, setDriverNote] = useState("");
  const [sendingTg, setSendingTg] = useState(false);
  const [sharingPng, setSharingPng] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const first = savedDrivers[0];
    setDriverName(first?.name || "");
    setDriverTelegram(first?.telegram || "");
    setVehicleInfo(first?.vehicle || DEPOT_VEHICLES[2].value);
    setHidePrices(depotSettings?.hide_prices_on_driver_slip !== false);
    setShowCod(depotSettings?.show_cod_on_driver_slip !== false);
    setDriverNote("");
    setCopied(false);
  }, [open, order?.id]);

  if (!order) return null;

  const items = Array.isArray(order.items) ? order.items : [];
  const balUsd = round2(
    Math.max(0, Number(order.total_usd || 0) - Number(order.paid_usd || 0)),
  );

  const slipOptions = {
    driverName: driverName.trim(),
    vehicleInfo: vehicleInfo.trim(),
    hidePrices,
    showCod,
    driverNote: driverNote.trim(),
    depotSettings,
  };

  // Quietly mark order as "Sent to Driver" (delivery_status='partial') AND log trip for Driver COD Reconciliation
  const markSentToDriver = async () => {
    const cleanDriver = driverName.trim() || "អ្នកដឹកទូទៅ";
    const codExpected = showCod ? balUsd : 0;
    await depotApi.logDriverDispatch({
      order,
      driverName: cleanDriver,
      vehicleInfo: vehicleInfo.trim(),
      codAmountUsd: codExpected,
      notes: driverNote.trim(),
    });
    if (order.delivery_status === "pending") {
      const note = `អ្នកដឹក៖ ${cleanDriver}`;
      await depotApi.updateOrderDeliveryStatus(order, "partial", note);
    }
    onOrderUpdated?.();
  };

  const handleShareImage = async () => {
    if (sharingPng) return;
    setSharingPng(true);
    try {
      const res = await shareOrDownloadDriverPickListImage(order, slipOptions);
      await markSentToDriver();
      if (res.shared) {
        triggerToast?.(
          isKm ? "បានបើកផ្ទាំងចែករំលែករូបប័ណ្ណដឹក!" : "Opened share sheet for Driver Pick-List!",
          "success",
        );
      } else if (res.downloaded) {
        triggerToast?.(
          isKm
            ? "បានទាញយករូបភាពប័ណ្ណដឹក (PNG) — ផ្ញើទៅអ្នកដឹកបានភ្លាមៗ!"
            : "Downloaded Driver Pick-List PNG!",
          "success",
        );
      }
    } finally {
      setSharingPng(false);
    }
  };

  const handleSendTelegramBot = async () => {
    if (sendingTg) return;
    setSendingTg(true);
    try {
      const html = formatDriverPickListTelegram(order, slipOptions);
      const res = await sendTelegramDetailed(html, "HTML");
      if (res.ok) {
        await markSentToDriver();
      }
      triggerToast?.(
        res.ok
          ? isKm
            ? `បានផ្ញើប័ណ្ណរៀបទំនិញ #${order.id} ទៅ Telegram ជោគជ័យ!`
            : `Sent Driver Pick-List #${order.id} to Telegram!`
          : `Telegram: ${res.error || "Check config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTg(false);
    }
  };

  const handleDirectTelegramShare = () => {
    const plain = formatDriverPickListPlainText(order, slipOptions);
    const cleanUser = driverTelegram.trim().replace(/^@/, "");
    const targetUrl = cleanUser
      ? `https://t.me/${encodeURIComponent(cleanUser)}?text=${encodeURIComponent(plain)}`
      : `https://t.me/share/url?url=${encodeURIComponent("https://sopheamart.store")}&text=${encodeURIComponent(plain)}`;

    // Open Telegram SYNCHRONOUSLY inside tap gesture so iOS/Safari/Chrome never popup-block it!
    const win = window.open(targetUrl, "_blank", "noopener,noreferrer");
    if (!win) {
      window.location.href = targetUrl;
    }

    navigator.clipboard?.writeText?.(plain).catch(() => {});
    markSentToDriver().catch(() => {});
    triggerToast?.(
      isKm
        ? "បានបើក Telegram និងចម្លងបញ្ជីទំនិញរួចរាល់!"
        : "Opened Telegram with Pick-List text copied!",
      "success",
    );
  };

  const handleCopyChecklist = async () => {
    try {
      await navigator.clipboard.writeText(formatDriverPickListPlainText(order, slipOptions));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      await markSentToDriver();
      triggerToast?.(
        isKm ? "បានចម្លងបញ្ជីរៀបទំនិញសម្រាប់អ្នកដឹក!" : "Copied Driver Pick-List!",
        "success",
      );
    } catch {
      triggerToast?.("Clipboard unavailable", "error");
    }
  };

  const handlePrint = async () => {
    printDriverPickList(order, slipOptions);
    await markSentToDriver();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={
        isKm
          ? `ប័ណ្ណរៀបទំនិញផ្ញើអ្នកដឹក — #${order.id}`
          : `Driver Pick-List Receipt — #${order.id}`
      }
      subtitle={
        isKm
          ? "ផ្ញើប័ណ្ណនេះទៅអ្នកដឹក ដើម្បីរៀបទំនិញឡើងឡាន និងដឹកជូនអតិថិជនដោយមិនបាច់ហៅទូរស័ព្ទប្រាប់"
          : "Send this checklist straight to your driver so they load & deliver without phone calls"
      }
    >
      <div className="space-y-4 text-xs sm:text-sm">
        {/* Saved Driver 1-Tap Chips */}
        {savedDrivers.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-slate-500">
              {isKm ? "ជ្រើសអ្នកដឹកប្រចាំដេប៉ូ (១ ចុច)៖" : "Quick Select Saved Driver:"}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {savedDrivers.map((d) => {
                const selected = driverName === d.name;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setDriverName(d.name);
                      setVehicleInfo(d.vehicle || vehicleInfo);
                      setDriverTelegram(d.telegram || "");
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center gap-1.5 ${
                      selected
                        ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                        : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100"
                    }`}
                  >
                    <FiTruck size={12} /> {d.name} {d.vehicle ? `(${d.vehicle})` : ""}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Driver & Vehicle Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
              {isKm ? "ឈ្មោះអ្នកដឹកជញ្ជូន" : "Driver Name"}
            </label>
            <input
              type="text"
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              placeholder={isKm ? "ឧ. បង ធី" : "Driver name"}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold outline-none"
            />
          </div>
          <div>
            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
              {isKm ? "រថយន្ត / ផ្លាកលេខ" : "Vehicle"}
            </label>
            <input
              type="text"
              value={vehicleInfo}
              onChange={(e) => setVehicleInfo(e.target.value)}
              placeholder={isKm ? "ឧ. ឡាន 2.5T" : "Truck"}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 outline-none"
            />
          </div>
          <div>
            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
              {isKm ? "ចំណាំបន្ថែមឱ្យអ្នកដឹក" : "Note to Driver"}
            </label>
            <input
              type="text"
              value={driverNote}
              onChange={(e) => setDriverNote(e.target.value)}
              placeholder={isKm ? "ឧ. ដឹកដល់ម៉ោង ២ រសៀល..." : "e.g. Call customer before arrival"}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 outline-none"
            />
          </div>
        </div>

        {/* Options toggles */}
        <div className="flex flex-wrap items-center gap-4 text-xs font-bold text-slate-600 dark:text-slate-300">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={hidePrices}
              onChange={(e) => setHidePrices(e.target.checked)}
              className="accent-slate-900 dark:accent-white"
            />
            {isKm ? "លាក់តម្លៃទំនិញ" : "Hide item prices"}
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showCod}
              onChange={(e) => setShowCod(e.target.checked)}
              className="accent-slate-900 dark:accent-white"
            />
            {isKm ? "បង្ហាញប្រាក់ COD ត្រូវប្រមូល" : "Show COD balance"}
          </label>
        </div>

        {/* Clean Driver Pick-List Visual Preview */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-950">
          <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-extrabold tracking-wide">
                {depotSettings?.depot_name_km || "ដេប៉ូលក់គ្រឿងសំណង់ សុខលាង"}
              </div>
              <div className="text-[11px] text-slate-300">
                {isKm ? "ប័ណ្ណរៀបទំនិញសម្រាប់អ្នកដឹក (DRIVER PICK-LIST)" : "DRIVER PICK-LIST"}
              </div>
            </div>
            <span className="font-mono text-xs font-extrabold text-amber-400">
              #{order.id}
            </span>
          </div>

          <div className="p-3.5 space-y-3">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs space-y-1">
              <div className="font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-x-2">
                <span className="inline-flex items-center gap-1">
                  <FiUser size={12} /> {order.customer_name || "អតិថិជនទូទៅ"}
                </span>
                {order.customer_phone && (
                  <span className="text-slate-500 inline-flex items-center gap-1">
                    • <FiPhone size={11} /> {order.customer_phone}
                  </span>
                )}
              </div>
              <div className="text-slate-600 dark:text-slate-300 flex items-center gap-1">
                <FiMapPin size={12} className="shrink-0" />
                <span>{order.site_location || (isKm ? "យកនៅដេប៉ូផ្ទាល់" : "Depot Pickup")}</span>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden">
              {items.map((it, idx) => (
                <div
                  key={idx}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-4 h-4 rounded border border-slate-400 shrink-0" />
                    <span className="font-bold text-slate-900 dark:text-white truncate">
                      {idx + 1}. {it.name}
                      {it.spec ? (
                        <span className="font-normal text-slate-400"> ({it.spec})</span>
                      ) : null}
                    </span>
                  </div>
                  <div className="font-extrabold text-slate-900 dark:text-white shrink-0">
                    {it.qty_ordered} {it.sale_unit || it.base_unit}
                    {!hidePrices && (
                      <span className="text-slate-400 font-semibold ml-1.5">
                        ({fmt(it.line_total_usd)})
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {showCod && (
              <div
                className={`px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 ${
                  balUsd > 0.009
                    ? "bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30"
                    : "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30"
                }`}
              >
                {balUsd > 0.009 ? (
                  <>
                    <FiDollarSign size={14} className="shrink-0" />
                    <span>
                      {isKm
                        ? `ប្រាក់ត្រូវប្រមូល (COD)៖ ${fmt(balUsd)} (${fmtKHR(balUsd)})`
                        : `Cash to Collect (COD): ${fmt(balUsd)} (${fmtKHR(balUsd)})`}
                    </span>
                  </>
                ) : (
                  <>
                    <FiCheckCircle size={14} className="shrink-0" />
                    <span>
                      {isKm
                        ? "អតិថិជនបានទូទាត់ពេញរួចរាល់ (មិនបាច់យកប្រាក់)"
                        : "Paid in Full — No Cash Collection Needed"}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 1-Tap Action Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <Button
            small
            loading={sharingPng}
            loadingText={isKm ? "កំពុងបង្កើត..." : "Generating..."}
            onClick={handleShareImage}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiImage size={14} /> {isKm ? "ផ្ញើជារូបភាព" : "Share PNG"}
          </Button>

          <Button small variant="secondary" onClick={handleDirectTelegramShare}>
            <FiExternalLink size={14} />{" "}
            {driverTelegram
              ? `@${driverTelegram}`
              : isKm
                ? "ផ្ញើ Telegram ផ្ទាល់"
                : "Direct Telegram"}
          </Button>

          <Button
            small
            variant="secondary"
            loading={sendingTg}
            loadingText={isKm ? "កំពុងផ្ញើ..." : "Sending..."}
            onClick={handleSendTelegramBot}
          >
            <FiSend size={14} /> {isKm ? "ផ្ញើ Telegram Bot" : "Telegram Bot"}
          </Button>

          <Button small variant="secondary" onClick={handlePrint}>
            <FiPrinter size={14} /> {isKm ? "បោះពុម្ព A5" : "Print A5"}
          </Button>
        </div>

        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={handleCopyChecklist}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            {copied ? <FiCheck size={13} className="text-emerald-600" /> : <FiCopy size={13} />}
            {copied
              ? isKm
                ? "បានចម្លងបញ្ជីរួចរាល់"
                : "Copied checklist"
              : isKm
                ? "ចម្លងបញ្ជីទំនិញជាអត្ថបទ"
                : "Copy checklist text"}
          </button>

          <Button small variant="secondary" onClick={onClose}>
            {isKm ? "បិទ" : "Close"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
