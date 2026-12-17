import Link from "next/link";
import { LogoutButton } from "@/app/app/logout-button";
import { PushNotificationButton } from "@/app/push-notification-button";
import { requireCustomer } from "../session";

export const dynamic = "force-dynamic";

export default async function Profilo() {
  const session = await requireCustomer("/clienti/profilo");
  return <>
    <header><p className="eyebrow">Profilo</p><h1>{session.user.name || "Il mio profilo"}</h1></header>
    <section className="client-card">
      <span>{session.user.email}</span>
      <div className="client-actions"><Link className="ghost-button" href="/account">Area clienti completa</Link><Link className="ghost-button" href="/account/phone">Telefono</Link><Link className="ghost-button" href="/account/connections">Accessi collegati</Link></div>
    </section>
    <section className="client-card"><strong>Notifiche</strong><small className="muted">Conferme, promemoria e posti liberati dalla lista d’attesa arrivano qui.</small><PushNotificationButton /></section>
    <section className="client-card"><div className="client-actions"><Link className="ghost-button" href="/privacy">Privacy</Link><Link className="ghost-button" href="/terms">Termini</Link><LogoutButton redirectTo="/clienti" /></div></section>
  </>;
}
