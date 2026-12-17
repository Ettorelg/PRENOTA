import Link from "next/link";
import { requireStaffApp } from "@/lib/staff-app";
import { PwaInstallButton } from "../../../pwa-install";
import { PushNotificationButton } from "../../../push-notification-button";
import { AppNav } from "../../app-nav";
import { LogoutButton } from "../../logout-button";

export default async function WorkProfilePage() {
  const app = await requireStaffApp();
  return <main className="dashboard-shell work-shell"><AppNav businessName={app.context.businessName} role={app.context.role} agendaAccess/>
    <div className="work-head"><div><h1>Profilo</h1><p>{app.context.businessName}</p></div></div>
    <div className="work-detail">
      <section className="dash-card"><dl className="work-meta"><dt>Account</dt><dd>{app.context.user.email}</dd><dt>Ruolo</dt><dd>{app.isOwner ? "Titolare" : "Operatore"}</dd>{app.profile ? <><dt>Profilo</dt><dd>{app.profile.name}{app.profile.title ? ` · ${app.profile.title}` : ""}</dd></> : null}</dl></section>
      <section className="dash-card"><h2>Notifiche</h2><p>Nell’app ricevi una notifica per le nuove prenotazioni online, gli annullamenti e gli spostamenti dei tuoi appuntamenti.</p><PushNotificationButton/></section>
      <section className="dash-card"><h2>Cosa puoi fare</h2><p>Vedere il tuo lavoro, segnare arrivi, completamenti e assenze dei clienti, aggiungere note e richiedere le tue assenze. Incassi e nuovi appuntamenti restano alla postazione.</p><p><Link href="/app/staff">Le mie assenze →</Link></p></section>
      <section className="dash-card" style={{ display: "grid", gap: 8 }}><PwaInstallButton/><LogoutButton/></section>
    </div>
  </main>;
}
