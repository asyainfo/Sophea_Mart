import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  FiPlus,
  FiX,
  FiUploadCloud,
  FiImage,
  FiInbox,
  FiEdit2,
  FiTrash2,
  FiSearch,
  FiDollarSign,
  FiCheckCircle,
  FiPhone,
  FiAlertTriangle,
  FiUsers,
  FiList,
  FiCopy,
  FiCheck,
  FiPrinter,
  FiSend,
  FiDownload,
  FiChevronDown,
  FiChevronUp,
  FiClock,
  FiSmartphone,
  FiShare2,
  FiLoader,
} from "react-icons/fi";
import { supabase } from "../../../shared/services/supabase";
import { adminApi, extractStorageFileName } from "../services/adminApi";
import { analyticsApi } from "../services/analyticsApi";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import {
  composeMartCreditDesc,
  extractLinkedOrderId,
  extractMartCreditPhone,
  getMartCreditOverdueInfo,
  groupMartCreditsByCustomer,
  normalizeImageUrl,
  stripMartCreditMeta,
  toCambodiaDateKey,
} from "../utils/product";
import {
  downloadBlobFile,
  sanitizeCsvCell,
  validateImageFile,
} from "../../../shared/utils/security";
import {
  buildMartReminderText,
  printMartCustomerStatement,
  printMartPaymentReceipt,
  shareOrDownloadMartPaymentReceiptImage,
  shareOrDownloadMartStatementImage,
} from "../utils/martCreditPrinter";
import { sendTelegramDetailed } from "../../../shared/services/telegram";
import Button from "../../../shared/components/ui/Button";
import Modal from "../../../shared/components/ui/Modal";
import ConfirmModal from "../../../shared/components/ui/ConfirmModal";

const triggerGlobalToast = (message, type = "success") => {
  window.dispatchEvent(
    new CustomEvent("global-toast", { detail: { message, type } }),
  );
};

function addDaysToToday(days) {
  return toCambodiaDateKey(new Date(Date.now() + days * 86400000));
}

export default function CustomerCredits({
  isAdmin = false,
  khqrConfig = null,
  onCreditSynced,
}) {
  const { t, i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");
  const todayKey = useMemo(() => toCambodiaDateKey(new Date()), []);

  const [credits, setCredits] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [processingId, setProcessingId] = useState(null);

  const [viewMode, setViewMode] = useState("grouped"); // "grouped" | "records"
  const [expandedKeys, setExpandedKeys] = useState(() => new Set());
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("All"); // "All" | "Unpaid" | "Overdue" | "Paid"
  const [copiedKey, setCopiedKey] = useState(null);
  const [sendingTg, setSendingTg] = useState(false);
  const [sharingPngKey, setSharingPngKey] = useState(null);
  const [printingKey, setPrintingKey] = useState(null);

  const [showModal, setShowModal] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editingOriginalImage, setEditingOriginalImage] = useState(null);
  const fileInputRef = useRef(null);
  const previewUrlRef = useRef(null);

  // Payment modal supports either a single credit record OR a grouped customer FIFO lump-sum
  const [paymentModal, setPaymentModal] = useState(null); // { type: "single", credit } | { type: "group", group }
  const [partialAmount, setPartialAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [lastPaidReceipt, setLastPaidReceipt] = useState(null);

  const [viewImage, setViewImage] = useState(null);
  const [confirmCreditDialog, setConfirmCreditDialog] = useState(null);
  const [confirmCreditBusy, setConfirmCreditBusy] = useState(false);

  const [formData, setFormData] = useState({
    customer_name: "",
    phone: "",
    items_desc: "",
    total_usd: "",
    due_date: addDaysToToday(7),
  });

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  const fetchCredits = useCallback(async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from("customer_credits")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(400);

      if (error) throw error;
      setCredits(data || []);
    } catch (error) {
      console.error("Error fetching credits:", error);
      triggerGlobalToast(t("credits.toast.load_failed"), "error");
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchCredits();
  }, [fetchCredits]);

  const enrichedCredits = useMemo(
    () =>
      credits.map((c) => ({
        ...c,
        phone: extractMartCreditPhone(c.items_desc),
        cleanDesc: stripMartCreditMeta(c.items_desc),
        linkedOrderId: extractLinkedOrderId(c.items_desc),
        overdueInfo: getMartCreditOverdueInfo(c, todayKey),
      })),
    [credits, todayKey],
  );

  const recentCustomerProfiles = useMemo(() => {
    const byKey = new Map();
    for (const c of enrichedCredits) {
      const name = String(c.customer_name || "").trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, {
          name,
          phone: c.phone || "",
          unpaidUsd: c.status === "Unpaid" ? Math.max(0, Number(c.total_usd || 0)) : 0,
        });
      } else {
        if (!existing.phone && c.phone) existing.phone = c.phone;
        if (c.status === "Unpaid") {
          existing.unpaidUsd = Math.round((existing.unpaidUsd + Math.max(0, Number(c.total_usd || 0))) * 100) / 100;
        }
      }
    }
    return Array.from(byKey.values());
  }, [enrichedCredits]);

  const customerSuggestions = useMemo(
    () => recentCustomerProfiles.map((p) => p.name),
    [recentCustomerProfiles],
  );

  const stats = useMemo(() => {
    let unpaid = 0;
    let paid = 0;
    let overdue = 0;
    let overdueCount = 0;
    let unpaidCount = 0;
    const unpaidCustomers = new Set();

    for (const c of enrichedCredits) {
      const val = Math.max(0, parseFloat(c.total_usd || 0));
      if (c.status === "Paid") {
        paid += val;
      } else {
        unpaid += val;
        unpaidCount += 1;
        unpaidCustomers.add(String(c.customer_name || "").trim().toLowerCase());
        if (c.overdueInfo.isOverdue) {
          overdue += val;
          overdueCount += 1;
        }
      }
    }
    return {
      unpaid: Math.round(unpaid * 100) / 100,
      paid: Math.round(paid * 100) / 100,
      overdue: Math.round(overdue * 100) / 100,
      overdueCount,
      unpaidCount,
      activeDebtors: unpaidCustomers.size,
    };
  }, [enrichedCredits]);

  const filteredCredits = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return enrichedCredits.filter((c) => {
      const matchesSearch =
        !q ||
        c.customer_name?.toLowerCase().includes(q) ||
        c.cleanDesc?.toLowerCase().includes(q) ||
        c.phone?.toLowerCase().includes(q) ||
        c.linkedOrderId?.toLowerCase().includes(q);
      if (!matchesSearch) return false;
      if (statusFilter === "Unpaid") return c.status === "Unpaid";
      if (statusFilter === "Paid") return c.status === "Paid";
      if (statusFilter === "Overdue") return c.status === "Unpaid" && c.overdueInfo.isOverdue;
      return true;
    });
  }, [enrichedCredits, searchTerm, statusFilter]);

  const groupedCustomers = useMemo(() => {
    const allGroups = groupMartCreditsByCustomer(credits, todayKey);
    const q = searchTerm.trim().toLowerCase();
    return allGroups.filter((g) => {
      const matchesSearch =
        !q ||
        g.customerName.toLowerCase().includes(q) ||
        g.phone.toLowerCase().includes(q) ||
        g.records.some(
          (r) =>
            r.cleanDesc.toLowerCase().includes(q) ||
            String(r.items_desc || "").toLowerCase().includes(q),
        );
      if (!matchesSearch) return false;
      if (statusFilter === "Unpaid") return g.unpaidCount > 0;
      if (statusFilter === "Overdue") return g.overdueCount > 0;
      if (statusFilter === "Paid") return g.unpaidCount === 0 && g.paidCount > 0;
      return true;
    });
  }, [credits, todayKey, searchTerm, statusFilter]);

  const toggleExpandGroup = (key) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleImageSelect = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      const check = validateImageFile(file);
      if (!check.valid) {
        triggerGlobalToast(check.error, "error");
        return;
      }
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      const previewUrl = URL.createObjectURL(file);
      previewUrlRef.current = previewUrl;
      setImageFile(file);
      setImagePreview(previewUrl);
    }
    e.target.value = "";
  };

  const resetForm = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setShowModal(false);
    setEditingId(null);
    setEditingOriginalImage(null);
    setFormData({
      customer_name: "",
      phone: "",
      items_desc: "",
      total_usd: "",
      due_date: addDaysToToday(7),
    });
    setImageFile(null);
    setImagePreview(null);
  };

  const openAddModal = (prefillName = "", prefillPhone = "") => {
    resetForm();
    setFormData({
      customer_name: prefillName,
      phone: prefillPhone,
      items_desc: "",
      total_usd: "",
      due_date: addDaysToToday(7),
    });
    setShowModal(true);
  };

  const openEditModal = (credit) => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setEditingId(credit.id);
    setEditingOriginalImage(credit.image_url || null);
    setFormData({
      customer_name: credit.customer_name || "",
      phone: extractMartCreditPhone(credit.items_desc),
      items_desc: stripMartCreditMeta(credit.items_desc),
      total_usd: credit.total_usd ?? "",
      due_date: credit.due_date ? String(credit.due_date).slice(0, 10) : "",
    });
    setImagePreview(credit.image_url || null);
    setImageFile(null);
    setShowModal(true);
  };

  const handleSaveCredit = async (e) => {
    e.preventDefault();
    if (isSaving) return;

    const cleanName = formData.customer_name.trim();
    const parsedTotal = Number((parseFloat(formData.total_usd) || 0).toFixed(2));
    if (!cleanName || !Number.isFinite(parsedTotal) || parsedTotal <= 0) {
      triggerGlobalToast(
        t("credits.prompt.invalid_amount", "Please enter a valid customer name and amount > $0.00"),
        "error",
      );
      return;
    }

    setIsSaving(true);
    try {
      let uploadedImageUrl = imagePreview && !imageFile ? imagePreview : null;
      if (imageFile) {
        const { url, error } = await adminApi.uploadImage(imageFile, "credit_images");
        if (error) throw error;
        uploadedImageUrl = url;
      }

      const payload = {
        customer_name: cleanName,
        items_desc: composeMartCreditDesc(formData.items_desc, formData.phone),
        total_usd: parsedTotal,
        due_date: formData.due_date ? formData.due_date : null,
        image_url: uploadedImageUrl,
      };

      if (editingId) {
        const { data: updated, error } = await supabase
          .from("customer_credits")
          .update(payload)
          .eq("id", editingId)
          .select();

        if (error) throw error;

        if (editingOriginalImage && editingOriginalImage !== uploadedImageUrl) {
          const isShared = credits.some(
            (c) => c.id !== editingId && c.image_url === editingOriginalImage,
          );
          if (!isShared) {
            const oldPath = extractStorageFileName(editingOriginalImage, "credit_images");
            if (oldPath) {
              supabase.storage.from("credit_images").remove([oldPath]).catch(() => {});
            }
          }
        }

        if (updated?.[0]) {
          setCredits((prev) => prev.map((c) => (c.id === editingId ? updated[0] : c)));
        } else {
          fetchCredits();
        }
        triggerGlobalToast(t("credits.toast.update_success"), "success");
      } else {
        payload.status = "Unpaid";
        const { data: inserted, error } = await supabase
          .from("customer_credits")
          .insert([payload])
          .select();

        if (error) throw error;
        if (inserted?.[0]) {
          setCredits((prev) => [inserted[0], ...prev]);
        } else {
          fetchCredits();
        }
        triggerGlobalToast(t("credits.toast.save_success"), "success");
      }

      resetForm();
    } catch (error) {
      console.error("Error saving credit:", error);
      triggerGlobalToast(t("credits.toast.save_failed"), "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteCredit = (id, name, imageUrl = "") => {
    setConfirmCreditDialog({
      title: t("credits.modal_delete_title", "Delete Credit Record"),
      subtitle: name,
      message: t("credits.prompt.delete_confirm", { name }),
      confirmLabel: t("admin.confirm_delete.confirm", "Delete"),
      cancelLabel: t("admin.logout_modal.cancel", "Cancel"),
      variant: "danger",
      iconType: "danger",
      onConfirm: async () => {
        setProcessingId(id);
        try {
          const { error } = await supabase
            .from("customer_credits")
            .delete()
            .eq("id", id);
          if (error) throw error;
          const filePath = extractStorageFileName(imageUrl, "credit_images");
          const isShared =
            Boolean(imageUrl) &&
            credits.some((c) => c.id !== id && c.image_url === imageUrl);
          if (filePath && !isShared) {
            supabase.storage.from("credit_images").remove([filePath]).catch(() => {});
          }
          setCredits((prev) => prev.filter((c) => c.id !== id));
          triggerGlobalToast(t("credits.toast.delete_success", { name }), "success");
        } catch (error) {
          console.error("Error deleting:", error);
          triggerGlobalToast(t("credits.toast.delete_failed"), "error");
        } finally {
          setProcessingId(null);
        }
      },
    });
  };

  const openSingleSettlement = (credit, prefillFull = false) => {
    setPaymentModal({ type: "single", credit });
    setPaymentMethod("cash");
    setPartialAmount(prefillFull ? String(Number(credit.total_usd || 0).toFixed(2)) : "");
  };

  const openGroupSettlement = (group, prefillFull = true) => {
    setPaymentModal({ type: "group", group });
    setPaymentMethod("cash");
    setPartialAmount(prefillFull ? String(Number(group.unpaidTotalUsd || 0).toFixed(2)) : "");
  };

  const paymentTargetMax = useMemo(() => {
    if (!paymentModal) return 0;
    if (paymentModal.type === "single") {
      return Number(parseFloat(paymentModal.credit?.total_usd || 0).toFixed(2));
    }
    return Number(parseFloat(paymentModal.group?.unpaidTotalUsd || 0).toFixed(2));
  }, [paymentModal]);

  const handleSettlePayment = async (e) => {
    e.preventDefault();
    if (isSaving || !paymentModal) return;

    const amountToPay = Number(parseFloat(partialAmount || 0).toFixed(2));
    if (!Number.isFinite(amountToPay) || amountToPay <= 0 || amountToPay > paymentTargetMax + 0.001) {
      triggerGlobalToast(t("credits.prompt.invalid_amount"), "error");
      return;
    }

    setIsSaving(true);
    try {
      const partialPrefix = t("credits.table.partial_pay_prefix", "[Partial Pay]");
      if (paymentModal.type === "single") {
        const credit = paymentModal.credit;
        setProcessingId(credit.id);
        const res = await analyticsApi.settleCustomerCredit({
          credit,
          amountUsd: Math.min(amountToPay, paymentTargetMax),
          method: paymentMethod,
          partialPrefix,
        });
        if (res.error) throw res.error;

        const remainingUsd =
          res.mode === "full" ? 0 : Math.max(0, Number((paymentTargetMax - amountToPay).toFixed(2)));
        setLastPaidReceipt({
          customerName: credit.customer_name,
          phone: credit.phone || extractMartCreditPhone(credit.items_desc),
          paidUsd: amountToPay,
          remainingUsd,
          method: paymentMethod,
        });

        triggerGlobalToast(
          res.mode === "full"
            ? t("credits.toast.pay_full_success", { name: credit.customer_name })
            : t("credits.toast.partial_pay_success", { amount: fmt(amountToPay) }),
          "success",
        );
        onCreditSynced?.(res);
      } else {
        // FIFO Lump-Sum Settlement across oldest unpaid records for this customer!
        const group = paymentModal.group;
        const unpaidOldestFirst = (group.records || [])
          .filter((r) => r.status === "Unpaid")
          .sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")));

        let remainingToApply = amountToPay;
        let lastRes = null;
        for (const rec of unpaidOldestFirst) {
          if (remainingToApply <= 0.005) break;
          const recTotal = Number(parseFloat(rec.total_usd || 0).toFixed(2));
          if (recTotal <= 0) continue;
          const applyHere = Number(Math.min(remainingToApply, recTotal).toFixed(2));
          const res = await analyticsApi.settleCustomerCredit({
            credit: rec,
            amountUsd: applyHere,
            method: paymentMethod,
            partialPrefix,
          });
          if (res.error) throw res.error;
          lastRes = res;
          remainingToApply = Number((remainingToApply - applyHere).toFixed(2));
        }

        const remainingUsd = Math.max(0, Number((paymentTargetMax - amountToPay).toFixed(2)));
        setLastPaidReceipt({
          customerName: group.customerName,
          phone: group.phone || "",
          paidUsd: amountToPay,
          remainingUsd,
          method: paymentMethod,
        });

        triggerGlobalToast(
          remainingUsd <= 0.005
            ? t("credits.toast.pay_full_success", { name: group.customerName })
            : t("credits.toast.partial_pay_success", { amount: fmt(amountToPay) }),
          "success",
        );
        onCreditSynced?.(lastRes);
      }

      setPaymentModal(null);
      setPartialAmount("");
      fetchCredits();
    } catch (error) {
      console.error("Error processing credit payment:", error);
      triggerGlobalToast(t("credits.toast.payment_failed"), "error");
    } finally {
      setIsSaving(false);
      setProcessingId(null);
    }
  };

  const handleCopyReminder = async (key, customerName, unpaidUsd, dueDate, overdueDays) => {
    const text = buildMartReminderText(customerName, unpaidUsd, dueDate, overdueDays);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
      triggerGlobalToast(
        isKm ? `បានចម្លងសាររំលឹកសម្រាប់ ${customerName}!` : `Copied reminder for ${customerName}!`,
        "success",
      );
    } catch {
      triggerGlobalToast("Clipboard unavailable", "error");
    }
  };

  const buildSingleRecordGroup = (rec) => ({
    key: `rec-${rec.id}`,
    customerName: rec.customer_name || "Walk-in",
    phone: rec.phone || extractMartCreditPhone(rec.items_desc),
    unpaidTotalUsd: rec.status === "Paid" ? 0 : Math.max(0, Number(rec.total_usd || 0)),
    paidTotalUsd: rec.status === "Paid" ? Math.max(0, Number(rec.total_usd || 0)) : 0,
    unpaidCount: rec.status === "Paid" ? 0 : 1,
    paidCount: rec.status === "Paid" ? 1 : 0,
    maxOverdueDays: rec.overdueInfo?.overdueDays || 0,
    nearestDueDate: rec.due_date || "",
    records: [rec],
  });

  const handlePrintStatement = async (group) => {
    if (!group || printingKey) return;
    setPrintingKey(group.key);
    try {
      await printMartCustomerStatement(group, { khqrConfig });
    } catch (err) {
      triggerGlobalToast(err?.message || "Print failed", "error");
    } finally {
      setPrintingKey(null);
    }
  };

  const handleShareStatementPng = async (group) => {
    if (!group || sharingPngKey) return;
    setSharingPngKey(group.key);
    try {
      const res = await shareOrDownloadMartStatementImage(group, { khqrConfig });
      if (res?.downloaded) {
        triggerGlobalToast(
          isKm
            ? `បានទាញយកវិក្កយបត្រ PNG សម្រាប់ ${group.customerName}!`
            : `Saved Statement PNG for ${group.customerName}!`,
          "success",
        );
      }
    } catch (err) {
      triggerGlobalToast(err?.message || "Failed to generate PNG", "error");
    } finally {
      setSharingPngKey(null);
    }
  };

  const handleSharePaymentReceiptPng = async (receipt) => {
    if (!receipt || sharingPngKey) return;
    setSharingPngKey("payment-receipt");
    try {
      const res = await shareOrDownloadMartPaymentReceiptImage({
        ...receipt,
        khqrConfig,
      });
      if (res?.downloaded) {
        triggerGlobalToast(
          isKm ? "បានរក្សាទុកបង្កាន់ដៃទទួលប្រាក់ (PNG)!" : "Payment receipt PNG saved!",
          "success",
        );
      }
    } catch (err) {
      triggerGlobalToast(err?.message || "Failed to export receipt PNG", "error");
    } finally {
      setSharingPngKey(null);
    }
  };

  const handleSendUnpaidSummaryTelegram = async () => {
    if (sendingTg) return;
    setSendingTg(true);
    try {
      const unpaidGroups = groupMartCreditsByCustomer(credits, todayKey).filter(
        (g) => g.unpaidTotalUsd > 0.009,
      );
      const esc = (v) =>
        String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const lines = [
        `<b>[SOPHEA MART] — សង្ខេបបញ្ជីអតិថិជនជំពាក់</b>`,
        `កាលបរិច្ឆេទ៖ <b>${esc(todayKey)}</b>`,
        `----------------------------------------`,
        `សរុបនៅជំពាក់៖ <b>${fmt(stats.unpaid)}</b> (${fmtKHR(stats.unpaid)})`,
        `ហួសថ្ងៃកំណត់៖ <b>${fmt(stats.overdue)}</b> (${stats.overdueCount} បញ្ជី)`,
        `ចំនួនអតិថិជននៅជំពាក់៖ <b>${stats.activeDebtors} នាក់</b>`,
        unpaidGroups.length > 0 ? `----------------------------------------` : null,
        ...unpaidGroups.slice(0, 15).map((g, idx) => {
          const tel = g.phone ? ` (${esc(g.phone)})` : "";
          const late = g.maxOverdueDays > 0 ? ` • ហួស ${g.maxOverdueDays} ថ្ងៃ` : "";
          return `${idx + 1}. <b>${esc(g.customerName)}</b>${tel} — <b>${fmt(g.unpaidTotalUsd)}</b>${late}`;
        }),
        unpaidGroups.length > 15 ? `...និង ${unpaidGroups.length - 15} នាក់ទៀត` : null,
      ]
        .filter(Boolean)
        .join("\n");

      const res = await sendTelegramDetailed(lines, "HTML");
      triggerGlobalToast(
        res.ok
          ? isKm
            ? "បានផ្ញើសង្ខេបបញ្ជីជំពាក់ទៅ Telegram!"
            : "Unpaid credits summary sent to Telegram!"
          : `Telegram failed: ${res.error || "Check config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTg(false);
    }
  };

  const handleExportCsv = () => {
    if (!filteredCredits.length) {
      triggerGlobalToast(isKm ? "គ្មានទិន្នន័យសម្រាប់ទាញយកទេ" : "No credits to export", "info");
      return;
    }
    const headers = [
      "Customer",
      "Phone",
      "Items",
      "Order ID",
      "Amount (USD)",
      "Bought Date",
      "Due Date",
      "Status",
    ];
    const rows = filteredCredits.map((c) => [
      c.customer_name || "",
      c.phone || "",
      c.cleanDesc || "",
      c.linkedOrderId || "",
      Number(c.total_usd || 0).toFixed(2),
      c.created_at ? toCambodiaDateKey(c.created_at) : "",
      c.due_date || "",
      c.status || "",
    ]);
    const csv =
      "\uFEFF" +
      [headers, ...rows]
        .map((r) => r.map((cell) => sanitizeCsvCell(cell)).join(","))
        .join("\n");
    downloadBlobFile(
      new Blob([csv], { type: "text/csv;charset=utf-8;" }),
      `sophea_mart_credits_${todayKey}.csv`,
    );
    triggerGlobalToast(
      isKm ? `បានទាញយក ${rows.length} បញ្ជីជា CSV` : `Exported ${rows.length} credit rows`,
      "success",
    );
  };

  const renderStatusBadge = (c) => {
    if (c.status === "Paid") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
          <FiCheckCircle size={11} />
          {isKm ? "បានសងរួច" : "Paid"}
        </span>
      );
    }
    if (c.overdueInfo?.isOverdue) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
          <FiAlertTriangle size={11} />
          {isKm
            ? `ហួសកំណត់ ${c.overdueInfo.overdueDays} ថ្ងៃ`
            : `Overdue ${c.overdueInfo.overdueDays}d`}
        </span>
      );
    }
    if (c.overdueInfo?.bucket === "due_today") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
          <FiClock size={11} />
          {isKm ? "ដល់កំណត់ថ្ងៃនេះ" : "Due Today"}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">
        {isKm ? "មិនទាន់សង" : "Unpaid"}
      </span>
    );
  };

  const formTotalNum = Math.max(0, parseFloat(formData.total_usd) || 0);
  const enteredPayNum = Math.max(0, parseFloat(partialAmount) || 0);
  const remainingAfterPay = Math.max(0, Number((paymentTargetMax - enteredPayNum).toFixed(2)));

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            {t("credits.header.title", "Customer Credits")}
            <span className="text-slate-400 font-semibold text-base">
              ({viewMode === "grouped" ? groupedCustomers.length : filteredCredits.length})
            </span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isKm
              ? "គ្រប់គ្រងបញ្ជីជំពាក់អតិថិជន តាមដានថ្ងៃហួសកំណត់ សងប្រាក់ និងចេញបង្កាន់ដៃ"
              : "Track customer balances, overdue dates, FIFO payments & printable receipts"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            small
            variant="secondary"
            loading={sendingTg}
            onClick={handleSendUnpaidSummaryTelegram}
          >
            <FiSend size={14} /> Telegram
          </Button>
          <Button small variant="secondary" onClick={handleExportCsv}>
            <FiDownload size={14} /> CSV
          </Button>
          <Button onClick={() => openAddModal()}>
            <FiPlus size={16} /> {t("credits.header.add_credit", "Add Credit")}
          </Button>
        </div>
      </div>

      {/* Instant Receipt Banner after Payment */}
      {lastPaidReceipt && (
        <div className="rounded-2xl p-3.5 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm font-semibold">
            <FiCheckCircle size={18} className="shrink-0" />
            <span>
              {isKm
                ? `ទទួលប្រាក់ ${fmt(lastPaidReceipt.paidUsd)} ពី ${lastPaidReceipt.customerName} រួចរាល់ (សល់ ${fmt(lastPaidReceipt.remainingUsd)})`
                : `Recorded ${fmt(lastPaidReceipt.paidUsd)} from ${lastPaidReceipt.customerName} (Balance: ${fmt(lastPaidReceipt.remainingUsd)})`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              small
              variant="secondary"
              loading={sharingPngKey === "payment-receipt"}
              onClick={() => handleSharePaymentReceiptPng(lastPaidReceipt)}
            >
              <FiShare2 size={13} /> {isKm ? "ផ្ញើ PNG" : "Share PNG"}
            </Button>
            <Button
              small
              variant="success"
              onClick={() => printMartPaymentReceipt(lastPaidReceipt)}
            >
              <FiPrinter size={13} /> {isKm ? "បោះពុម្ពបង្កាន់ដៃ" : "Print Receipt"}
            </Button>
            <button
              type="button"
              onClick={() => setLastPaidReceipt(null)}
              className="p-1.5 rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 cursor-pointer"
            >
              <FiX size={15} />
            </button>
          </div>
        </div>
      )}

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl p-4 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-rose-800 dark:text-rose-300">
          <div className="text-[11px] font-bold uppercase tracking-wider opacity-80">
            {t("credits.stats.total_unpaid", "Total Unpaid")}
          </div>
          <div className="text-xl sm:text-2xl font-extrabold mt-1 tabular-nums">
            {fmt(stats.unpaid)}
          </div>
          <div className="text-[11px] font-semibold opacity-80 mt-0.5 tabular-nums">
            {fmtKHR(stats.unpaid)}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === "Overdue" ? "All" : "Overdue")}
          className={`rounded-2xl p-4 text-left border transition cursor-pointer ${
            statusFilter === "Overdue"
              ? "bg-amber-100 dark:bg-amber-500/20 border-amber-400 dark:border-amber-400 text-amber-900 dark:text-amber-200"
              : "bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/20 text-amber-800 dark:text-amber-300"
          }`}
        >
          <div className="text-[11px] font-bold uppercase tracking-wider opacity-80 flex items-center justify-between">
            <span>{isKm ? "ហួសថ្ងៃកំណត់" : "Overdue"}</span>
            <FiAlertTriangle size={13} />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold mt-1 tabular-nums">
            {fmt(stats.overdue)}
          </div>
          <div className="text-[11px] font-semibold opacity-80 mt-0.5">
            {isKm ? `${stats.overdueCount} បញ្ជីហួសកំណត់` : `${stats.overdueCount} overdue bill(s)`}
          </div>
        </button>

        <div className="rounded-2xl p-4 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-emerald-800 dark:text-emerald-300">
          <div className="text-[11px] font-bold uppercase tracking-wider opacity-80">
            {t("credits.stats.total_collected", "Total Collected")}
          </div>
          <div className="text-xl sm:text-2xl font-extrabold mt-1 tabular-nums">
            {fmt(stats.paid)}
          </div>
          <div className="text-[11px] font-semibold opacity-80 mt-0.5 tabular-nums">
            {fmtKHR(stats.paid)}
          </div>
        </div>

        <div className="rounded-2xl p-4 bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 text-blue-800 dark:text-blue-300">
          <div className="text-[11px] font-bold uppercase tracking-wider opacity-80">
            {isKm ? "អតិថិជននៅជំពាក់" : "Active Debtors"}
          </div>
          <div className="text-xl sm:text-2xl font-extrabold mt-1 tabular-nums">
            {stats.activeDebtors}
          </div>
          <div className="text-[11px] font-semibold opacity-80 mt-0.5">
            {isKm ? `${stats.unpaidCount} បញ្ជីមិនទាន់សង` : `${stats.unpaidCount} open ticket(s)`}
          </div>
        </div>
      </div>

      {/* Controls: View Mode + Search + Filter Pills */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 shadow-sm">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 min-w-0">
            <FiSearch
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              placeholder={
                isKm
                  ? "ស្វែងរកឈ្មោះ លេខទូរស័ព្ទ ទំនិញ ឬលេខ POS..."
                  : "Search customer, phone, item, or POS ID..."
              }
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <FiX size={15} />
              </button>
            )}
          </div>

          {/* View Mode Toggle */}
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 shrink-0 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setViewMode("grouped")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                viewMode === "grouped"
                  ? "bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              <FiUsers size={13} /> {isKm ? "តាមអតិថិជន" : "By Customer"}
            </button>
            <button
              type="button"
              onClick={() => setViewMode("records")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                viewMode === "records"
                  ? "bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              <FiList size={13} /> {isKm ? "បញ្ជីទាំងអស់" : "All Records"}
            </button>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "All", label: isKm ? "ទាំងអស់" : "All", count: credits.length },
            { id: "Unpaid", label: isKm ? "មិនទាន់សង" : "Unpaid", count: stats.unpaidCount },
            { id: "Overdue", label: isKm ? "ហួសកំណត់" : "Overdue", count: stats.overdueCount },
            {
              id: "Paid",
              label: isKm ? "បានសងរួច" : "Paid",
              count: credits.length - stats.unpaidCount,
            },
          ].map((pill) => {
            const active = statusFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStatusFilter(pill.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  active
                    ? "bg-blue-600 text-white shadow-xs"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                <span>{pill.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    active ? "bg-white/20 text-white" : "bg-white dark:bg-slate-900 text-slate-500"
                  }`}
                >
                  {pill.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content */}
      {isLoading ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 py-14 text-center text-sm text-slate-400">
          {t("credits.table.loading", "Loading credits...")}
        </div>
      ) : viewMode === "grouped" ? (
        groupedCustomers.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 py-16 text-center text-slate-400">
            <FiInbox size={40} className="mx-auto mb-3 opacity-40" />
            <div className="font-semibold text-slate-700 dark:text-slate-300">
              {t("credits.table.no_results", "No credits found")}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {groupedCustomers.map((g) => {
              const isExpanded = expandedKeys.has(g.key);
              const hasUnpaid = g.unpaidTotalUsd > 0.009;
              return (
                <div
                  key={g.key}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden"
                >
                  {/* Customer Header Summary */}
                  <div className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                            {g.customerName}
                          </h3>
                          {g.overdueCount > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                              <FiAlertTriangle size={11} />
                              {isKm ? `ហួស ${g.maxOverdueDays} ថ្ងៃ` : `Overdue ${g.maxOverdueDays}d`}
                            </span>
                          ) : hasUnpaid ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">
                              {isKm ? `${g.unpaidCount} បញ្ជីជំពាក់` : `${g.unpaidCount} open`}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                              <FiCheckCircle size={11} />
                              {isKm ? "សងរួចរាល់" : "Settled"}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {g.phone && (
                            <a
                              href={`tel:${g.phone.replace(/\s+/g, "")}`}
                              className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              <FiPhone size={12} /> {g.phone}
                            </a>
                          )}
                          {g.nearestDueDate && hasUnpaid && (
                            <span className="inline-flex items-center gap-1">
                              <FiClock size={12} />
                              {isKm ? `កំណត់៖ ${g.nearestDueDate}` : `Due: ${g.nearestDueDate}`}
                            </span>
                          )}
                          <span>
                            {isKm
                              ? `បានសងសរុប៖ ${fmt(g.paidTotalUsd)}`
                              : `Paid total: ${fmt(g.paidTotalUsd)}`}
                          </span>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className={`text-lg sm:text-xl font-extrabold tabular-nums ${
                            hasUnpaid
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          {fmt(g.unpaidTotalUsd)}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                          {fmtKHR(g.unpaidTotalUsd)}
                        </div>
                      </div>
                    </div>

                    {/* Action Bar — Clean Wrap, Zero Cut-Off on iPhone! */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {hasUnpaid && (
                          <>
                            <Button
                              small
                              onClick={() => openGroupSettlement(g, true)}
                            >
                              <FiCheckCircle size={13} />{" "}
                              {isKm ? "សងដាច់" : "Pay Full"}
                            </Button>
                            <Button
                              small
                              variant="secondary"
                              onClick={() => openGroupSettlement(g, false)}
                            >
                              <FiDollarSign size={13} />{" "}
                              {isKm ? "សងខ្លះ" : "Partial"}
                            </Button>
                          </>
                        )}
                        <Button
                          small
                          variant="secondary"
                          onClick={() => openAddModal(g.customerName, g.phone)}
                        >
                          <FiPlus size={13} /> {isKm ? "ជំពាក់បន្ថែម" : "Add More"}
                        </Button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {hasUnpaid && (
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyReminder(
                                g.key,
                                g.customerName,
                                g.unpaidTotalUsd,
                                g.nearestDueDate,
                                g.maxOverdueDays,
                              )
                            }
                            title={isKm ? "ចម្លងសាររំលឹក" : "Copy Khmer reminder"}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            {copiedKey === g.key ? <FiCheck size={13} /> : <FiCopy size={13} />}
                            <span>{isKm ? "សាររំលឹក" : "Remind"}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={sharingPngKey === g.key}
                          onClick={() => handleShareStatementPng(g)}
                          title={isKm ? "ផ្ញើ ឬរក្សាទុកវិក្កយបត្រ PNG (+KHQR)" : "Share / Save Statement PNG (+KHQR)"}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 text-blue-700 dark:text-blue-300 cursor-pointer disabled:opacity-60"
                        >
                          {sharingPngKey === g.key ? (
                            <FiLoader size={13} className="animate-spin" />
                          ) : (
                            <FiShare2 size={13} />
                          )}
                          <span>PNG</span>
                        </button>
                        <button
                          type="button"
                          disabled={printingKey === g.key}
                          onClick={() => handlePrintStatement(g)}
                          title={isKm ? "បោះពុម្ពតារាងបំណុល A4" : "Print A4 statement"}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-60"
                        >
                          {printingKey === g.key ? (
                            <FiLoader size={13} className="animate-spin" />
                          ) : (
                            <FiPrinter size={13} />
                          )}
                          <span>{isKm ? "បោះពុម្ព" : "Print"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleExpandGroup(g.key)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 cursor-pointer"
                        >
                          {isExpanded ? <FiChevronUp size={14} /> : <FiChevronDown size={14} />}
                          <span>
                            {isKm ? `ប្រវត្តិ (${g.records.length})` : `History (${g.records.length})`}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Individual Credit Tickets */}
                  {isExpanded && (
                    <div className="bg-slate-50/70 dark:bg-slate-950/60 border-t border-slate-200/80 dark:border-slate-800 divide-y divide-slate-200/70 dark:divide-slate-800">
                      {g.records.map((rec) => (
                        <div
                          key={rec.id}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            {normalizeImageUrl(rec.image_url) ? (
                              <img
                                src={normalizeImageUrl(rec.image_url)}
                                alt="Credit"
                                onClick={() => setViewImage(normalizeImageUrl(rec.image_url))}
                                className="w-11 h-11 rounded-xl object-cover border border-slate-200 dark:border-slate-700 cursor-zoom-in shrink-0"
                              />
                            ) : (
                              <div className="w-11 h-11 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                                <FiImage size={16} />
                              </div>
                            )}
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {renderStatusBadge(rec)}
                                {extractLinkedOrderId(rec.items_desc) && (
                                  <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 text-[10px] font-mono font-bold">
                                    {extractLinkedOrderId(rec.items_desc)}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 break-words">
                                {rec.cleanDesc || (isKm ? "មិនមានបរិយាយ" : "No description")}
                              </div>
                              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                <span>
                                  {isKm ? "ថ្ងៃទិញ៖" : "Bought:"}{" "}
                                  {rec.created_at ? toCambodiaDateKey(rec.created_at) : "-"}
                                </span>
                                {rec.due_date && (
                                  <span
                                    className={
                                      rec.overdueInfo?.isOverdue
                                        ? "text-rose-600 dark:text-rose-400 font-bold"
                                        : ""
                                    }
                                  >
                                    {isKm ? "ថ្ងៃកំណត់៖" : "Due:"} {rec.due_date}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                            <div className="text-left sm:text-right mr-1">
                              <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                                {fmt(rec.total_usd)}
                              </div>
                              <div className="text-[11px] text-slate-500 tabular-nums">
                                {fmtKHR(rec.total_usd)}
                              </div>
                            </div>
                            {rec.status === "Unpaid" && (
                              <Button
                                small
                                variant="secondary"
                                disabled={processingId === rec.id}
                                onClick={() => openSingleSettlement(rec, false)}
                              >
                                <FiDollarSign size={12} /> {isKm ? "សង" : "Pay"}
                              </Button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(rec)}
                              className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
                            >
                              <FiEdit2 size={13} />
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                disabled={processingId === rec.id}
                                onClick={() =>
                                  handleDeleteCredit(rec.id, rec.customer_name, rec.image_url)
                                }
                                className="p-2 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 cursor-pointer"
                              >
                                <FiTrash2 size={13} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : filteredCredits.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 py-16 text-center text-slate-400">
          <FiInbox size={40} className="mx-auto mb-3 opacity-40" />
          <div className="font-semibold text-slate-700 dark:text-slate-300">
            {t("credits.table.no_results", "No credits found")}
          </div>
        </div>
      ) : (
        <>
          {/* Mobile-First Cards (Zero Horizontal Scroll on Smartphones!) */}
          <div className="space-y-3 lg:hidden">
            {filteredCredits.map((c) => (
              <div
                key={c.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {normalizeImageUrl(c.image_url) ? (
                      <img
                        src={normalizeImageUrl(c.image_url)}
                        alt="Credit"
                        onClick={() => setViewImage(normalizeImageUrl(c.image_url))}
                        className="w-11 h-11 rounded-xl object-cover border border-slate-200 dark:border-slate-700 cursor-zoom-in shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                        <FiImage size={16} />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="font-extrabold text-slate-900 dark:text-white truncate">
                        {c.customer_name}
                      </div>
                      {c.phone && (
                        <a
                          href={`tel:${c.phone.replace(/\s+/g, "")}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400"
                        >
                          <FiPhone size={11} /> {c.phone}
                        </a>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {renderStatusBadge(c)}
                        {c.linkedOrderId && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 text-[10px] font-mono font-bold">
                            {c.linkedOrderId}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-base font-extrabold text-slate-900 dark:text-white tabular-nums">
                      {fmt(c.total_usd)}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500 tabular-nums">
                      {fmtKHR(c.total_usd)}
                    </div>
                  </div>
                </div>

                {c.cleanDesc && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 rounded-xl px-3 py-2 break-words">
                    {c.cleanDesc}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    {isKm ? "ថ្ងៃទិញ៖" : "Bought:"}{" "}
                    {c.created_at ? toCambodiaDateKey(c.created_at) : "-"}
                  </span>
                  <span
                    className={
                      c.overdueInfo.isOverdue ? "font-bold text-rose-600 dark:text-rose-400" : ""
                    }
                  >
                    {isKm ? "ថ្ងៃកំណត់៖" : "Due:"} {c.due_date || "-"}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {c.status === "Unpaid" && (
                      <>
                        <Button
                          small
                          disabled={processingId === c.id}
                          onClick={() => openSingleSettlement(c, true)}
                        >
                          <FiCheckCircle size={13} /> {t("credits.table.btn_full", "Full")}
                        </Button>
                        <Button
                          small
                          variant="secondary"
                          disabled={processingId === c.id}
                          onClick={() => openSingleSettlement(c, false)}
                        >
                          <FiDollarSign size={13} /> {t("credits.table.btn_partial", "Partial")}
                        </Button>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {c.status === "Unpaid" && (
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyReminder(
                            `rec-${c.id}`,
                            c.customer_name,
                            c.total_usd,
                            c.due_date,
                            c.overdueInfo.overdueDays,
                          )
                        }
                        className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                        title={isKm ? "ចម្លងសាររំលឹក" : "Copy reminder"}
                      >
                        {copiedKey === `rec-${c.id}` ? <FiCheck size={14} /> : <FiCopy size={14} />}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={sharingPngKey === `rec-${c.id}`}
                      onClick={() => handleShareStatementPng(buildSingleRecordGroup(c))}
                      className="p-2 rounded-lg bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 cursor-pointer disabled:opacity-60"
                      title={isKm ? "ផ្ញើវិក្កយបត្រ PNG" : "Share invoice PNG"}
                    >
                      {sharingPngKey === `rec-${c.id}` ? (
                        <FiLoader size={14} className="animate-spin" />
                      ) : (
                        <FiShare2 size={14} />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(c)}
                      className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <FiEdit2 size={14} />
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        disabled={processingId === c.id}
                        onClick={() => handleDeleteCredit(c.id, c.customer_name, c.image_url)}
                        className="p-2 rounded-lg bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 cursor-pointer"
                      >
                        <FiTrash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Crisp Desktop Table */}
          <div className="hidden lg:block rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="overflow-x-auto custom-scroll">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3.5 px-4">{t("credits.table.th_customer", "Customer")}</th>
                    <th className="py-3.5 px-3">{t("credits.table.th_items", "Items / Receipt")}</th>
                    <th className="py-3.5 px-3">USD / KHR</th>
                    <th className="py-3.5 px-3">{t("credits.table.th_dates", "Dates")}</th>
                    <th className="py-3.5 px-3">{t("credits.table.th_status", "Status")}</th>
                    <th className="py-3.5 px-4 text-right">{t("credits.table.th_action", "Action")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredCredits.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {c.customer_name}
                        </div>
                        {c.phone && (
                          <a
                            href={`tel:${c.phone.replace(/\s+/g, "")}`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline mt-0.5"
                          >
                            <FiPhone size={11} /> {c.phone}
                          </a>
                        )}
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="flex items-center gap-3">
                          {normalizeImageUrl(c.image_url) ? (
                            <img
                              src={normalizeImageUrl(c.image_url)}
                              alt="Credit"
                              onClick={() => setViewImage(normalizeImageUrl(c.image_url))}
                              className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 cursor-zoom-in shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                              <FiImage size={16} />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-slate-600 dark:text-slate-300 truncate max-w-[220px]">
                              {c.cleanDesc || t("credits.table.no_description", "No description")}
                            </div>
                            {c.linkedOrderId && (
                              <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 text-[10px] font-mono font-bold">
                                {c.linkedOrderId}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 tabular-nums">
                        <div className="font-extrabold text-slate-900 dark:text-white">
                          {fmt(c.total_usd)}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {fmtKHR(c.total_usd)}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-xs">
                        <div className="text-slate-500 dark:text-slate-400">
                          {isKm ? "ថ្ងៃទិញ៖" : "Bought:"}{" "}
                          {c.created_at ? toCambodiaDateKey(c.created_at) : "-"}
                        </div>
                        <div
                          className={`font-semibold ${
                            c.overdueInfo.isOverdue
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-slate-600 dark:text-slate-300"
                          }`}
                        >
                          {isKm ? "ថ្ងៃកំណត់៖" : "Due:"} {c.due_date || "-"}
                        </div>
                      </td>
                      <td className="py-3.5 px-3">{renderStatusBadge(c)}</td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          {c.status === "Unpaid" && (
                            <>
                              <Button
                                small
                                disabled={processingId === c.id}
                                onClick={() => openSingleSettlement(c, true)}
                              >
                                <FiCheckCircle size={13} /> {t("credits.table.btn_full", "Full")}
                              </Button>
                              <Button
                                small
                                variant="secondary"
                                disabled={processingId === c.id}
                                onClick={() => openSingleSettlement(c, false)}
                              >
                                <FiDollarSign size={13} /> {t("credits.table.btn_partial", "Partial")}
                              </Button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopyReminder(
                                    `rec-${c.id}`,
                                    c.customer_name,
                                    c.total_usd,
                                    c.due_date,
                                    c.overdueInfo.overdueDays,
                                  )
                                }
                                title={isKm ? "ចម្លងសាររំលឹក" : "Copy Khmer reminder"}
                                className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                              >
                                {copiedKey === `rec-${c.id}` ? <FiCheck size={14} /> : <FiCopy size={14} />}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={sharingPngKey === `rec-${c.id}`}
                            onClick={() => handleShareStatementPng(buildSingleRecordGroup(c))}
                            title={isKm ? "ផ្ញើវិក្កយបត្រ PNG (+KHQR)" : "Share invoice PNG (+KHQR)"}
                            className="p-2 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 cursor-pointer disabled:opacity-60"
                          >
                            {sharingPngKey === `rec-${c.id}` ? (
                              <FiLoader size={14} className="animate-spin" />
                            ) : (
                              <FiShare2 size={14} />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            <FiEdit2 size={14} />
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              disabled={processingId === c.id}
                              onClick={() => handleDeleteCredit(c.id, c.customer_name, c.image_url)}
                              className="p-2 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 cursor-pointer"
                            >
                              <FiTrash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Settlement / Partial Payment Modal */}
      <Modal
        open={Boolean(paymentModal)}
        onClose={() => {
          if (!isSaving) {
            setPaymentModal(null);
            setPartialAmount("");
          }
        }}
        title={
          paymentModal
            ? t("credits.payment.title", {
                name:
                  paymentModal.type === "single"
                    ? paymentModal.credit?.customer_name
                    : paymentModal.group?.customerName,
              })
            : ""
        }
        size="sm"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="secondary"
              disabled={isSaving}
              onClick={() => {
                setPaymentModal(null);
                setPartialAmount("");
              }}
            >
              {t("admin.logout_modal.cancel", "Cancel")}
            </Button>
            <Button type="submit" form="mart-credit-pay-form" loading={isSaving}>
              {isSaving
                ? t("credits.payment.saving", "Saving...")
                : t("credits.payment.confirm", "Confirm Payment")}
            </Button>
          </div>
        }
      >
        {paymentModal && (
          <form id="mart-credit-pay-form" onSubmit={handleSettlePayment} className="space-y-4">
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold uppercase text-amber-700 dark:text-amber-300">
                  {t("credits.payment.current_debt", "Current Debt")}
                </div>
                <div className="text-2xl font-extrabold text-amber-900 dark:text-amber-200 mt-0.5 tabular-nums">
                  {fmt(paymentTargetMax)}
                </div>
                <div className="text-xs font-semibold text-amber-700/80 dark:text-amber-300/80 tabular-nums">
                  {fmtKHR(paymentTargetMax)}
                </div>
              </div>
              {paymentModal.type === "group" && (
                <span className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-900 text-xs font-bold text-blue-600 dark:text-blue-400">
                  FIFO • {paymentModal.group.unpaidCount}
                </span>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                {t("credits.payment.payment_method", "Payment Received Via")}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: "cash", label: t("credits.payment.method_cash", "Cash"), Icon: FiDollarSign },
                  { id: "bank", label: t("credits.payment.method_bank", "ABA KHQR / Bank"), Icon: FiSmartphone },
                ].map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPaymentMethod(id)}
                    className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                      paymentMethod === id
                        ? "border-2 border-blue-600 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300"
                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    <Icon size={14} /> {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
                  {t("credits.payment.amount_received", "Amount Received (USD)")}
                </label>
                <span className="text-xs font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                  {fmtKHR(enteredPayNum)}
                </span>
              </div>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                max={paymentTargetMax}
                value={partialAmount}
                onChange={(e) => setPartialAmount(e.target.value)}
                placeholder="0.00"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
                <div className="flex items-center gap-1.5">
                  {[
                    { label: "25%", val: (paymentTargetMax * 0.25).toFixed(2) },
                    { label: "50%", val: (paymentTargetMax * 0.5).toFixed(2) },
                    { label: "100%", val: paymentTargetMax.toFixed(2) },
                  ].map((chip) => {
                    const isSelected =
                      enteredPayNum > 0 && Math.abs(enteredPayNum - Number(chip.val)) < 0.02;
                    return (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => setPartialAmount(chip.val)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition ${
                          isSelected
                            ? "bg-blue-600 text-white shadow-sm"
                            : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {isKm ? "នៅសល់៖" : "Left:"}{" "}
                  <strong className="text-slate-900 dark:text-white">{fmt(remainingAfterPay)}</strong>
                </span>
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* Add / Edit Credit Modal with Pinned Footer */}
      <Modal
        open={showModal}
        onClose={() => !isSaving && resetForm()}
        title={
          editingId
            ? t("credits.form.title_edit", "Edit Credit")
            : t("credits.form.title_add", "Add Credit")
        }
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" disabled={isSaving} onClick={resetForm}>
              {t("admin.logout_modal.cancel", "Cancel")}
            </Button>
            <Button type="submit" form="mart-credit-form" loading={isSaving}>
              {isSaving
                ? t("credits.payment.saving", "Saving...")
                : editingId
                  ? t("credits.form.btn_update", "Update Record")
                  : t("credits.form.btn_save", "Save Record")}
            </Button>
          </div>
        }
      >
        <form id="mart-credit-form" onSubmit={handleSaveCredit} className="space-y-4">
          <input
            type="file"
            accept="image/*"
            ref={fileInputRef}
            onChange={handleImageSelect}
            className="hidden"
          />
          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl p-4 flex flex-col items-center justify-center cursor-pointer bg-slate-50 dark:bg-slate-950/60"
          >
            {imagePreview ? (
              <div className="flex flex-col items-center gap-2">
                <img
                  src={imagePreview}
                  alt="Preview"
                  className="w-24 h-24 rounded-xl object-cover"
                />
                <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                  {t("credits.form.change_photo", "Change Photo")}
                </span>
              </div>
            ) : (
              <>
                <FiUploadCloud size={24} className="text-blue-600 dark:text-blue-400 mb-1" />
                <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                  {t("credits.form.choose_photo", "Choose Receipt Photo (Optional)")}
                </span>
              </>
            )}
          </div>

          {!editingId && recentCustomerProfiles.length > 0 && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-2.5 space-y-1.5">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                {isKm
                  ? "ជ្រើសអតិថិជនចាស់រហ័ស (បំពេញឈ្មោះ & ទូរស័ព្ទស្វ័យប្រវត្តិ)"
                  : "Quick Pick Repeat Customer (auto-fills name & phone)"}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {recentCustomerProfiles.slice(0, 8).map((prof) => {
                  const selected =
                    formData.customer_name.trim().toLowerCase() === prof.name.toLowerCase();
                  return (
                    <button
                      key={prof.name}
                      type="button"
                      onClick={() =>
                        setFormData((prev) => ({
                          ...prev,
                          customer_name: prof.name,
                          phone: prof.phone || prev.phone,
                        }))
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                        selected
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-500"
                      }`}
                    >
                      <span>{prof.name}</span>
                      {prof.phone && (
                        <span className={selected ? "text-blue-100" : "text-slate-400"}>
                          • {prof.phone}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
                {t("credits.form.lbl_name", "Customer Name")} *
              </label>
              <input
                required
                list="mart-credit-customer-names"
                value={formData.customer_name}
                onChange={(e) => setFormData({ ...formData, customer_name: e.target.value })}
                placeholder={isKm ? "ឧ. បង សុខា" : "e.g. Sokha"}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
              <datalist id="mart-credit-customer-names">
                {customerSuggestions.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
                {isKm ? "លេខទូរស័ព្ទ (ជម្រើស)" : "Phone (Optional)"}
              </label>
              <input
                type="tel"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="012 345 678"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {!editingId && recentCustomerProfiles.length > 0 && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-2.5 space-y-1.5">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                {isKm
                  ? "ជ្រើសអតិថិជនចាស់រហ័ស (បំពេញឈ្មោះ & ទូរស័ព្ទស្វ័យប្រវត្តិ)"
                  : "Quick Pick Repeat Customer (auto-fills name & phone)"}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {recentCustomerProfiles.slice(0, 8).map((prof) => {
                  const selected =
                    formData.customer_name.trim().toLowerCase() === prof.name.toLowerCase();
                  return (
                    <button
                      key={prof.name}
                      type="button"
                      onClick={() =>
                        setFormData((prev) => ({
                          ...prev,
                          customer_name: prof.name,
                          phone: prof.phone || prev.phone,
                        }))
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                        selected
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-500"
                      }`}
                    >
                      <span>{prof.name}</span>
                      {prof.phone && (
                        <span className={selected ? "text-blue-100" : "text-slate-400"}>
                          • {prof.phone}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
                  {t("credits.form.lbl_total", "Total Amount (USD)")} *
                </label>
                <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                  {fmtKHR(formTotalNum)}
                </span>
              </div>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                value={formData.total_usd}
                onChange={(e) => setFormData({ ...formData, total_usd: e.target.value })}
                placeholder="0.00"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
            </div>

            <div className="min-w-0 overflow-hidden">
              <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
                {t("credits.form.lbl_due_date", "Due Date")} *
              </label>
              <input
                required
                type="date"
                value={formData.due_date}
                onChange={(e) => setFormData({ ...formData, due_date: e.target.value })}
                className="w-full max-w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {[3, 7, 14, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setFormData({ ...formData, due_date: addDaysToToday(d) })}
                    className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    +{d}{isKm ? "ថ្ងៃ" : "d"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
              {t("credits.form.lbl_desc", "Items Description")}
            </label>
            <textarea
              rows={2}
              value={formData.items_desc}
              onChange={(e) => setFormData({ ...formData, items_desc: e.target.value })}
              placeholder={isKm ? "ឧ. អង្ករ ៥គីឡូ, ទឹកត្រី ២ដប..." : "e.g. Rice 5kg, Fish sauce x2..."}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
          </div>
        </form>
      </Modal>

      {/* Lightbox */}
      {viewImage && (
        <div
          onClick={() => setViewImage(null)}
          className="fixed inset-0 z-[10050] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setViewImage(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center cursor-pointer"
          >
            <FiX size={20} />
          </button>
          <img
            src={normalizeImageUrl(viewImage)}
            alt="Credit Receipt"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] rounded-2xl object-contain"
          />
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmCreditDialog)}
        onClose={() => !confirmCreditBusy && setConfirmCreditDialog(null)}
        title={confirmCreditDialog?.title}
        subtitle={confirmCreditDialog?.subtitle}
        message={confirmCreditDialog?.message}
        confirmLabel={confirmCreditDialog?.confirmLabel}
        cancelLabel={confirmCreditDialog?.cancelLabel}
        variant={confirmCreditDialog?.variant || "danger"}
        iconType={confirmCreditDialog?.iconType || "danger"}
        loading={confirmCreditBusy}
        onConfirm={async () => {
          if (!confirmCreditDialog?.onConfirm || confirmCreditBusy) return;
          setConfirmCreditBusy(true);
          try {
            await confirmCreditDialog.onConfirm();
            setConfirmCreditDialog(null);
          } finally {
            setConfirmCreditBusy(false);
          }
        }}
      />
    </div>
  );
}
