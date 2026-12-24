import { useEffect } from "react";
import { createPortal } from "react-dom";
import { FiX, FiLogOut, FiAlertTriangle, FiShield, FiLoader } from "react-icons/fi";

export default function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  subtitle,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "danger", // "danger" | "warning" | "primary"
  iconType = "logout", // "logout" | "danger" | "shield"
  loading = false,
}) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e) => {
      if (e.key === "Escape" && !loading) onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow || "unset";
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose, loading]);

  if (!open) return null;

  const tone =
    variant === "primary"
      ? {
          badge: "bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/25",
          btn: "bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-600/20",
        }
      : variant === "warning"
        ? {
            badge: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25",
            btn: "bg-amber-600 hover:bg-amber-700 text-white shadow-lg shadow-amber-600/20",
          }
        : {
            badge: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/25",
            btn: "bg-rose-600 hover:bg-rose-700 text-white shadow-lg shadow-rose-600/25",
          };

  const IconComp =
    iconType === "shield"
      ? FiShield
      : iconType === "danger"
        ? FiAlertTriangle
        : FiShield;

  const ConfirmBtnIcon = iconType === "logout" ? FiLogOut : null;

  return createPortal(
    <div
      onClick={() => !loading && onClose?.()}
      className="fixed inset-0 z-[10060] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-fadeIn"
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 text-slate-900 dark:text-slate-100"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${tone.badge}`}
            >
              <IconComp size={20} />
            </div>
            <div className="min-w-0 pt-0.5">
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                {title}
              </h3>
              {subtitle && (
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition cursor-pointer shrink-0"
          >
            <FiX size={18} />
          </button>
        </div>

        {message && (
          <p className="mt-4 text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {message}
          </p>
        )}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition cursor-pointer disabled:opacity-50"
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition cursor-pointer disabled:opacity-60 ${tone.btn}`}
          >
            {loading ? (
              <FiLoader size={15} className="animate-spin" />
            ) : (
              ConfirmBtnIcon && <ConfirmBtnIcon size={15} />
            )}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
