"use client";
import { useEffect } from "react";

type Listener = { remove: () => void };
type Plugins = {
  App?: { addListener: (event: string, cb: (e: { canGoBack?: boolean; url?: string }) => void) => Promise<Listener>; exitApp: () => void };
  Browser?: { open: (o: { url: string; presentationStyle?: string }) => Promise<void>; close: () => Promise<void> };
  PushNotifications?: {
    checkPermissions: () => Promise<{ receive: string }>;
    requestPermissions: () => Promise<{ receive: string }>;
    register: () => Promise<void>;
    createChannel?: (c: { id: string; name: string; importance: number }) => Promise<void>;
    addListener: (event: string, cb: (data: { value?: string; notification?: { data?: { url?: string } } }) => void) => Promise<Listener>;
  };
};
type CapacitorWindow = Window & { Capacitor?: { getPlatform?: () => string; isPluginAvailable?: (name: string) => boolean; Plugins?: Plugins } };

const capacitor = () => (typeof window === "undefined" ? undefined : (window as CapacitorWindow).Capacitor);
const plugin = <K extends keyof Plugins>(name: K): Plugins[K] | undefined => {
  const cap = capacitor();
  return cap?.isPluginAvailable && !cap.isPluginAvailable(name) ? undefined : cap?.Plugins?.[name];
};

export function isNativeApp() {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("AlphaPrenotaApp");
}

/** Login social nel browser di sistema (Custom Tab). Restituisce false se non siamo nell'app. */
export async function nativeSocialSignIn(provider: "google" | "apple") {
  const browser = plugin("Browser");
  if (!isNativeApp() || !browser) return false;
  await browser.open({ url: `${location.origin}/native-auth/start?provider=${provider}`, presentationStyle: "popover" });
  return true;
}

export function nativePushAvailable() {
  return isNativeApp() && Boolean(plugin("PushNotifications"));
}

/** Chiede il permesso e registra il dispositivo presso il server. */
export async function enableNativePush() {
  const push = plugin("PushNotifications");
  if (!push) throw new Error("Notifiche native non disponibili in questa versione dell'app.");
  let { receive } = await push.checkPermissions();
  if (receive !== "granted") ({ receive } = await push.requestPermissions());
  if (receive !== "granted") throw new Error("Permesso notifiche negato: abilitalo nelle impostazioni del telefono.");
  await push.register();
}

async function saveToken(token: string) {
  localStorage.setItem("alpha-prenota-native-push", token);
  await fetch("/api/push/native", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, platform: capacitor()?.getPlatform?.() === "ios" ? "ios" : "android" }) });
}

/** Integrazione con l'app Capacitor: tasto Indietro, ritorno dal login, push native. */
export function NativeBridge() {
  useEffect(() => {
    if (!isNativeApp()) return;
    document.documentElement.classList.add("native-app");
    const listeners: Promise<Listener>[] = [];
    const app = plugin("App");
    if (app) {
      listeners.push(app.addListener("backButton", ({ canGoBack }) => (canGoBack ? history.back() : app.exitApp())));
      listeners.push(app.addListener("appUrlOpen", async ({ url }) => {
        if (!url?.startsWith("it.alphasystemsrl.prenota://auth")) return;
        await plugin("Browser")?.close().catch(() => undefined);
        const token = new URL(url).searchParams.get("token");
        if (!token) return void location.assign("/login?error=social");
        const response = await fetch("/api/auth/one-time-token/verify", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
        location.assign(response.ok ? "/app" : "/login?error=social");
      }));
    }
    const push = plugin("PushNotifications");
    if (push) {
      void push.createChannel?.({ id: "default", name: "Prenotazioni", importance: 4 }).catch(() => undefined);
      listeners.push(push.addListener("registration", ({ value }) => { if (value) void saveToken(value); }));
      listeners.push(push.addListener("pushNotificationActionPerformed", ({ notification }) => {
        const target = notification?.data?.url;
        if (target?.startsWith("/")) location.assign(target);
      }));
      // Se il permesso è già concesso, aggiorna il token ad ogni avvio (il token FCM può cambiare).
      void push.checkPermissions().then(({ receive }) => (receive === "granted" ? push.register() : undefined)).catch(() => undefined);
    }
    return () => listeners.forEach(l => void l.then(h => h.remove()));
  }, []);
  return null;
}
