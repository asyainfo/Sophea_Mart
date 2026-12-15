import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import basicSsl from "@vitejs/plugin-basic-ssl";

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    ...(command === "serve" && process.env.VITE_HTTPS === "1" ? [basicSsl()] : []),
  ],
  server: {
    host: true,
  },
  build: {
    target: "esnext",
    chunkSizeWarningLimit: 600,
    // Keep heavy lazy chunks (Charts, Barcode Printer & Scanner) out of initial preload
    modulePreload: {
      resolveDependencies: (_filename, deps) => {
        return deps.filter(
          (dep) =>
            !dep.includes("vendor-charts") &&
            !dep.includes("vendor-scanner") &&
            !dep.includes("vendor-barcode"),
        );
      },
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;

          if (id.includes("html5-qrcode")) {
            return "vendor-scanner";
          }
          if (id.includes("bwip-js")) {
            return "vendor-barcode";
          }
          if (
            id.includes("recharts") ||
            id.includes("d3-") ||
            id.includes("victory-vendor") ||
            id.includes("react-smooth") ||
            id.includes("reselect") ||
            id.includes("@reduxjs/toolkit")
          ) {
            return "vendor-charts";
          }
          if (id.includes("@supabase")) {
            return "vendor-supabase";
          }
          if (id.includes("react-icons")) {
            return "vendor-icons";
          }
          if (
            id.includes("/react/") ||
            id.includes("/react-dom/") ||
            id.includes("/react-router/") ||
            id.includes("/react-router-dom/") ||
            id.includes("/scheduler/") ||
            id.includes("i18next")
          ) {
            return "vendor-react";
          }
        },
      },
    },
  },
}));
