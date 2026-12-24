import { useState, useEffect, useRef, useMemo } from "react";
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
} from "react-icons/fi";
import { supabase } from "../../../shared/services/supabase";
import { adminApi, extractStorageFileName } from "../services/adminApi";
import { analyticsApi } from "../services/analyticsApi";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import {
  extractLinkedOrderId,
  normalizeImageUrl,
  toCambodiaDateKey,
} from "../utils/product";
import { validateImageFile } from "../../../shared/utils/security";
import Button from "../../../shared/components/ui/Button";
import Modal from "../../../shared/components/ui/Modal";
import ConfirmModal from "../../../shared/components/ui/ConfirmModal";

const triggerGlobalToast = (message, type = "success") => {
  window.dispatchEvent(
    new CustomEvent("global-toast", { detail: { message, type } }),
  );
};

export default function CustomerCredits({ isAdmin = false, onCreditSynced }) {
  const { t } = useTranslation();
  const [credits, setCredits] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [processingId, setProcessingId] = useState(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");

  const [showModal, setShowModal] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editingOriginalImage, setEditingOriginalImage] = useState(null);
  const fileInputRef = useRef(null);
  const previewUrlRef = useRef(null);

  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentData, setPaymentData] = useState(null);
  const [partialAmount, setPartialAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [viewImage, setViewImage] = useState(null);
  const [confirmCreditDialog, setConfirmCreditDialog] = useState(null);
  const [confirmCreditBusy, setConfirmCreditBusy] = useState(false);

  const [formData, setFormData] = useState({
    customer_name: "",
    items_desc: "",
    total_usd: "",
    due_date: "",
  });

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  const fetchCredits = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from("customer_credits")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(300);

      if (error) throw error;
      setCredits(data || []);
    } catch (error) {
      console.error("Error fetching credits:", error);
      triggerGlobalToast(t("credits.toast.load_failed"), "error");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchCredits();
  }, []);

  const filteredCredits = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return credits.filter((c) => {
      const matchesSearch =
        !q ||
        c.customer_name?.toLowerCase().includes(q) ||
        c.items_desc?.toLowerCase().includes(q);
      const matchesStatus = statusFilter === "All" || c.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [credits, searchTerm, statusFilter]);

  const stats = useMemo(() => {
    return credits.reduce(
      (acc, c) => {
        const val = parseFloat(c.total_usd || 0);
        if (c.status === "Unpaid") acc.unpaid += val;
        if (c.status === "Paid") acc.paid += val;
        return acc;
      },
      { unpaid: 0, paid: 0 },
    );
  }, [credits]);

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
      items_desc: "",
      total_usd: "",
      due_date: "",
    });
    setImageFile(null);
    setImagePreview(null);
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
        items_desc: formData.items_desc.trim(),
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
            const oldPath = extractStorageFileName(
              editingOriginalImage,
              "credit_images",
            );
            if (oldPath) {
              supabase.storage.from("credit_images").remove([oldPath]).catch(() => {});
            }
          }
        }

        if (updated?.[0]) {
          setCredits((prev) =>
            prev.map((c) => (c.id === editingId ? updated[0] : c)),
          );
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

  const openEditModal = (credit) => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setEditingId(credit.id);
    setEditingOriginalImage(credit.image_url || null);
    setFormData({
      customer_name: credit.customer_name || "",
      items_desc: credit.items_desc || "",
      total_usd: credit.total_usd ?? "",
      due_date: credit.due_date || "",
    });
    setImagePreview(credit.image_url || null);
    setImageFile(null);
    setShowModal(true);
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
          if (filePath) {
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

  const openSettlementModal = (credit, prefillFull = false) => {
    setPaymentData(credit);
    setPaymentMethod("cash");
    setPartialAmount(prefillFull ? String(credit.total_usd ?? "") : "");
    setShowPaymentModal(true);
  };

  const handleSettlePayment = async (e) => {
    e.preventDefault();
    if (isSaving || !paymentData) return;

    const totalDebt = Number(parseFloat(paymentData.total_usd || 0).toFixed(2));
    const amountToPay = Number(parseFloat(partialAmount || 0).toFixed(2));

    if (!amountToPay || amountToPay <= 0 || amountToPay > totalDebt) {
      triggerGlobalToast(t("credits.prompt.invalid_amount"), "error");
      return;
    }

    setProcessingId(paymentData.id);
    setIsSaving(true);

    try {
      const res = await analyticsApi.settleCustomerCredit({
        credit: paymentData,
        amountUsd: amountToPay,
        method: paymentMethod,
        partialPrefix: t("credits.table.partial_pay_prefix", "[Partial Pay]"),
      });
      if (res.error) throw res.error;

      if (res.mode === "full") {
        triggerGlobalToast(
          t("credits.toast.pay_full_success", { name: paymentData.customer_name }),
          "success",
        );
      } else {
        triggerGlobalToast(
          t("credits.toast.partial_pay_success", { amount: fmt(amountToPay) }),
          "success",
        );
      }

      setShowPaymentModal(false);
      setPartialAmount("");
      setPaymentData(null);
      fetchCredits();
      onCreditSynced?.(res);
    } catch (error) {
      console.error("Error processing credit payment:", error);
      triggerGlobalToast(t("credits.toast.payment_failed"), "error");
    } finally {
      setIsSaving(false);
      setProcessingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
          {t("credits.header.title", "Customer Credits")}{" "}
          <span className="text-slate-400 font-semibold text-base">
            ({filteredCredits.length})
          </span>
        </h2>
        <Button onClick={() => setShowModal(true)}>
          <FiPlus size={16} /> {t("credits.header.add_credit", "Add Credit")}
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-2xl p-5 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-rose-800 dark:text-rose-300">
          <div className="text-xs font-bold uppercase tracking-wider opacity-80">
            {t("credits.stats.total_unpaid", "Total Unpaid")}
          </div>
          <div className="text-2xl font-extrabold mt-1.5">{fmt(stats.unpaid)}</div>
          <div className="text-xs font-semibold opacity-80 mt-0.5">
            {fmtKHR(stats.unpaid)}
          </div>
        </div>
        <div className="rounded-2xl p-5 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-emerald-800 dark:text-emerald-300">
          <div className="text-xs font-bold uppercase tracking-wider opacity-80">
            {t("credits.stats.total_collected", "Total Collected")}
          </div>
          <div className="text-2xl font-extrabold mt-1.5">{fmt(stats.paid)}</div>
          <div className="text-xs font-semibold opacity-80 mt-0.5">
            {fmtKHR(stats.paid)}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <FiSearch
            size={16}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            type="text"
            placeholder={t("credits.filters.search_placeholder", "Search customer name...")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-200 outline-none"
        >
          <option value="All">{t("credits.filters.all_status", "All Status")}</option>
          <option value="Unpaid">{t("credits.filters.unpaid", "Unpaid")}</option>
          <option value="Paid">{t("credits.filters.paid", "Paid")}</option>
        </select>
      </div>

      {/* Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="overflow-x-auto custom-scroll">
          <table className="w-full text-left border-collapse text-sm min-w-[820px]">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-3.5 px-4">{t("credits.table.th_customer", "Customer")}</th>
                <th className="py-3.5 px-3">{t("credits.table.th_items", "Items / Receipt")}</th>
                <th className="py-3.5 px-3">USD</th>
                <th className="py-3.5 px-3">KHR</th>
                <th className="py-3.5 px-3">{t("credits.table.th_dates", "Dates")}</th>
                <th className="py-3.5 px-3">{t("credits.table.th_status", "Status")}</th>
                <th className="py-3.5 px-4 text-right">{t("credits.table.th_action", "Action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    {t("credits.table.loading", "Loading credits...")}
                  </td>
                </tr>
              ) : filteredCredits.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center text-slate-400">
                    <FiInbox size={40} className="mx-auto mb-3 opacity-40" />
                    <div className="font-semibold text-slate-700 dark:text-slate-300">
                      {t("credits.table.no_results", "No credits found")}
                    </div>
                  </td>
                </tr>
              ) : (
                filteredCredits.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white">
                      {c.customer_name}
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
                          <div className="text-slate-600 dark:text-slate-300 truncate max-w-[180px]">
                            {c.items_desc || t("credits.table.no_description", "No description")}
                          </div>
                          {extractLinkedOrderId(c.items_desc) && (
                            <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 text-[10px] font-mono font-bold">
                              {extractLinkedOrderId(c.items_desc)}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 font-bold text-slate-900 dark:text-white">
                      {fmt(c.total_usd)}
                    </td>
                    <td className="py-3.5 px-3 text-slate-500 dark:text-slate-400">
                      {fmtKHR(c.total_usd)}
                    </td>
                    <td className="py-3.5 px-3 text-xs">
                      <div className="text-slate-500 dark:text-slate-400">
                        Bought: {c.created_at ? toCambodiaDateKey(c.created_at) : "-"}
                      </div>
                      <div className={`font-semibold ${c.status === "Unpaid" ? "text-rose-500" : "text-slate-500"}`}>
                        Due: {c.due_date || "-"}
                      </div>
                    </td>
                    <td className="py-3.5 px-3">
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                          c.status === "Paid"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                            : "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        {c.status === "Unpaid" ? (
                          <>
                            <Button
                              small
                              disabled={processingId === c.id}
                              onClick={() => openSettlementModal(c, true)}
                            >
                              <FiCheckCircle size={13} /> {t("credits.table.btn_full", "Full")}
                            </Button>
                            <Button
                              small
                              variant="secondary"
                              disabled={processingId === c.id}
                              onClick={() => openSettlementModal(c, false)}
                            >
                              <FiDollarSign size={13} /> {t("credits.table.btn_partial", "Partial")}
                            </Button>
                          </>
                        ) : (
                          <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                            {t("credits.table.settled", "Settled")}
                          </span>
                        )}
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
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Credit Settlement / Partial Payment Modal */}
      <Modal
        open={showPaymentModal && Boolean(paymentData)}
        onClose={() => {
          setShowPaymentModal(false);
          setPartialAmount("");
        }}
        title={paymentData ? t("credits.payment.title", { name: paymentData.customer_name }) : ""}
        size="sm"
      >
        {paymentData && (
          <form onSubmit={handleSettlePayment} className="space-y-4">
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold uppercase text-amber-700 dark:text-amber-300">
                  {t("credits.payment.current_debt", "Current Debt")}
                </div>
                <div className="text-2xl font-extrabold text-amber-900 dark:text-amber-200 mt-1">
                  {fmt(paymentData.total_usd)}
                </div>
              </div>
              {extractLinkedOrderId(paymentData.items_desc) && (
                <span className="px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900 text-[11px] font-mono font-bold text-blue-600 dark:text-blue-400">
                  {extractLinkedOrderId(paymentData.items_desc)}
                </span>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                {t("credits.payment.payment_method", "Payment Received Via")}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: "cash", label: t("credits.payment.method_cash", "Cash") },
                  { id: "bank", label: t("credits.payment.method_bank", "ABA KHQR / Bank") },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPaymentMethod(opt.id)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      paymentMethod === opt.id
                        ? "border-2 border-blue-600 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300"
                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                {t("credits.payment.amount_received", "Amount Received (USD)")}
              </label>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                max={paymentData.total_usd}
                value={partialAmount}
                onChange={(e) => setPartialAmount(e.target.value)}
                placeholder="0.00"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
              <div className="flex justify-end mt-1.5">
                <button
                  type="button"
                  onClick={() => setPartialAmount(String(paymentData.total_usd))}
                  className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {t("credits.payment.pay_all", "Pay Full Amount")}
                </button>
              </div>
            </div>

            <Button type="submit" full disabled={isSaving}>
              {isSaving ? t("credits.payment.saving", "Saving...") : t("credits.payment.confirm", "Confirm Payment")}
            </Button>
          </form>
        )}
      </Modal>

      {/* Add / Edit Credit Modal */}
      <Modal
        open={showModal}
        onClose={resetForm}
        title={
          editingId
            ? t("credits.form.title_edit", "Edit Credit")
            : t("credits.form.title_add", "Add Credit")
        }
      >
        <form onSubmit={handleSaveCredit} className="space-y-4">
          <input
            type="file"
            accept="image/*"
            ref={fileInputRef}
            onChange={handleImageSelect}
            className="hidden"
          />
          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl p-5 flex flex-col items-center justify-center cursor-pointer bg-slate-50 dark:bg-slate-950/60"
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
                <FiUploadCloud size={26} className="text-blue-600 dark:text-blue-400 mb-1" />
                <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                  {t("credits.form.choose_photo", "Choose Receipt Photo (Optional)")}
                </span>
              </>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
              {t("credits.form.lbl_name", "Customer Name")} *
            </label>
            <input
              required
              value={formData.customer_name}
              onChange={(e) => setFormData({ ...formData, customer_name: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
                {t("credits.form.lbl_total", "Total Amount (USD)")} *
              </label>
              <input
                required
                type="number"
                step="0.01"
                value={formData.total_usd}
                onChange={(e) => setFormData({ ...formData, total_usd: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
                {t("credits.form.lbl_due_date", "Due Date")} *
              </label>
              <input
                required
                type="date"
                value={formData.due_date}
                onChange={(e) => setFormData({ ...formData, due_date: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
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
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
          </div>

          <Button type="submit" full disabled={isSaving}>
            {isSaving
              ? t("credits.payment.saving", "Saving...")
              : editingId
                ? t("credits.form.btn_update", "Update Record")
                : t("credits.form.btn_save", "Save Record")}
          </Button>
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
