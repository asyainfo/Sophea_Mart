import { createContext, useState, useEffect, useCallback, useMemo } from "react";

export const ThemeContext = createContext(null);

const STORAGE_KEY = "sophea_admin_theme";

function getSystemTheme() {
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }
  return "light";
}

function getInitialTheme() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Ignore storage restriction
  }
  return getSystemTheme();
}

function persistThemePreference(nextTheme) {
  try {
    // If user returns to matching the device's OS theme, clear manual override
    // so the app keeps following automatic device Dark/Light switches.
    if (nextTheme === getSystemTheme()) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, nextTheme);
    }
  } catch {
    // Ignore storage error
  }
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(getInitialTheme);

  // Live-follow device OS Dark/Light mode changes automatically
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleOsThemeChange = (e) => {
      const nextSystemTheme = e.matches ? "dark" : "light";
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage error
      }
      setThemeState(nextSystemTheme);
    };
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", handleOsThemeChange);
      return () => media.removeEventListener("change", handleOsThemeChange);
    }
    media.addListener?.(handleOsThemeChange);
    return () => media.removeListener?.(handleOsThemeChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    root.style.colorScheme = theme;

    const isDark = theme === "dark";
    const iconHref = isDark ? "/icons/icon-dark-192.png" : "/icons/icon-light-192.png";
    const appleHref = isDark
      ? "/icons/apple-touch-icon-dark.png"
      : "/icons/apple-touch-icon-light.png";

    const icon = document.querySelector('link[rel="icon"]');
    if (icon) {
      icon.setAttribute("href", iconHref);
      icon.setAttribute("type", "image/png");
    }
    const appleIcon = document.querySelector('link[rel="apple-touch-icon"]');
    if (appleIcon) {
      appleIcon.setAttribute("href", appleHref);
    }
    const manifestLink = document.querySelector('link[rel="manifest"]');
    if (manifestLink) {
      manifestLink.setAttribute(
        "href",
        isDark ? "/manifest-dark.json" : "/manifest.json",
      );
    }
    const appleBar = document.querySelector(
      'meta[name="apple-mobile-web-app-status-bar-style"]',
    );
    if (appleBar) {
      appleBar.setAttribute("content", isDark ? "black" : "default");
    }
    let metaTheme = document.querySelector('meta[name="theme-color"]');
    if (!metaTheme) {
      metaTheme = document.createElement("meta");
      metaTheme.name = "theme-color";
      document.head.appendChild(metaTheme);
    }
    metaTheme.setAttribute("content", isDark ? "#0f172a" : "#f8fafc");
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      persistThemePreference(next);
      return next;
    });
  }, []);

  const setTheme = useCallback((nextTheme) => {
    if (nextTheme === "light" || nextTheme === "dark") {
      persistThemePreference(nextTheme);
      setThemeState(nextTheme);
    }
  }, []);

  const value = useMemo(
    () => ({ theme, isDark: theme === "dark", toggleTheme, setTheme }),
    [theme, toggleTheme, setTheme],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}
