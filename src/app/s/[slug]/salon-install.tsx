"use client";
import { useEffect, useState } from "react";
import { isNativeApp } from "../../native-bridge";
import { PushNotificationButton } from "../../push-notification-button";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type Mode = "android" | "ios-safari" | "ios-other" | "other";

export function detectInstallMode(userAgent: string, hasPrompt: boolean): Mode {
  if (/iphone|ipad|ipod/i.test(userAgent)) return /crios|fxios|edgios|gsa\//i.test(userAgent) ? "ios-other" : "ios-safari";
  return hasPrompt ? "android" : "other";
}

/** Invito a installare l'app del salone (Android: prompt del browser; iPhone: guida Condividi → Aggiungi a Home), poi alle notifiche. */
export function SalonInstall({ slug, name, color }: { slug: string; name: string; color: string }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [state, setState] = useState<"hidden" | "invite" | "guide" | "push">("hidden");
  const [mode, setMode] = useState<Mode>("other");
  const dismissKey = `alpha-prenota-install-${slug}`;

  useEffect(() => {
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    if (isNativeApp()) return;
    const standalone = window.matchMedia("(display-mode: standalone)").matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    const params = new URLSearchParams(location.search);
    const asked = params.has("install");
    void Promise.resolve().then(() => {
      setMode(detectInstallMode(navigator.userAgent, false));
      if (standalone) {
        // App installata: proponi le notifiche una volta (su iPhone funzionano solo da app installata).
        const pushAvailable = "Notification" in window && "PushManager" in window;
        if (pushAvailable && Notification.permission === "default" && !localStorage.getItem(`${dismissKey}-push`)) setState("push");
        return;
      }
      if (asked) setState("guide");
      else if (!localStorage.getItem(dismissKey)) setState("invite");
    });
    const ready = (event: Event) => { event.preventDefault(); setPrompt(event as InstallPrompt); setMode("android"); };
    const done = () => { setState("push"); localStorage.setItem(dismissKey, "installed"); };
    window.addEventListener("beforeinstallprompt", ready);
    window.addEventListener("appinstalled", done);
    return () => { window.removeEventListener("beforeinstallprompt", ready); window.removeEventListener("appinstalled", done); };
  }, [dismissKey]);

  if (state === "hidden") return null;
  const close = (key = dismissKey) => { localStorage.setItem(key, "dismissed"); setState("hidden"); };
  const icon = <img src={`/s/${slug}/icon/192`} width={52} height={52} alt="" style={{ borderRadius: 12, background: color }} />;

  if (state === "push") return <aside className="salon-install" role="dialog" aria-label="Attiva le notifiche" style={{ borderColor: color }}>
    {icon}<div><strong>Ricevi conferme e promemoria</strong><span>Attiva le notifiche di {name} su questo telefono.</span><PushNotificationButton /></div>
    <button className="pwa-install-close" type="button" aria-label="Chiudi" onClick={() => close(`${dismissKey}-push`)}>×</button>
  </aside>;

  if (state === "invite") return <aside className="salon-install" role="dialog" aria-label={`Installa l'app di ${name}`} style={{ borderColor: color }}>
    {icon}<div><strong>Scarica l’app di {name}</strong><span>Prenota in un tocco dalla schermata Home e ricevi i promemoria.</span></div>
    <button className="primary-button" style={{ background: color }} type="button" onClick={async () => {
      if (prompt) { await prompt.prompt(); const choice = await prompt.userChoice; setPrompt(null); if (choice.outcome === "accepted") setState("push"); return; }
      setState("guide");
    }}>Installa</button>
    <button className="pwa-install-close" type="button" aria-label="Chiudi" onClick={() => close()}>×</button>
  </aside>;

  return <div className="salon-install-guide" role="dialog" aria-modal="true" aria-label="Come installare l'app">
    <div className="salon-install-sheet">
      <header>{icon}<div><strong>Installa {name}</strong><span>L’app comparirà sulla schermata Home come le altre.</span></div></header>
      {mode === "ios-safari" ? <ol>
        <li>Tocca <b>Condividi</b> <span aria-hidden="true">⬆︎</span> nella barra di Safari.</li>
        <li>Scorri e scegli <b>Aggiungi alla schermata Home</b> <span aria-hidden="true">➕</span>.</li>
        <li>Tocca <b>Aggiungi</b> in alto a destra.</li>
        <li>Apri l’app dalla Home e attiva le notifiche.</li>
      </ol> : mode === "ios-other" ? <ol>
        <li>Su iPhone l’installazione funziona solo da <b>Safari</b>: copia il link e aprilo in Safari.</li>
        <li>Poi tocca <b>Condividi</b> → <b>Aggiungi alla schermata Home</b>.</li>
      </ol> : <ol>
        <li>Apri il menu del browser <b>⋮</b> in alto a destra.</li>
        <li>Scegli <b>Installa app</b> oppure <b>Aggiungi a schermata Home</b>.</li>
        <li>Conferma con <b>Installa</b>.</li>
      </ol>}
      {prompt ? <button className="primary-button" style={{ background: color }} type="button" onClick={async () => { await prompt.prompt(); const c = await prompt.userChoice; setPrompt(null); if (c.outcome === "accepted") setState("push"); }}>Installa ora</button> : null}
      <p className="muted">Preferisci un’app per tutti i tuoi saloni? Scarica <b>Alpha Prenota</b> per Android.</p>
      <button className="ghost-button" type="button" onClick={() => close()}>Ho capito</button>
    </div>
  </div>;
}
