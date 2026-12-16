import { redirect } from "next/navigation";
import { requireBusinessContext } from "@/lib/business-context";
import { AppNav } from "../app-nav";
import { BookingLinkCard } from "../booking-link-card";

export default async function BookingOnlinePage() {
  const context = await requireBusinessContext();
  if (context.role !== "OWNER") redirect("/app/agenda");
  const bookingUrl = `${process.env.APP_URL ?? "https://prenota.alphasystemsrl.it"}/s/${context.businessSlug}`;
  return <main className="dashboard-shell">
    <AppNav businessName={context.businessName} role={context.role}/>
    <section className="page-heading"><div><p className="eyebrow">Attività</p><h1>Prenotazione online</h1><p className="muted">La pagina pubblica dove i clienti prenotano da soli, anche come app sul telefono.</p></div></section>
    <section className="dash-grid">
      <article className="dash-card"><h2>Link e QR code</h2><p>Mettilo su Instagram, Google, WhatsApp o stampa il QR in negozio.</p><BookingLinkCard url={bookingUrl} qrSize={180}/></article>
      <article className="dash-card"><h2>Cosa vedono i clienti</h2><p>Servizi, operatori e orari disponibili vengono presi dalla configurazione.</p>
        <ul className="dash-list">
          <li><span><strong>Servizi e prezzi</strong><small>Gestiti in «Servizi»</small></span></li>
          <li><span><strong>Orari di apertura</strong><small>Gestiti in «Profilo e orari»</small></span></li>
          <li><span><strong>Turni del personale</strong><small>Gestiti in «Personale»</small></span></li>
          <li><span><strong>Punti e promozioni</strong><small>Gestiti in «Fidelity»</small></span></li>
        </ul>
      </article>
    </section>
  </main>;
}
