const VARIANTS = {
  primary:
    "bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-600/20 border border-transparent",
  secondary:
    "bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700",
  success:
    "bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-600/20 border border-transparent",
  danger:
    "bg-rose-600 hover:bg-rose-700 text-white shadow-sm shadow-rose-600/20 border border-transparent",
  ghost:
    "bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700",
};

export default function Button({
  children,
  onClick,
  full = false,
  variant = "primary",
  small = false,
  disabled = false,
  type = "button",
  className = "",
  style,
  title,
}) {
  const variantCls = VARIANTS[variant] || VARIANTS.primary;
  const sizeCls = small ? "px-3 py-1.5 text-xs rounded-lg" : "px-4 py-2.5 text-sm rounded-xl";

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={style}
      className={`inline-flex items-center justify-center gap-2 font-semibold transition-all duration-150 ${sizeCls} ${variantCls} ${
        full ? "w-full" : ""
      } ${
        disabled
          ? "opacity-50 cursor-not-allowed pointer-events-none"
          : "cursor-pointer active:scale-[0.98]"
      } ${className}`}
    >
      {children}
    </button>
  );
}
