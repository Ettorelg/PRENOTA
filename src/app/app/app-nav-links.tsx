"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LogoutButton } from "./logout-button";
import { PwaInstallButton } from "../pwa-install";
import "./dashboard.css";

export type NavItem = { href: string; icon: string; label: string };
export type NavGroup = { title: string; items: NavItem[] };

function isActive(pathname: string, href: string) {
  const path = href.split("#")[0];
  if (path === "/app") return pathname === "/app";
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** Con `tabs` (operatore): intestazione compatta + barra a schede in basso, senza menu laterale. Altrimenti menu a cassetto (titolare). */
export function AppNavLinks({ groups, businessName, roleLabel, tabs }: { groups: NavGroup[]; businessName: string; roleLabel: string; tabs?: NavItem[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  // Evidenzia una sola voce: la più specifica che corrisponde al percorso.
  const activeHref = groups.flatMap(group => group.items).filter(item => !item.href.includes("#") && isActive(pathname, item.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;

  if (tabs) {
    const activeTab = tabs.filter(item => isActive(pathname, item.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
    return <>
      <div className="dash-topbar staff-topbar">
        <span className="dash-brand-mark" aria-hidden="true">{businessName.slice(0, 1).toUpperCase()}</span>
        <div className="dash-topbar-title"><small>{roleLabel}</small><strong>{businessName}</strong></div>
      </div>
      <nav className="staff-tabbar" aria-label="Navigazione app Staff">
        {tabs.map(item => <Link key={item.href} href={item.href} aria-current={item.href === activeTab ? "page" : undefined}><span aria-hidden="true">{item.icon}</span>{item.label}</Link>)}
      </nav>
    </>;
  }
  return <>
    <div className="dash-topbar">
      <button type="button" className="dash-menu-button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="dash-sidebar" aria-label="Apri menu">☰</button>
      <div className="dash-topbar-title"><small>{roleLabel}</small><strong>{businessName}</strong></div>
    </div>
    {open ? <div className="dash-backdrop" onClick={() => setOpen(false)} aria-hidden="true"/> : null}
    <aside id="dash-sidebar" className={`dash-sidebar${open ? " open" : ""}`} aria-label="Menu dashboard">
      <div className="dash-brand">
        <span className="dash-brand-mark" aria-hidden="true">{businessName.slice(0, 1).toUpperCase()}</span>
        <div><strong>{businessName}</strong><small>{roleLabel} · Dashboard</small></div>
        <button type="button" className="dash-close" aria-label="Chiudi menu" onClick={() => setOpen(false)}>×</button>
      </div>
      <nav className="dash-nav" aria-label="Navigazione gestionale">
        {groups.map(group => <div className="dash-nav-group" key={group.title}>
          <p className="dash-nav-title">{group.title}</p>
          {group.items.map(item => <Link key={item.href} href={item.href} aria-current={item.href === activeHref ? "page" : undefined} onClick={() => setOpen(false)}>
            <span aria-hidden="true">{item.icon}</span>{item.label}
          </Link>)}
        </div>)}
      </nav>
      <footer className="dash-sidebar-footer"><PwaInstallButton/><LogoutButton/></footer>
    </aside>
  </>;
}
