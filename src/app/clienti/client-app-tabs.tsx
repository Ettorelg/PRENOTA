"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { isClientApp } from "../native-bridge";
import { addSavedSalon } from "./saved-salons";

const TABS = [
  { href: "/clienti", label: "Saloni", icon: "🏠", match: (p: string) => p === "/clienti" || p.startsWith("/s/") },
  { href: "/clienti/prenotazioni", label: "Prenotazioni", icon: "📅", match: (p: string) => p.startsWith("/clienti/prenotazioni") || p.startsWith("/account/appointments") },
  { href: "/clienti/wallet", label: "Wallet", icon: "🎁", match: (p: string) => p.startsWith("/clienti/wallet") },
  { href: "/clienti/profilo", label: "Profilo", icon: "👤", match: (p: string) => p.startsWith("/clienti/profilo") || p === "/account" || p.startsWith("/account/") && !p.startsWith("/account/appointments") },
];

/** Barra a schede dell'app clienti: visibile nell'app Android e nelle pagine /clienti. Salva i saloni visitati. */
export function ClientAppTabs() {
  const pathname = usePathname() ?? "/";
  const [inApp, setInApp] = useState(false);
  useEffect(() => { void Promise.resolve().then(() => setInApp(isClientApp())); }, []);
  useEffect(() => {
    const salon = /^\/s\/([a-z0-9-]+)/.exec(pathname)?.[1];
    if (inApp && salon) addSavedSalon(salon);
  }, [inApp, pathname]);
  if (!inApp && !pathname.startsWith("/clienti")) return null;
  return <nav className="client-tabs" aria-label="Sezioni app clienti">
    {TABS.map(tab => <Link key={tab.href} href={tab.href} className={tab.match(pathname) ? "active" : undefined} aria-current={tab.match(pathname) ? "page" : undefined}><span aria-hidden="true">{tab.icon}</span>{tab.label}</Link>)}
  </nav>;
}
