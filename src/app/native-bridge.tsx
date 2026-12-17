"use client";
import { useEffect } from "react";
import { CLIENT_APP_SCHEME, STAFF_APP_SCHEME, slugFromLink } from "@/lib/customer-app/assetlinks";
import { addSavedSalon } from "./clienti/saved-salons";

type Listener = { remove: () => void };
type Plugins = {
  App?: { addListener: (event: string, cb: (e: { canGoBack?: boolean; url?: string }) => void) => Promise<Listener>; exitApp: () => void; getLaunchUrl?: () => Promise<{ url?: string } | undefined> };
  Browser?: { open: (o: { url: string; presentationStyle?: string }) => Promise<void>; close: () => Promise<void> };
  PushNotifications?: {
    checkPermissions: () => Promise<{ receive: string }>;
    requestPermissions: () => Promise<{ receive: string }>;
    register: () => Promise<void>;
    createChannel?: (c: { id: string; name: string; importance: number }) => Promise<void>;
    addListener: (event: string, cb: (data: { value?: string; notification?: { data?: { url?: string } } }) => void) => Promise<Listener>;
  };
  ClientApp?: { info: () => Promise<{ fcm: boolean; versionName: string; versionCode: number }> };
  BarcodeScanner?: {
    isGoogleBarcodeScannerModuleAvailable: () => Promise<{ available: boolean }>;
    installGoogleBarcodeScannerModule: () => Promise<void>;
    scan: (o: { formats: string[] }) => Promise<{ barcodes: { rawValue?: string }[] }>;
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

/** App Alpha Prenota per i clienti (Capacitor, user agent "AlphaPrenotaClienti"). */
export function isClientApp() {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("AlphaPrenotaClienti");
}

export function qrScanAvailable() {
  return isClientApp() && Boolean(plugin("BarcodeScanner"));
}

/** Scansiona un QR con lo scanner Google (nessun permesso fotocamera richiesto). Restituisce il testo letto o null. */
export async function scanQrCode(): Promise<string | null> {
  const scanner = plugin("BarcodeScanner");
  if (!scanner) throw new Error("Scanner QR non disponibile in questa versione dell'app.");
  const { available } = await scanner.isGoogleBarcodeScannerModuleAvailable().catch(() => ({ available: true }));
  if (!available) await scanner.installGoogleBarcodeScannerModule().catch(() => undefined);
  const { barcodes } = await scanner.scan({ formats: ["QR_CODE"] });
  return barcodes[0]?.rawValue ?? null;
}

/** Login social nel browser di sistema (Custom Tab). Restituisce false se non siamo nell'app. */
export async function nativeSocialSignIn(provider: "google" | "apple") {
  const browser = plugin("Browser");
  if (!isNativeApp() || !browser) return false;
  await browser.open({ url: `${location.origin}/native-auth/start?provider=${provider}${isClientApp() ? "&app=clienti" : ""}`, presentationStyle: "popover" });
  return true;
}

const FCM_FLAG = "alpha-prenota-fcm";

export function nativePushAvailable() {
  // App clienti: le push native funzionano solo se la build include Firebase (flag letto da ClientApp.info all'avvio).
  if (isClientApp() && localStorage.getItem(FCM_FLAG) !== "1") return false;
  return isNativeApp() && Boolean(plugin("PushNotifications"));
}

/** Chiede il permesso e registra il dispositivo presso il server. */
export async function enableNativePush() {
  const push = nativePushAvailable() ? plugin("PushNotifications") : undefined;
  if (!push) throw new Error("Notifiche native non disponibili in questa versione dell'app.");
  let { receive } = await push.checkPermissions();
  if (receive !== "granted") ({ receive } = await push.requestPermissions());
  if (receive !== "granted") throw new Error("Permesso notifiche negato: abilitalo nelle impostazioni del telefono.");
  await push.register();
}

async function saveToken(token: string) {
  localStorage.setItem("alpha-prenota-native-push", token);
  await fetch("/api/push/native", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, platform: capacitor()?.getPlatform?.() === "ios" ? "ios" : "android", app: isClientApp() ? "clienti" : "staff" }) });
}

/** Integrazione con l'app Capacitor: tasto Indietro, ritorno dal login, push native. */
export function NativeBridge() {
  useEffect(() => {
    if (!isNativeApp()) return;
    const client = isClientApp();
    document.documentElement.classList.add("native-app");
    if (client) document.documentElement.classList.add("client-app");
    const scheme = client ? CLIENT_APP_SCHEME : STAFF_APP_SCHEME;
    const listeners: Promise<Listener>[] = [];
    const app = plugin("App");
    if (app) {
      listeners.push(app.addListener("backButton", ({ canGoBack }) => (canGoBack ? history.back() : app.exitApp())));
      listeners.push(app.addListener("appUrlOpen", async ({ url }) => {
        if (!url) return;
        // App clienti: link a un salone (App Link https o schema dell'app) → salva e apri.
        const salon = client && !url.startsWith(`${scheme}://auth`) ? slugFromLink(url) : null;
        if (salon) { addSavedSalon(salon); return void location.assign(`/s/${salon}`); }
        if (!url.startsWith(`${scheme}://auth`)) return;
        await plugin("Browser")?.close().catch(() => undefined);
        const token = new URL(url).searchParams.get("token");
        if (!token) return void location.assign("/login?error=social");
        const response = await fetch("/api/auth/one-time-token/verify", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
        location.assign(response.ok ? (client ? "/clienti" : "/app") : client ? "/account/login?error=social" : "/login?error=social");
      }));
    }
    // Avvio a freddo da un link/QR di un salone: apri quel salone una sola volta.
    if (client && app?.getLaunchUrl && !sessionStorage.getItem("alpha-prenota-launch-handled")) {
      sessionStorage.setItem("alpha-prenota-launch-handled", "1");
      void app.getLaunchUrl().then(result => {
        const salon = result?.url ? slugFromLink(result.url) : null;
        if (salon && !location.pathname.startsWith(`/s/${salon}`)) { addSavedSalon(salon); location.assign(`/s/${salon}`); }
      }).catch(() => undefined);
    }
    const setupPush = () => {
      const push = plugin("PushNotifications");
      if (push) {
        void push.createChannel?.({ id: "default", name: "Prenotazioni", importance: 4 }).catch(() => undefined);
        listeners.push(push.addListener("registration", ({ value }) => { if (value) void saveToken(value); }));
        listeners.push(push.addListener("pushNotificationActionPerformed", ({ notification }) => {
          const target = notification?.data?.url;
          if (target?.startsWith("/")) location.assign(target);
          else if (target && new URL(target, location.href).origin === location.origin) location.assign(target);
        }));
        // Se il permesso è già concesso, aggiorna il token ad ogni avvio (il token FCM può cambiare).
        void push.checkPermissions().then(({ receive }) => (receive === "granted" ? push.register() : undefined)).catch(() => undefined);
      }
    };
    const info = plugin("ClientApp");
    if (!client) setupPush();
    else if (info) void info.info().then(({ fcm }) => { localStorage.setItem(FCM_FLAG, fcm ? "1" : "0"); if (fcm) setupPush(); }).catch(() => undefined);
    return () => listeners.forEach(l => void l.then(h => h.remove()));
  }, []);
  return null;
}
