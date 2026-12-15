import { useEffect, useRef } from "react";
import { supabase } from "../services/supabase";
import { useAuth } from "../hooks/useAuth";

const adminSound =
  typeof Audio !== "undefined" ? new Audio("/admin-alert.wav") : null;
if (adminSound) adminSound.preload = "none";

const triggerGlobalToast = (message, type = "success") => {
  window.dispatchEvent(
    new CustomEvent("global-toast", { detail: { message, type } }),
  );
};

const playSound = (audioElement) => {
  if (!audioElement) return;
  audioElement.currentTime = 0;
  audioElement.play().catch(() => {});
};

export default function GlobalAudioAlerts() {
  const { user, profile, isStaff } = useAuth();
  const notifiedOrders = useRef(new Set());
  const unlockedRef = useRef(false);

  const userId = user?.id ?? null;
  const isProfileReady = Boolean(userId && profile?.id === userId);

  useEffect(() => {
    if (!isProfileReady || !isStaff || unlockedRef.current || !adminSound) return;

    const unlockAudio = () => {
      if (unlockedRef.current) return;
      unlockedRef.current = true;

      adminSound.muted = true;
      adminSound
        .play()
        .then(() => {
          adminSound.pause();
          adminSound.currentTime = 0;
          adminSound.muted = false;
        })
        .catch(() => {
          adminSound.muted = false;
        });

      events.forEach((event) =>
        document.removeEventListener(event, unlockAudio),
      );
    };

    const events = ["click", "touchstart", "keydown"];
    events.forEach((event) =>
      document.addEventListener(event, unlockAudio, {
        once: true,
        passive: true,
      }),
    );

    return () => {
      events.forEach((event) =>
        document.removeEventListener(event, unlockAudio),
      );
    };
  }, [isProfileReady, isStaff]);

  useEffect(() => {
    notifiedOrders.current.clear();
    if (!userId || !isProfileReady || !isStaff) return;

    const channel = supabase
      .channel(`admin-staff-alerts-${userId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "Orders" },
        (payload) => {
          const orderId = payload.new?.id;
          if (
            orderId &&
            !String(orderId).startsWith("POS-") &&
            !notifiedOrders.current.has(orderId)
          ) {
            notifiedOrders.current.add(orderId);
            triggerGlobalToast(`New Order Received: ${orderId}`, "info");
            playSound(adminSound);
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, isProfileReady, isStaff]);

  return null;
}
