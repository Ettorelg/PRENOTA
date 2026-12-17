import type { Metadata, Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import "./globals.css";
import "./clienti/clienti.css";
import { ClientAppTabs } from "./clienti/client-app-tabs";
import { PwaInstallBanner, PwaInstallButton } from "./pwa-install";
import { NativeBridge } from "./native-bridge";
import { PushNotificationButton } from "./push-notification-button";

export const metadata: Metadata = {
  title: "Alpha Prenota",
  description: "Gestionale e prenotazioni per professionisti di ogni settore.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Alpha Prenota" },
  icons: {
    icon: [{ url: "/icon.png?v=2", type: "image/png", sizes: "512x512" }],
    shortcut: ["/icon.png?v=2"],
    apple: [{ url: "/pwa/icon-192.png?v=2", type: "image/png", sizes: "192x192" }],
  },
  other: { "facebook-domain-verification": "45ojxvyavx8k0nnaypp7s5bej94r01" },
};

export const viewport: Viewport = { themeColor: "#6f5145" };

function SiteFooter() {
  return <footer className="site-footer">
    <div className="site-footer-inner">
      <p className="site-footer-developer">Programma sviluppato da <a href="https://alphasystemsrl.it/" target="_blank" rel="noreferrer">Alpha System S.r.l.</a></p><div className="button-row"><PwaInstallButton className="site-install-button"/><PushNotificationButton/></div>
      <nav aria-label="Informazioni legali">
        <a href="/privacy">Privacy</a>
        <a href="/terms">Termini d’uso</a>
      </nav>
      <p className="site-footer-legal">© 2026 Alpha System S.r.l. · Sede legale: Via Rieti, 28 – Trapani · P. IVA 02299510814 · PEC: <a href="mailto:alphasystemsrl@pec.it">alphasystemsrl@pec.it</a> · Tutti i diritti riservati</p>
    </div>
  </footer>;
}

function ProductBrandBar(){return <div className="product-brand-bar"><Link href="/" aria-label="Alpha Prenota - pagina iniziale"><Image src="/brand/alpha-prenota-logo-v1.png" width={116} height={39} alt="Alpha Prenota" priority/><span aria-hidden="true"/><strong>Software prenotazioni</strong></Link></div>}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="it"><body><NativeBridge/><ProductBrandBar/><PwaInstallBanner/>{children}<SiteFooter /><ClientAppTabs/></body></html>;
}
