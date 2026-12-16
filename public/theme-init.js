(function () {
  try {
    var stored = localStorage.getItem("sophea_admin_theme");
    var prefersDark =
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    var theme =
      stored === "dark" || stored === "light"
        ? stored
        : prefersDark
          ? "dark"
          : "light";
    var root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    root.style.colorScheme = theme;

    var isDark = theme === "dark";
    var iconHref = isDark ? "/icons/icon-dark-192.png" : "/icons/icon-light-192.png";
    var appleHref = isDark
      ? "/icons/apple-touch-icon-dark.png"
      : "/icons/apple-touch-icon-light.png";

    var icon = document.querySelector('link[rel="icon"]');
    if (icon) {
      icon.setAttribute("href", iconHref);
      icon.setAttribute("type", "image/png");
    }
    var appleIcon = document.querySelector('link[rel="apple-touch-icon"]');
    if (appleIcon) {
      appleIcon.setAttribute("href", appleHref);
    }
    var manifestLink = document.querySelector('link[rel="manifest"]');
    if (manifestLink) {
      manifestLink.setAttribute(
        "href",
        isDark ? "/manifest-dark.json" : "/manifest.json",
      );
    }
    var appleBar = document.querySelector(
      'meta[name="apple-mobile-web-app-status-bar-style"]',
    );
    if (appleBar) {
      appleBar.setAttribute("content", isDark ? "black" : "default");
    }
    var metaTheme = document.querySelector('meta[name="theme-color"]');
    if (!metaTheme) {
      metaTheme = document.createElement("meta");
      metaTheme.name = "theme-color";
      document.head.appendChild(metaTheme);
    }
    metaTheme.setAttribute("content", isDark ? "#0f172a" : "#f8fafc");
  } catch (e) {}
})();
