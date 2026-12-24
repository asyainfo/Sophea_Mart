import { useTheme } from "../../hooks/useTheme";

export default function BrandLogo({
  alt = "Sophea Mart",
  className = "w-9 h-9 rounded-xl object-contain",
}) {
  const { isDark } = useTheme();
  const src = isDark ? "/Logo Dark.jpeg" : "/Logo Light.png";

  return (
    <img
      src={src}
      alt={alt}
      decoding="async"
      className={`${className} ${isDark ? "bg-[#0f141f]" : "bg-white"}`}
    />
  );
}
