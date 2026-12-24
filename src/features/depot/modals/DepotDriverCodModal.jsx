import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  FiTruck,
  FiPrinter,
  FiSend,
  FiCheckCircle,
  FiDollarSign,
  FiClock,
  FiMapPin,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { buildDriverCodSummary } from "../utils/depot";
import {
  formatDriverCodClosingTelegram,
  printDriverCodClosingSheet,
} from "../utils/printer/invoices";
import { sendTelegramDetailed } from "../../../shared/services/telegram";
import { depotApi } from "../services/depotApi";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { toCambodiaDateKey } from "../../mart/utils/product";

/**
 * Driver Cash-on-Delivery (COD) Reconciliation Modal (បូកសរុបប្រាក់អ្នកដឹកប្រចាំថ្ងៃ)
 * Tracks every dispatched village delivery trip by driver, how much COD cash each driver
 * should collect vs handed back to the owner, and lets the owner reconcile cash or mark credit in 1 tap.
 */
export default function DepotDriverCodModal({
  open,
  onClose,
  deliveries = [],
  orders = [],
  payments = [],
  depotSettings = null,
  actorEmail = "",
  onReload,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");
  const todayKey = useMemo(() => toCambodiaDateKey(new Date()), []);

  const [dateMode, setDateMode] = useState("today"); // "today" | "all_pending" | "date"
  const [selectedDate, setSelectedDate] = useState(() => todayKey);
  const [sendingTg, setSendingTg] = useState(false);

  // Per-trip inline handover form overrides
  const [cashByTrip, setCashByTrip] = useState({});
  const [methodByTrip, setMethodByTrip] = useState({});
  const [busyTripKey, setBusyTripKey] = useState(null);

  const effectiveDateKey =
    dateMode === "all_pending" ? "all_pending" : dateMode === "date" ? selectedDate : todayKey;

  const dateLabel = useMemo(() => {
    if (dateMode === "all_pending") return isKm ? "ជើងកំពុងដឹកទាំងអស់" : "All Pending Trips";
    return effectiveDateKey;
  }, [dateMode, effectiveDateKey, isKm]);

  const codSummary = useMemo(
    () =>
      buildDriverCodSummary({
        deliveries,
        orders,
        payments,
        dateKey: effectiveDateKey,
        toDateKey: toCambodiaDateKey,
      }),
    [deliveries, orders, payments, effectiveDateKey],
  );

  const getTripCashInput = (trip) => {
    if (Object.prototype.hasOwnProperty.call(cashByTrip, trip.tripKey)) {
      return cashByTrip[trip.tripKey];
    }
    return String(trip.pendingCodUsd || 0);
  };

  const handleReconcile = async (trip, asCredit = false) => {
    if (busyTripKey) return;
    const cashUsd = asCredit ? 0 : Math.max(0, Number(getTripCashInput(trip) || 0));
    const method = methodByTrip[trip.tripKey] || "cash";
    setBusyTripKey(trip.tripKey);
    try {
      const { error } = await depotApi.reconcileDriverCodTrip({
        trip,
        cashReceivedUsd: cashUsd,
        paymentMethod: method,
        note: asCredit ? "ដឹកដល់ (អតិថិជនជំពាក់)" : "",
        actorEmail,
      });
      if (error) {
        triggerToast?.(error.message || "Reconciliation failed", "error");
        return;
      }
      triggerToast?.(
        asCredit
          ? isKm
            ? `បានបិទជើងដឹក #${trip.orderId} (រក្សាជាបំណុលជំពាក់)!`
            : `Closed trip #${trip.orderId} (kept on credit)!`
          : isKm
            ? `បានទទួលប្រាក់ COD ${fmt(cashUsd)} ពី ${trip.driverName}!`
            : `Received ${fmt(cashUsd)} COD from ${trip.driverName}!`,
        "success",
      );
      onReload?.(true);
    } finally {
      setBusyTripKey(null);
    }
  };

  const handleSendTelegram = async () => {
    if (sendingTg) return;
    setSendingTg(true);
    try {
      const html = formatDriverCodClosingTelegram(codSummary, {
        dateLabel,
        depotSettings,
      });
      const res = await sendTelegramDetailed(html, "HTML");
      triggerToast?.(
        res.ok
          ? isKm
            ? "បានផ្ញើរបាយការណ៍បូកសរុបប្រាក់អ្នកដឹក (COD) ទៅ Telegram!"
            : "Sent Driver COD Closing to Telegram!"
          : `Telegram: ${res.error || "Check config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTg(false);
    }
  };

  const s = codSummary.summary;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={
        isKm
          ? "បូកសរុបប្រាក់អ្នកដឹកជញ្ជូន (Driver COD Closing)"
          : "Driver Cash-on-Delivery (COD) Reconciliation"
      }
      subtitle={
        isKm
          ? "ផ្ទៀងផ្ទាត់ប្រាក់ដែលអ្នកដឹកប្រមូលពីអតិថិជនតាមភូមិ ធៀបនឹងប្រាក់ប្រគល់ជូនម្ចាស់ដេប៉ូល្ងាចនេះ"
          : "Track village delivery COD cash collected by each driver vs handed back to the depot owner"
      }
    >
      <div className="space-y-4 text-xs sm:text-sm">
        {/* Top Filter & Export Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "today", label: isKm ? `ថ្ងៃនេះ (${todayKey})` : `Today (${todayKey})` },
              { id: "all_pending", label: isKm ? "ជើងកំពុងដឹកទាំងអស់" : "All Open Trips" },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setDateMode(m.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
                  dateMode === m.id
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                {m.label}
              </button>
            ))}
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                setDateMode("date");
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              small
              variant="secondary"
              onClick={() =>
                printDriverCodClosingSheet(codSummary, { dateLabel, depotSettings })
              }
            >
              <FiPrinter size={13} /> {isKm ? "ព្រីនតារាង A4" : "Print A4"}
            </Button>
            <Button
              small
              loading={sendingTg}
              onClick={handleSendTelegram}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              <FiSend size={13} /> Telegram
            </Button>
          </div>
        </div>

        {/* 4 COD Summary KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[10.5px] font-bold text-slate-500">
              {isKm ? "ជើងដឹកសរុប" : "Total Trips"}
            </div>
            <div className="text-lg font-black text-slate-900 dark:text-white mt-0.5">
              {s.totalTrips}
            </div>
            <div className="text-[10px] text-slate-400">
              {s.deliveredTrips} {isKm ? "រួច" : "done"} • {s.pendingTrips}{" "}
              {isKm ? "កំពុងដឹក" : "open"}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[10.5px] font-bold text-slate-500">
              {isKm ? "COD ត្រូវប្រមូល" : "Expected COD"}
            </div>
            <div className="text-lg font-black text-slate-900 dark:text-white mt-0.5">
              {fmt(s.totalExpectedCodUsd)}
            </div>
            <div className="text-[10px] text-slate-400">{fmtKHR(s.totalExpectedCodUsd)}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[10.5px] font-bold text-slate-500">
              {isKm ? "ប្រគល់ជូនដេប៉ូរួច" : "Handed Over"}
            </div>
            <div className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
              {fmt(s.totalCollectedCodUsd)}
            </div>
            <div className="text-[10px] text-slate-400">{fmtKHR(s.totalCollectedCodUsd)}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[10.5px] font-bold text-slate-500">
              {isKm ? "នៅជាប់នឹងអ្នកដឹក" : "Still With Drivers"}
            </div>
            <div
              className={`text-lg font-black mt-0.5 ${
                s.totalPendingCodUsd > 0.009
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {fmt(s.totalPendingCodUsd)}
            </div>
            <div className="text-[10px] text-slate-400">{fmtKHR(s.totalPendingCodUsd)}</div>
          </div>
        </div>

        {/* Driver Groups & Individual Trip Handover */}
        {codSummary.drivers.length === 0 ? (
          <div className="p-8 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-400 space-y-1">
            <FiTruck size={26} className="mx-auto opacity-50" />
            <div className="font-bold">
              {isKm
                ? "មិនមានជើងដឹកជញ្ជូនសម្រាប់ថ្ងៃនេះទេ"
                : "No dispatched driver trips for this date"}
            </div>
            <div>
              {isKm
                ? "ពេលអ្នកចុច «ប័ណ្ណផ្ញើអ្នកដឹក» លើវិក្កយបត្រ ជើងដឹកនឹងបង្ហាញនៅទីនេះដោយស្វ័យប្រវត្តិ!"
                : "Whenever you send a Driver Pick-List on an invoice, the trip appears here automatically."}
            </div>
          </div>
        ) : (
          <div className="space-y-3 max-h-[52dvh] overflow-y-auto custom-scroll pr-0.5">
            {codSummary.drivers.map((drv) => (
              <div
                key={drv.driverKey}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900"
              >
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FiTruck className="text-slate-600 dark:text-slate-300" />
                    <span className="font-extrabold text-slate-900 dark:text-white">
                      {drv.driverName}
                    </span>
                    {drv.vehicleInfo && (
                      <span className="text-[11px] text-slate-500">({drv.vehicleInfo})</span>
                    )}
                    <span className="px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                      {drv.tripsCount} {isKm ? "ជើង" : "trips"}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-extrabold tabular-nums">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {isKm ? "ប្រគល់" : "Paid"}: {fmt(drv.collectedCodUsd)}
                    </span>
                    <span
                      className={
                        drv.pendingCodUsd > 0.009
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-slate-400"
                      }
                    >
                      {isKm ? "នៅជាប់" : "Pending"}: {fmt(drv.pendingCodUsd)}
                    </span>
                  </div>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {drv.trips.map((trip) => (
                    <div
                      key={trip.tripKey}
                      className="p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-900 dark:text-white">
                            {trip.orderId}
                          </span>
                          {trip.isDelivered ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 text-[10px] font-extrabold">
                              <FiCheckCircle size={10} /> {isKm ? "ដឹករួច / បិទជើង" : "Closed"}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 text-[10px] font-extrabold">
                              <FiClock size={10} /> {isKm ? "កំពុងដឹក" : "Out for Delivery"}
                            </span>
                          )}
                          <span className="font-bold text-slate-700 dark:text-slate-200">
                            {trip.customerName}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1.5">
                          <span className="inline-flex items-center gap-0.5 truncate">
                            {trip.siteLocation ? (
                              <>
                                <FiMapPin size={10} className="shrink-0" /> {trip.siteLocation}
                              </>
                            ) : (
                              "—"
                            )}
                          </span>
                          <span>•</span>
                          <span>
                            {isKm ? "COD ត្រូវប្រមូល" : "Expected COD"}:{" "}
                            <strong>{fmt(trip.expectedCodUsd)}</strong>
                          </span>
                          {trip.collectedCodUsd > 0.009 && (
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                              • {isKm ? "បានប្រគល់" : "Handed"}: {fmt(trip.collectedCodUsd)}
                            </span>
                          )}
                        </div>
                      </div>

                      {!trip.isDelivered && (
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={getTripCashInput(trip)}
                            onChange={(e) =>
                              setCashByTrip((prev) => ({
                                ...prev,
                                [trip.tripKey]: e.target.value,
                              }))
                            }
                            aria-label="COD cash handed over"
                            className="w-24 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-black tabular-nums"
                          />
                          <select
                            value={methodByTrip[trip.tripKey] || "cash"}
                            onChange={(e) =>
                              setMethodByTrip((prev) => ({
                                ...prev,
                                [trip.tripKey]: e.target.value,
                              }))
                            }
                            className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold"
                          >
                            <option value="cash">{isKm ? "សាច់ប្រាក់" : "Cash"}</option>
                            <option value="bank">ABA/KHQR</option>
                          </select>
                          <Button
                            small
                            variant="success"
                            loading={busyTripKey === trip.tripKey}
                            onClick={() => handleReconcile(trip, false)}
                          >
                            <FiDollarSign size={12} />{" "}
                            {isKm ? "ទទួលប្រាក់ & បិទជើង" : "Receive & Close"}
                          </Button>
                          {trip.pendingCodUsd > 0.009 && (
                            <Button
                              small
                              variant="secondary"
                              disabled={busyTripKey === trip.tripKey}
                              onClick={() => handleReconcile(trip, true)}
                              title={isKm ? "ដឹកដល់ — អតិថិជនជំពាក់មិនទាន់បង់" : "Delivered on Credit"}
                            >
                              {isKm ? "ដឹកដល់ (ជំពាក់)" : "On Credit"}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
