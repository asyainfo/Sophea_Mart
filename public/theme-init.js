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

    var icon = document.querySelector('link[rel="icon"]');
    if (icon) {
      icon.setAttribute(
        "href",
        theme === "dark" ? "/Logo Dark.jpeg" : "/Logo Light.png",
      );
      icon.setAttribute(
        "type",
        theme === "dark" ? "image/jpeg" : "image/png",
      );
    }
    var metaTheme = document.querySelector('meta[name="theme-color"]');
    if (!metaTheme) {
      metaTheme = document.createElement("meta");
      metaTheme.name = "theme-color";
      document.head.appendChild(metaTheme);
    }
    metaTheme.setAttribute("content", theme === "dark" ? "#0f172a" : "#f8fafc");
  } catch (e) {}
})();
