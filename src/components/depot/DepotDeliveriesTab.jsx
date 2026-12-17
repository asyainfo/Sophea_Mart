import { useState, useMemo, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  FiTruck,
  FiPrinter,
  FiSend,
  FiCheckCircle,
  FiPackage,
  FiEyeOff,
  FiMapPin,
} from "react-icons/fi";
import Button from "../ui/Button";
import Modal from "../ui/Modal";
import CambodiaLocationPicker from "./CambodiaLocationPicker";
import DepotZoneFeesModal from "./DepotZoneFeesModal";
import { DEPOT_VEHICLES } from "../../data/depotCategories";
import { computeRemainingDeliveryItems, round2 } from "../../utils/depot";
import {
  printDepotDeliverySlip,
  formatDepotDeliveryTelegram,
} from "../../utils/depotPrinter";
import { sendTelegramDetailed } from "../../services/telegram";
import { depotApi } from "../../services/depotApi";
import { fmt } from "../../utils/currency";
import { formatCambodiaDateTime } from "../../utils/product";

export default function DepotDeliveriesTab({
  orders = [],
  deliveries = [],
  deliveryZones = {},
  onZonesUpdated,
  focusOrderId = null,
  onClearFocusOrder,
  actorEmail = "",
  onReload,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [hidePricesOnSlip, setHidePricesOnSlip] = useState(true);
  const [zonesModalOpen, setZonesModalOpen] = useState(false);
  const [dispatchOrder, setDispatchOrder] = useState(null);
  const [qtyInputs, setQtyInputs] = useState({});
  const [driverName, setDriverName] = useState("");
  const [vehicleInfo, setVehicleInfo] = useState(DEPOT_VEHICLES[2].value);
  const [siteLocation, setSiteLocation] = useState("");
  const [codAmount, setCodAmount] = useState("0");
  const [tripNotes, setTripNotes] = useState("");
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [sendingTgId, setSendingTgId] = useState(null);

  const pendingDeliveryOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.doc_type === "invoice" &&
          o.status !== "voided" &&
          computeRemainingDeliveryItems(o).length > 0,
      ),
    [orders],
  );

  const openDispatchModal = (order) => {
    const remaining = computeRemainingDeliveryItems(order);
    const init = {};
    remaining.forEach((r) => {
      init[r.index] = String(r.qty_remaining);
    });
    const balance = round2(
      Math.max(0, Number(order.total_usd || 0) - Number(order.paid_usd || 0)),
    );
    setDispatchOrder(order);
    setQtyInputs(init);
    setDriverName("");
    setVehicleInfo(DEPOT_VEHICLES[2].value);
    setSiteLocation(order.site_location || "");
    setCodAmount(balance > 0 ? String(balance) : "0");
    setTripNotes("");
  };

  useEffect(() => {
    if (!focusOrderId) return;
    const target = pendingDeliveryOrders.find((o) => o.id === focusOrderId);
    if (target) {
      openDispatchModal(target);
    }
    onClearFocusOrder?.();
  }, [focusOrderId, pendingDeliveryOrders, onClearFocusOrder]);

  const handleDispatchSubmit = async (e) => {
    e.preventDefault();
    if (!dispatchOrder || dispatchBusy) return;
    const existingTrips = deliveries.filter((d) => d.order_id === dispatchOrder.id).length;
    setDispatchBusy(true);
    try {
      const { data, error } = await depotApi.dispatchDeliveryTrip({
        order: dispatchOrder,
        requestedQtys: qtyInputs,
        driverName,
        vehicleInfo,
        siteLocation,
        codAmountUsd: Number(codAmount || 0),
        notes: tripNotes,
        existingTripsCount: existingTrips,
        actorEmail,
      });
      if (error) {
        triggerToast?.(error.message || "Dispatch failed", "error");
        return;
      }
      setDispatchOrder(null);
      triggerToast?.(
        isKm
          ? `🚚 បានបញ្ចេញជើងដឹក ${data.delivery.delivery_code} (ជើងទី ${data.delivery.trip_number}) & កាត់ស្តុករួចរាល់!`
          : `🚚 Dispatched ${data.delivery.delivery_code} (Trip #${data.delivery.trip_number}) & deducted stock!`,
        "success",
      );
      onReload?.(true);
    } finally {
      setDispatchBusy(false);
    }
  };

  const handleSendDeliveryTg = async (delivery) => {
    if (sendingTgId) return;
    const parentOrder = orders.find((o) => o.id === delivery.order_id);
    setSendingTgId(delivery.id);
    try {
      const res = await sendTelegramDetailed(
        formatDepotDeliveryTelegram(delivery, parentOrder),
        "HTML",
      );
      triggerToast?.(
        res.ok
          ? isKm
            ? `បានផ្ញើប័ណ្ណដឹកជញ្ជូន ${delivery.delivery_code} ទៅ Telegram!`
            : `Sent delivery slip ${delivery.delivery_code} to Telegram!`
          : `Telegram failed: ${res.error || "Check config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTgId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <FiTruck className="text-amber-600 dark:text-amber-400" />
            {isKm ? "ដឹកជញ្ជូន & ទំនិញផ្ញើទុកដេប៉ូ" : "Deliveries & Store-Held Balance"}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isKm
              ? "តាមដានទំនិញអតិថិជនទិញផ្ញើទុក បញ្ចេញឡានដឹកច្រើនជើង (ជើងទី ១, ២, ៣) និងបោះពុម្ពប័ណ្ណដឹកជញ្ជូន"
              : "Track remaining undelivered quantities, dispatch multi-trip truck deliveries, and print driver slips"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button small variant="secondary" onClick={() => setZonesModalOpen(true)}>
            <FiMapPin size={14} />{" "}
            {isKm ? "តារាងថ្លៃដឹកតាមស្រុក" : "Zone Delivery Fees"}
          </Button>
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={hidePricesOnSlip}
              onChange={(e) => setHidePricesOnSlip(e.target.checked)}
              className="accent-amber-600"
            />
            <FiEyeOff size={14} className="text-slate-500" />
            {isKm ? "លាក់តម្លៃលើប័ណ្ណដឹកជញ្ជូន" : "Hide prices on Driver Slip"}
          </label>
        </div>
      </div>

      {/* Section 1: Pending / Store-Held Orders */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-2">
            <FiPackage size={15} />
            {isKm
              ? `វិក្កយបត្រនៅសល់ទំនិញមិនទាន់ដឹក (${pendingDeliveryOrders.length})`
              : `Orders With Undelivered / Held Stock (${pendingDeliveryOrders.length})`}
          </h2>
        </div>

        {pendingDeliveryOrders.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-xs sm:text-sm text-slate-400">
            {isKm
              ? "គ្មានទំនិញកំពុងរង់ចាំដឹកជញ្ជូនទេ — វិក្កយបត្រទាំងអស់ត្រូវបានដឹកគ្រប់ ១០០%!"
              : "All confirmed orders have been delivered!"}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {pendingDeliveryOrders.map((order) => {
              const remaining = computeRemainingDeliveryItems(order);
              const tripsCount = deliveries.filter((d) => d.order_id === order.id).length;

              return (
                <div
                  key={order.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-500/30 p-4 shadow-sm space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-extrabold text-slate-900 dark:text-white">
                          {order.id}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10.5px] font-extrabold">
                          {tripsCount > 0
                            ? isKm
                              ? `ដឹករួច ${tripsCount} ជើង`
                              : `${tripsCount} trip(s) sent`
                            : isKm
                              ? "មិនទាន់ដឹក"
                              : "Not yet sent"}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {order.customer_name}
                      </div>
                      {order.site_location && (
                        <div className="text-[11px] text-slate-500">
                          📍 {order.site_location}
                        </div>
                      )}
                    </div>

                    <Button small onClick={() => openDispatchModal(order)}>
                      <FiTruck size={14} />{" "}
                      {isKm ? `បញ្ចេញជើងទី ${tripsCount + 1}` : `Dispatch Trip #${tripsCount + 1}`}
                    </Button>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 divide-y divide-slate-200/70 dark:divide-slate-800 text-xs">
                    {remaining.map((r) => (
                      <div
                        key={r.index}
                        className="px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {r.name}
                        </span>
                        <span className="shrink-0 font-extrabold text-amber-700 dark:text-amber-400">
                          {isKm ? "នៅសល់" : "Left"}: {r.qty_remaining} / {r.qty_ordered}{" "}
                          {r.sale_unit}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Section 2: Delivery Trip History */}
      <div className="space-y-3">
        <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400">
          {isKm ? `ប្រវត្តិជើងដឹកជញ្ជូន (${deliveries.length})` : `Delivery Trips Log (${deliveries.length})`}
        </h2>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-3 px-4">{isKm ? "ប័ណ្ណ / ជើង" : "Slip / Trip"}</th>
                  <th className="py-3 px-3">{isKm ? "អតិថិជន & ការដ្ឋាន" : "Customer & Site"}</th>
                  <th className="py-3 px-3">{isKm ? "ឡាន & អ្នកបើកបរ" : "Truck & Driver"}</th>
                  <th className="py-3 px-3">{isKm ? "ទំនិញដឹកជើងនេះ" : "Items Sent"}</th>
                  <th className="py-3 px-3">{isKm ? "ស្ថានភាព" : "Status"}</th>
                  <th className="py-3 px-4 text-right">{isKm ? "សកម្មភាព" : "Actions"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {deliveries.map((del) => {
                  const parentOrder = orders.find((o) => o.id === del.order_id);
                  return (
                    <tr key={del.id}>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-extrabold text-slate-900 dark:text-white">
                          {del.delivery_code}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          #{del.order_id} • {isKm ? `ជើងទី ${del.trip_number}` : `Trip #${del.trip_number}`}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {formatCambodiaDateTime(del.created_at, i18n.language)}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-800 dark:text-slate-100">
                          {parentOrder?.customer_name || "-"}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          📍 {del.site_location || parentOrder?.site_location || "-"}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-semibold">{del.vehicle_info || "-"}</div>
                        <div className="text-[11px] text-slate-500">{del.driver_name || "-"}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="space-y-0.5 text-[11px]">
                          {(del.items || []).map((it, idx) => (
                            <div key={idx}>
                              • {it.name}: <strong>{it.qty_sent} {it.sale_unit}</strong>
                            </div>
                          ))}
                          {Number(del.cod_amount_usd || 0) > 0 && (
                            <div className="text-rose-600 dark:text-rose-400 font-bold">
                              COD: {fmt(del.cod_amount_usd)}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                            del.status === "delivered"
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                              : "bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300"
                          }`}
                        >
                          {del.status === "delivered"
                            ? isKm
                              ? "ដឹកដល់ការដ្ឋាន"
                              : "Delivered"
                            : isKm
                              ? "កំពុងដឹកជញ្ជូន"
                              : "Dispatched"}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {del.status !== "delivered" && (
                            <Button
                              small
                              variant="success"
                              onClick={async () => {
                                await depotApi.markDeliveryCompleted(del.id);
                                onReload?.(true);
                              }}
                            >
                              <FiCheckCircle size={13} /> {isKm ? "ដល់ហើយ" : "Arrived"}
                            </Button>
                          )}
                          <Button
                            small
                            variant="secondary"
                            onClick={() =>
                              printDepotDeliverySlip(del, parentOrder, {
                                hidePrices: hidePricesOnSlip,
                              })
                            }
                          >
                            <FiPrinter size={13} /> {isKm ? "ប័ណ្ណដឹក" : "Slip"}
                          </Button>
                          <Button
                            small
                            variant="secondary"
                            loading={sendingTgId === del.id}
                            onClick={() => handleSendDeliveryTg(del)}
                          >
                            <FiSend size={13} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {deliveries.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      {isKm ? "មិនទាន់មានជើងដឹកជញ្ជូននៅឡើយទេ។" : "No delivery trips dispatched yet."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* DISPATCH TRIP MODAL */}
      <Modal
        open={Boolean(dispatchOrder)}
        onClose={() => !dispatchBusy && setDispatchOrder(null)}
        title={isKm ? "បញ្ចេញឡានដឹកជញ្ជូន (Dispatch Trip)" : "Dispatch Delivery Trip"}
        subtitle={
          dispatchOrder ? `#${dispatchOrder.id} • ${dispatchOrder.customer_name}` : ""
        }
        size="lg"
      >
        {dispatchOrder && (
          <form onSubmit={handleDispatchSubmit} className="space-y-4 text-xs sm:text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                  {isKm ? "ប្រភេទឡាន / ដឹកជញ្ជូន" : "Vehicle Type"}
                </label>
                <select
                  value={vehicleInfo}
                  onChange={(e) => setVehicleInfo(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
                >
                  {DEPOT_VEHICLES.map((v) => (
                    <option key={v.value} value={v.value}>
                      {isKm ? v.km : v.en}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                  {isKm ? "ឈ្មោះអ្នកបើកបរ / លេខទូរស័ព្ទ" : "Driver Name"}
                </label>
                <input
                  type="text"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder={isKm ? "ឧ. បង ធី (012...)" : "Driver name..."}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                  {isKm ? "ប្រាក់ត្រូវប្រមូល COD ($)" : "COD to Collect ($)"}
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={codAmount}
                  onChange={(e) => setCodAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
                />
              </div>
            </div>

            <CambodiaLocationPicker
              value={siteLocation}
              onChange={setSiteLocation}
              defaultProvinceId="prey_veng"
              label={
                isKm
                  ? "ទីតាំងដឹកជញ្ជូន (ខេត្តព្រៃវែង / ស្រុក / ឃុំ / ភូមិ)"
                  : "Driver Delivery Location (Province / District / Commune / Village)"
              }
            />

            {/* Remaining items table with qty input for THIS trip */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                  {isKm ? "បញ្ចូលចំនួនទំនិញដឹកជើងនេះ (នឹងកាត់ស្តុកស្វ័យប្រវត្តិ)" : "Quantities for This Trip (Auto-Deducts Stock)"}
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {computeRemainingDeliveryItems(dispatchOrder).map((r) => (
                  <div
                    key={r.index}
                    className="p-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {r.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {isKm ? "ទិញសរុប" : "Ordered"}: {r.qty_ordered} •{" "}
                        {isKm ? "ដឹករួច" : "Sent"}: {r.qty_delivered} •{" "}
                        <strong className="text-amber-600">
                          {isKm ? "នៅសល់" : "Left"}: {r.qty_remaining} {r.sale_unit}
                        </strong>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        max={r.qty_remaining}
                        value={qtyInputs[r.index] ?? "0"}
                        onChange={(e) =>
                          setQtyInputs((prev) => ({ ...prev, [r.index]: e.target.value }))
                        }
                        className="w-24 px-2.5 py-1.5 rounded-xl border border-amber-300 dark:border-amber-500/40 bg-white dark:bg-slate-950 text-center font-extrabold text-amber-700 dark:text-amber-300"
                      />
                      <span className="text-xs font-bold text-slate-500">{r.sale_unit}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                {isKm ? "កំណត់ចំណាំជើងដឹក" : "Trip Notes"}
              </label>
              <input
                type="text"
                value={tripNotes}
                onChange={(e) => setTripNotes(e.target.value)}
                placeholder={isKm ? "ឧ. ទូរស័ព្ទទៅមេជាងមុនដល់ ១៥ នាទី..." : "e.g. Call site foreman 15 min before arrival..."}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" type="button" onClick={() => setDispatchOrder(null)} disabled={dispatchBusy}>
                {isKm ? "បោះបង់" : "Cancel"}
              </Button>
              <Button type="submit" loading={dispatchBusy}>
                <FiTruck size={14} />{" "}
                {isKm ? "បញ្ជាក់ការដឹក & កាត់ស្តុក" : "Confirm Dispatch & Deduct Stock"}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <DepotZoneFeesModal
        open={zonesModalOpen}
        onClose={() => setZonesModalOpen(false)}
        deliveryZones={deliveryZones}
        actorEmail={actorEmail}
        onSaved={onZonesUpdated}
        triggerToast={triggerToast}
      />
    </div>
  );
}
