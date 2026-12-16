"use client";
import { useEffect } from "react";

type CapacitorApp = { addListener: (event: "backButton", cb: (e: { canGoBack: boolean }) => void) => Promise<{ remove: () => void }>; exitApp: () => void };
type CapacitorWindow = Window & { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { App?: CapacitorApp } } };

export function isNativeApp() {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("AlphaPrenotaApp");
}

/** Integrazione con l'app Capacitor: tasto Indietro Android e classe CSS per la modalità app. */
export function NativeBridge() {
  useEffect(() => {
    if (!isNativeApp()) return;
    document.documentElement.classList.add("native-app");
    const app = (window as CapacitorWindow).Capacitor?.Plugins?.App;
    if (!app) return;
    let handle: { remove: () => void } | undefined;
    void app.addListener("backButton", ({ canGoBack }) => (canGoBack ? history.back() : app.exitApp())).then(h => (handle = h));
    return () => handle?.remove();
  }, []);
  return null;
}
