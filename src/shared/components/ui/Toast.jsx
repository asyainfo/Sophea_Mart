import { useState, createContext, useContext, useCallback } from "react";
import { FiCheckCircle, FiAlertCircle, FiInfo, FiX } from "react-icons/fi";

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const show = useCallback((msg, type = "success") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, msg, type }]);

    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  return (
    <ToastContext.Provider value={{ show }}>
      {children}

      <div className="fixed top-4 right-4 z-[10000] flex flex-col gap-2 pointer-events-none max-w-sm w-[calc(100%-2rem)] sm:w-auto">
        {toasts.map((t) => {
          const isErr = t.type === "error";
          const isInfo = t.type === "info";
          const tone = isErr
            ? "bg-rose-600 text-white border-rose-500"
            : isInfo
              ? "bg-slate-800 dark:bg-slate-700 text-white border-slate-700"
              : "bg-blue-600 text-white border-blue-500";

          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-xl border shadow-lg text-sm font-medium ${tone}`}
            >
              {isErr ? (
                <FiAlertCircle size={18} className="shrink-0" />
              ) : isInfo ? (
                <FiInfo size={18} className="shrink-0" />
              ) : (
                <FiCheckCircle size={18} className="shrink-0" />
              )}
              <span className="flex-1 leading-snug">{t.msg}</span>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="opacity-75 hover:opacity-100 p-0.5 cursor-pointer"
                aria-label="Dismiss"
              >
                <FiX size={15} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return context;
}
