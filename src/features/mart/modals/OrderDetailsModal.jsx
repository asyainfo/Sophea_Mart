import { useState, useEffect, useCallback } from "react";
import {
  FiPackage,
  FiCheckCircle,
  FiImage,
  FiClock,
  FiPrinter,
  FiBluetooth,
  FiShare2,
} from "react-icons/fi";
import { supabase } from "../../../shared/services/supabase";
import { useStore } from "../../../shared/hooks/useStore";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { normalizeImageUrl, formatCambodiaDateTime } from "../utils/product";
import {
  getPrinterStatus,
  loadPrinterPrefs,
  savePrinterPrefs,
  printReceiptSystem,
  printReceiptBluetooth,
  connectBluetoothPrinter,
  shareOrDownloadReceiptImage,
} from "../../../shared/utils/thermalPrinter";
import { useTranslation } from "react-i18next";

export default function OrderDetailsModal({ open, onClose, orderId }) {
  const { t, i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");
  const { products: cachedProducts = [] } = useStore() || {};

  const [order, setOrder] = useState(null);
  const [items, setItems] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [brokenImages, setBrokenImages] = useState({});
  const [printerPrefs, setPrinterPrefs] = useState(() => loadPrinterPrefs());
  const [printerStatus, setPrinterStatus] = useState(() => getPrinterStatus());
  const [printingBt, setPrintingBt] = useState(false);
  const [sharingImg, setSharingImg] = useState(false);

  useEffect(() => {
    const syncPrinter = () => {
      setPrinterPrefs(loadPrinterPrefs());
      setPrinterStatus(getPrinterStatus());
    };
    window.addEventListener("thermal-printer-changed", syncPrinter);
    return () => window.removeEventListener("thermal-printer-changed", syncPrinter);
  }, []);

  const fetchOrderDetails = useCallback(async () => {
    if (!orderId) return;
    setIsLoading(true);
    setBrokenImages({});

    try {
      const [orderRes, itemsRes] = await Promise.all([
        supabase.from("Orders").select("*").eq("id", orderId).single(),
        supabase.from("order_items").select("*").eq("order_id", orderId),
      ]);

      if (orderRes.error) throw orderRes.error;
      if (itemsRes.error) throw itemsRes.error;

      setOrder(orderRes.data);
      let mergedItems = itemsRes.data || [];

      if (mergedItems.length > 0) {
        const localProductMap = new Map(
          (cachedProducts || []).map((p) => [p.id, p.image]),
        );

        const missingProductIds = [
          ...new Set(
            mergedItems
              .map((i) => i.product_id)
              .filter((id) => id && !localProductMap.has(id)),
          ),
        ];

        if (missingProductIds.length > 0) {
          const { data: missingProds } = await supabase
            .from("products")
            .select("id, image")
            .in("id", missingProductIds);
          (missingProds || []).forEach((p) => {
            if (p.id && p.image) localProductMap.set(p.id, p.image);
          });
        }

        mergedItems = mergedItems.map((item) => {
          const matchedImage = item.product_id
            ? localProductMap.get(item.product_id) || null
            : null;
          return {
            ...item,
            image: normalizeImageUrl(matchedImage || item.image || item.product_image),
          };
        });
      }

      setItems(mergedItems);
    } catch (error) {
      console.error("Error fetching order details:", error.message);
    } finally {
      setIsLoading(false);
    }
  }, [orderId, cachedProducts]);

  useEffect(() => {
    if (open && orderId) fetchOrderDetails();
  }, [open, orderId, fetchOrderDetails]);

  if (isLoading) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={`${t("order_modal.order", "Order")} #${orderId || ""}`}
      >
        <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
          {t("order_modal.loading", "Loading details...")}
        </div>
      </Modal>
    );
  }

  if (!order) return null;

  const receiptImageUrl = normalizeImageUrl(
    order.receipt_url || order.payment_proof_url || "",
  );
  const totalQuantitiesCount = items.reduce(
    (sum, i) => sum + Number(i.quantity || 1),
    0,
  );
  const receiptWidth = printerPrefs.paperWidth || "80mm";

  const receiptPayload = {
    id: order.id,
    date: order.created_at
      ? formatCambodiaDateTime(order.created_at, i18n.language)
      : "",
    paymentMethod: order.payment_method || "cash",
    bankName: order.bank_name || "",
    items: items.map((item) => ({
      name: item.product_name,
      qty: Number(item.quantity || 1),
      price: Number(item.price || 0),
    })),
    subtotalUsd:
      Number(order.total_usd || 0) + Number(order.discount_usd || 0),
    discountUsd: Number(order.discount_usd || 0),
    totalUsd: Number(order.total_usd || 0),
  };

  const handlePrintBluetooth = async () => {
    if (printingBt) return;
    setPrintingBt(true);
    try {
      if (!getPrinterStatus().connected) {
        await connectBluetoothPrinter();
      }
      await printReceiptBluetooth(receiptPayload, receiptWidth);
    } catch (err) {
      if (err?.name !== "NotFoundError") {
        window.dispatchEvent(
          new CustomEvent("global-toast", {
            detail: {
              message: err?.message || "Bluetooth print failed",
              type: "error",
            },
          }),
        );
      }
    } finally {
      setPrintingBt(false);
    }
  };

  const handleShareReceiptImage = async () => {
    if (sharingImg) return;
    setSharingImg(true);
    try {
      const res = await shareOrDownloadReceiptImage(receiptPayload, receiptWidth);
      if (res?.mode === "downloaded") {
        window.dispatchEvent(
          new CustomEvent("global-toast", {
            detail: {
              message: isKm
                ? "បានរក្សាទុករូបភាពវិក្កយបត្រ (PNG)!"
                : "Receipt PNG image saved!",
              type: "success",
            },
          }),
        );
      }
    } catch (err) {
      window.dispatchEvent(
        new CustomEvent("global-toast", {
          detail: {
            message: err?.message || "Could not export receipt image",
            type: "error",
          },
        }),
      );
    } finally {
      setSharingImg(false);
    }
  };

  return (
    <>

      <Modal
        open={open}
        onClose={onClose}
        title={`${t("order_modal.order", "Order")} #${order.id}`}
        size="lg"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Packing List */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <FiPackage size={17} className="text-blue-600 dark:text-blue-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t("order_modal.items_purchased", "Items Purchased")}
              </h3>
              <span className="ml-auto px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 text-xs font-bold">
                {totalQuantitiesCount} {t("pos.items_unit", "items")}
              </span>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-950/40">
              <div className="max-h-72 overflow-y-auto custom-scroll divide-y divide-slate-100 dark:divide-slate-800">
                {items.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    {t("order_modal.no_items", "No items found for this order.")}
                  </div>
                ) : (
                  items.map((item) => {
                    const qty = Number(item.quantity || 1);
                    const price = Number(item.price || 0);
                    const showImg = item.image && !brokenImages[item.id];
                    return (
                      <div key={item.id} className="flex items-center gap-3 p-3">
                        <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0">
                          {showImg ? (
                            <img
                              src={item.image}
                              alt={item.product_name || "Item"}
                              onError={() =>
                                setBrokenImages((prev) => ({ ...prev, [item.id]: true }))
                              }
                              className="w-full h-full object-contain p-1 bg-white dark:bg-slate-900"
                            />
                          ) : (
                            <FiPackage size={18} className="text-slate-400" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {item.product_name}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {fmt(price)} × {qty}
                          </div>
                        </div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">
                          {fmt(Math.round(price * qty * 100) / 100)}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 space-y-1">
                {Number(order.discount_usd || 0) > 0 && (
                  <div className="flex items-center justify-between text-xs text-rose-600 dark:text-rose-400 font-semibold">
                    <span>{t("pos.discount", "Discount")}</span>
                    <span>−{fmt(order.discount_usd)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                    {t("order_modal.total_usd", "Total USD")}
                  </span>
                  <span className="text-lg font-extrabold text-blue-600 dark:text-blue-400">
                    {fmt(order.total_usd)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>{t("order_modal.total_khr", "Total KHR")}</span>
                  <span className="font-semibold">{fmtKHR(order.total_usd)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Payment & Receipt */}
          <div className="flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <FiImage size={17} className="text-blue-600 dark:text-blue-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t("order_modal.payment_details", "Payment Details")}
                </h3>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-950/40 text-sm">
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-slate-500 dark:text-slate-400">
                    {t("order_modal.method", "Method").replace(/:$/, "")}
                  </span>
                  <span className="font-semibold capitalize text-slate-900 dark:text-white">
                    {order.payment_method === "bank"
                      ? isKm
                        ? "ធនាគារ / KHQR"
                        : "Bank / KHQR"
                      : order.payment_method === "credit"
                        ? isKm
                          ? "កត់ជំពាក់"
                          : "Credit"
                        : t("order_modal.cash", "Cash")}
                    {order.bank_name ? ` (${order.bank_name})` : ""}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-slate-500 dark:text-slate-400">
                    {t("order_modal.status", "Status").replace(/:$/, "")}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold capitalize ${
                      order.status === "voided"
                        ? "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                        : order.status === "completed"
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                    }`}
                  >
                    {order.status === "completed" ? <FiCheckCircle size={12} /> : <FiClock size={12} />}
                    {order.status === "voided"
                      ? t("admin.orders_tab.voided", "Voided")
                      : order.status === "completed"
                        ? t("order_modal.status_val.completed", "Completed")
                        : t("order_modal.status_val.pending", "Pending")}
                  </span>
                </div>
                {order.phone_number && (
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-slate-500 dark:text-slate-400">
                      {t("order_modal.phone", "Phone").replace(/:$/, "")}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {order.phone_number}
                    </span>
                  </div>
                )}
              </div>

              {order.payment_method === "bank" && receiptImageUrl ? (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-slate-950">
                  <div className="px-3 py-2 text-xs font-bold text-center border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    {t("order_modal.receipt_upload", "Customer Receipt Upload")}
                  </div>
                  <a href={receiptImageUrl} target="_blank" rel="noreferrer" className="block p-2">
                    <img
                      src={receiptImageUrl}
                      alt="Payment Receipt"
                      className="w-full max-h-56 object-contain rounded-xl"
                    />
                  </a>
                </div>
              ) : order.payment_method === "bank" ? (
                <div className="p-6 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-400">
                  {t("order_modal.no_receipt", "No receipt uploaded.")}
                </div>
              ) : null}
            </div>

            <div className="space-y-2.5 pt-2">
              <div className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-900 rounded-xl px-3 py-1.5 border border-slate-200 dark:border-slate-800">
                <span className="font-semibold text-slate-500 dark:text-slate-400">
                  {t("pos.thermal_paper", "Thermal Width")}:
                </span>
                <div className="inline-flex rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
                  {["58mm", "80mm"].map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => savePrinterPrefs({ paperWidth: sz })}
                      className={`px-2.5 py-0.5 font-bold cursor-pointer ${
                        receiptWidth === sz
                          ? "bg-blue-600 text-white"
                          : "bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={onClose} className="flex-1">
                  {t("order_modal.close", "Close")}
                </Button>
                <Button
                  onClick={() => printReceiptSystem(receiptPayload, receiptWidth)}
                  className="flex-1"
                >
                  <FiPrinter size={16} />
                  {t("order_modal.print", "Print Receipt")}
                </Button>
                <Button
                  variant="secondary"
                  loading={sharingImg}
                  onClick={handleShareReceiptImage}
                  title={isKm ? "ចែករំលែក ឬរក្សាទុកជារូបភាព PNG" : "Share / Save Receipt PNG"}
                >
                  <FiShare2 size={15} />
                  PNG
                </Button>
                {printerStatus.bleSupported && (
                  <Button
                    variant={printerStatus.connected ? "success" : "secondary"}
                    loading={printingBt}
                    onClick={handlePrintBluetooth}
                    title={
                      printerStatus.connected
                        ? `${printerStatus.deviceName}`
                        : isKm
                          ? "បោះពុម្ពតាម Bluetooth"
                          : "Bluetooth Print"
                    }
                  >
                    <FiBluetooth size={15} />
                    {printerStatus.connected
                      ? isKm
                        ? "BT"
                        : "BT Print"
                      : isKm
                        ? "BT"
                        : "BT"}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
}
