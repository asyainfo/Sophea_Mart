import { lazy } from "react";

const RELOAD_STORAGE_KEY = "sophea_chunk_reload_at";
const RELOAD_COOLDOWN_MS = 15_000;

function isChunkLoadError(err) {
  const msg = String(err?.message || err || "").toLowerCase();
  return (
    msg.includes("failed to fetch dynamically imported module") ||
    msg.includes("importing a module script failed") ||
    msg.includes("loading chunk") ||
    msg.includes("dynamically imported module") ||
    msg.includes("unable to preload css")
  );
}

/**
 * Wraps React.lazy() with safe one-shot stale-chunk recovery.
 * After a fresh Vercel deployment, an open iPhone Home Screen PWA may request
 * an outdated hashed chunk filename. Reloading once fetches the new index.html
 * cleanly without trapping the user in an infinite reload loop.
 */
export function lazyWithRetry(importer) {
  return lazy(() =>
    importer().catch((err) => {
      if (typeof window !== "undefined" && isChunkLoadError(err)) {
        try {
          const lastReload = Number(
            window.sessionStorage.getItem(RELOAD_STORAGE_KEY) || 0,
          );
          const now = Date.now();
          if (!lastReload || now - lastReload > RELOAD_COOLDOWN_MS) {
            window.sessionStorage.setItem(RELOAD_STORAGE_KEY, String(now));
            window.location.reload();
            return new Promise(() => {});
          }
        } catch {
          // Ignore sessionStorage errors (private browsing) and fall through to ErrorBoundary
        }
      }
      throw err;
    }),
  );
}
