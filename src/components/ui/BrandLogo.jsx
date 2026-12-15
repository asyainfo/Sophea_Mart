import { useTheme } from "../../hooks/useTheme";

export default function BrandLogo({
  variant = "icon", // "icon" | "full"
  alt = "Sophea Mart",
  className = "w-9 h-9 rounded-xl object-contain",
}) {
  const { isDark } = useTheme();

  const src =
    variant === "full"
      ? isDark
        ? "/Dark Mart.jpeg"
        : "/Sophea Mart.png"
      : isDark
        ? "/Logo Dark.jpeg"
        : "/Sophea Mart no1.png";

  return (
    <img
      src={src}
      alt={alt}
      className={`${className} ${isDark ? "bg-[#0f141f]" : "bg-white"}`}
    />
  );
}
