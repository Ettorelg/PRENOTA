import { and, asc, desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db/client";
import { appointments, customerRelations, fidelityCards, fidelityRedemptions, fidelityRules, services, staffMembers } from "@/db/schema";
import { requireBusinessContext } from "@/lib/business-context";
import { ensureFidelitySchema } from "@/lib/ensure-fidelity-schema";
import { ensurePaymentSchema } from "@/lib/ensure-payment-schema";
import { sql } from "drizzle-orm";
import { ensureCustomerExtrasSchema } from "@/lib/ensure-customer-extras-schema";
import { techEntries, techTypes } from "@/modules/customers/application/tech-card";
import { customerWallet } from "@/modules/wallet/application/wallet";
import { AppNav } from "../../app-nav";
import { isPetCategory } from "@/lib/categories/catalogue";
import { SIZE_LABELS, SPECIES_ICONS, type PetSpecies } from "@/lib/pets/domain";
import { listPets } from "@/lib/pets/service";
import { mergeDuplicateCustomers, redeemFidelityReward, saveCustomerAlert } from "./actions";

const rewardLabel = (type: string, value: number, service?: string | null) => type === "FREE_SERVICE"
  ? `Servizio omaggio: ${service ?? "servizio"}`
  : type === "DISCOUNT_PERCENT" ? `${value}% di sconto` : `€ ${(value / 100).toFixed(2)} di sconto`;

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const context = await requireBusinessContext();
  const { id } = await params;
  await ensureFidelitySchema();
  await ensurePaymentSchema();
  await ensureCustomerExtrasSchema();
  const [customer] = await db.select().from(customerRelations).where(and(
    eq(customerRelations.id, id),
    eq(customerRelations.businessId, context.businessId),
  )).limit(1);
  if (!customer) notFound();
  const pets = isPetCategory(context.category) ? await listPets(context.businessId, { customerId: id }) : [];

  const methodLabel: Record<string, string> = { CASH: "Contanti", CARD: "Carta", TRANSFER: "Bonifico", OTHER: "Altro", PACKAGE: "Seduta pacchetto", GIFT_CARD: "Gift card", PREPAID: "Prepagata" };
  const payments = (await db.execute(sql`select p.id, p.amount, p.method, p.note, p.paid_at, p.reversed_at, p.reversal_reason, a.service_name as service from appointment_payments p join appointments a on a.id=p.appointment_id
    where p.business_id=${context.businessId} and a.customer_relation_id=${id} order by p.paid_at desc limit 200`)).rows as { id: string; amount: string; method: string; note: string | null; paid_at: string; reversed_at: string | null; reversal_reason: string | null; service: string }[];
  const [history, [card], rules, redemptions, catalog] = await Promise.all([
    db.select({ id: appointments.id, startsAt: appointments.startsAt, status: appointments.status, service: appointments.serviceName, price: appointments.price, paymentStatus: appointments.paymentStatus, staff: staffMembers.name })
      .from(appointments).innerJoin(staffMembers, eq(appointments.staffId, staffMembers.id))
      .where(and(eq(appointments.businessId, context.businessId), eq(appointments.customerRelationId, id)))
      .orderBy(asc(appointments.startsAt)),
    db.select({ points: fidelityCards.points, number: fidelityCards.cardNumber }).from(fidelityCards)
      .where(and(eq(fidelityCards.businessId, context.businessId), eq(fidelityCards.customerRelationId, id))).limit(1),
    db.select().from(fidelityRules).where(eq(fidelityRules.businessId, context.businessId)).orderBy(asc(fidelityRules.points)),
    db.select().from(fidelityRedemptions).where(and(eq(fidelityRedemptions.businessId, context.businessId), eq(fidelityRedemptions.customerRelationId, id))).orderBy(desc(fidelityRedemptions.createdAt)),
    db.select({ id: services.id, name: services.name }).from(services).where(eq(services.businessId, context.businessId)),
  ]);
  const [[extra], tech, types, wallet] = await Promise.all([
    db.execute(sql`select alert from customer_relations where id=${id}`).then(r => r.rows as { alert: string | null }[]),
    techEntries(context.businessId, id), techTypes(context.businessId), customerWallet(context.businessId, id),
  ]);
  const alert = extra?.alert ?? null;
  const techGroups = [...types, ...[...new Set(tech.map(e => e.type))].filter(t => !types.includes(t))];
  const now = new Date().getTime();
  const names = new Map(catalog.map((service) => [service.id, service.name]));
  const done = history.filter((appointment) => appointment.status === "COMPLETED");
  const spent = done.reduce((total, appointment) => total + Number(appointment.price), 0);
  const outstanding = done.filter((appointment) => appointment.paymentStatus === "UNPAID").reduce((total, appointment) => total + Number(appointment.price), 0);
  const serviceStats = Object.values(done.reduce<Record<string, { name: string; count: number }>>((map, appointment) => {
    map[appointment.service] ??= { name: appointment.service, count: 0 };
    map[appointment.service].count++;
    return map;
  }, {}));
  const last = done.at(-1);

  return <main className="dashboard-shell">
    <AppNav businessName={context.businessName} role={context.role}/>
    <Link className="ghost-button link-button" href="/app/customers">← Clienti</Link>
    <div className="page-heading"><div><p className="eyebrow">Scheda cliente</p><h1>{customer.name}</h1><p className="muted">{[customer.email, customer.phone].filter(Boolean).join(" · ")}</p></div></div>
    {alert ? <p className="customer-alert" role="alert" style={{ background: "#fdecea", border: "1px solid #e57373", color: "#8a1c1c", borderRadius: 10, padding: "10px 14px", fontWeight: 600 }}>⚠ {alert}</p> : null}
    <section className="module-grid">
      <article className="module-card"><h2>€ {spent.toFixed(2)}</h2><p>Spesa totale</p></article>
      <article className="module-card"><h2>{done.length}</h2><p>Servizi eseguiti</p></article>
      <article className="module-card"><h2>{last?.service ?? "—"}</h2><p>Ultimo servizio</p></article>
      <article className="module-card"><h2>{card?.points ?? 0}</h2><p>Punti Fidelity</p></article>
      <article className="module-card"><h2>€ {outstanding.toFixed(2)}</h2><p>Pagamenti in sospeso</p></article>
    </section>
    <section className="management-grid">
      <article className="panel"><h2>Servizi effettuati</h2>{serviceStats.length ? serviceStats.map((service) => <p key={service.name}><strong>{service.name}</strong> · {service.count} ({Math.round(service.count / done.length * 100)}%)</p>) : <p className="muted">Nessun servizio eseguito.</p>}</article>
      <article className="panel"><h2>Esiti</h2><p>Cancellati: {history.filter((a) => a.status === "CANCELLED").length}</p><p>Non presentato: {history.filter((a) => a.status === "NO_SHOW").length}</p></article>
    </section>
    {context.role === "OWNER" ? <section className="management-grid">
      <article className="panel"><h2>Riscatta premio Fidelity</h2>{rules.length ? <div className="data-list">{rules.map((rule) => <form action={redeemFidelityReward} className="data-row" key={rule.id}><input type="hidden" name="customerId" value={id}/><input type="hidden" name="ruleId" value={rule.id}/><div><strong>{rule.points} punti</strong><p>{rewardLabel(rule.type, rule.value, rule.serviceId ? names.get(rule.serviceId) : null)}</p></div><button className="primary-button" disabled={(card?.points ?? 0) < rule.points}>Riscatta</button></form>)}</div> : <p className="muted">Nessuna regola attiva.</p>}</article>
      <article className="panel"><h2>Schede duplicate</h2><p className="muted">Unisce automaticamente le schede con la stessa email o lo stesso telefono, conservando appuntamenti, punti e riscatti.</p><form action={mergeDuplicateCustomers}><input type="hidden" name="customerId" value={id}/><button className="ghost-button">Cerca e unisci duplicati</button></form></article>
    </section> : null}
    <section className="management-grid">
      <article className="panel"><h2>Pacchetti</h2>{wallet.packages.length ? wallet.packages.map(p => <p key={String(p.id)}><strong>{String(p.name)}</strong> · {p.sessionsTotal - p.sessionsUsed} di {p.sessionsTotal} sedute residue<br/><span className="muted">{names.get(String(p.serviceId)) ?? ""} · scade il {new Date(String(p.expiresAt)).toLocaleDateString("it-IT", { timeZone: context.timezone })}{new Date(String(p.expiresAt)).getTime() < now ? " (SCADUTO)" : ""}</span></p>) : <p className="muted">Nessun pacchetto.</p>}</article>
      <article className="panel"><h2>Prepagate e gift card</h2>{wallet.giftCards.length ? wallet.giftCards.map(g => <p key={String(g.id)}><strong>{g.kind === "GIFT" ? "Gift card" : "Prepagata"} {String(g.code)}</strong> · saldo € {g.balance}<br/><span className="muted">valore iniziale € {g.initialAmount}{g.expiresAt ? ` · scade il ${new Date(String(g.expiresAt)).toLocaleDateString("it-IT", { timeZone: context.timezone })}` : ""}{g.active ? "" : " · disattivata"}</span></p>) : <p className="muted">Nessuna carta.</p>}</article>
    </section>
    {isPetCategory(context.category) ? <section className="list-section"><h2>Animali <Link className="ghost-button link-button" href={`/app/animali?cliente=${id}`}>Aggiungi animale</Link></h2>
      {pets.length ? <div className="data-list">{pets.map(p => <article className="data-row" key={p.id}><div><h3>{SPECIES_ICONS[p.species as PetSpecies] ?? "🐾"} <Link href={`/app/animali/${p.id}`}>{p.name}</Link> · {SIZE_LABELS[p.size]}{p.breed ? ` · ${p.breed}` : ""}</h3><p className="muted">{p.alert ? `⚠ ${p.alert} · ` : ""}Prossima toelettatura: {p.nextRecall ? p.nextRecall.split("-").reverse().join("/") : "—"}</p></div></article>)}</div> : <p className="muted">Nessun animale registrato.</p>}</section> : null}
    <section className="list-section"><h2>Scheda tecnica <a className="ghost-button link-button" href={`/app/customers/${id}/scheda-tecnica`} target="_blank" rel="noreferrer">Stampa</a></h2>
      <div className="management-grid">{techGroups.map(type => <article className="panel" key={type}><h3>{type}</h3>{tech.filter(e => e.type === type).map(e => <p key={e.id}><strong>{e.date.split("-").reverse().join("/")}</strong> · {e.text}</p>)}{tech.some(e => e.type === type) ? null : <p className="muted">Nessuna voce.</p>}</article>)}</div>
      <p className="muted">Le voci si aggiungono e modificano dalla postazione (Clienti › scheda tecnica).</p></section>
    {context.role === "OWNER" ? <section className="panel"><h2>Avviso importante</h2><form action={saveCustomerAlert} className="compact-form"><input type="hidden" name="customerId" value={id}/><input name="alert" defaultValue={alert ?? ""} maxLength={300} placeholder="Es. allergica al PPD, paga sempre in contanti…"/><button className="ghost-button">Salva avviso</button></form><p className="muted">Mostrato in evidenza in postazione quando il cliente viene scelto per un appuntamento.</p></section> : null}
    <section className="management-grid"><article className="panel"><h2>Premi riscattati</h2>{redemptions.length ? redemptions.map((item) => <p key={item.id}><strong>{rewardLabel(item.rewardType, item.rewardValue, item.serviceId ? names.get(item.serviceId) : null)}</strong><br/><span className="muted">-{item.pointsSpent} punti · {item.createdAt.toLocaleString("it-IT", { timeZone: context.timezone })}</span></p>) : <p className="muted">Nessun premio riscattato.</p>}</article></section>
    <section className="list-section"><h2>Incassi e storni</h2>{payments.length ? <div className="data-list">{payments.map((p) => <article className="data-row" key={p.id}><div><h3>{Number(p.amount) < 0 ? "Storno" : "Incasso"} € {Math.abs(Number(p.amount)).toFixed(2)} · {methodLabel[p.method] ?? p.method}{p.reversed_at ? " · stornato" : ""}</h3><p className="muted">{new Date(p.paid_at).toLocaleString("it-IT", { timeZone: context.timezone })} · {p.service}{p.reversal_reason ? ` · motivo: ${p.reversal_reason}` : ""}{p.note && !p.reversal_reason ? ` · ${p.note}` : ""}</p></div></article>)}</div> : <p className="muted">Nessun incasso registrato.</p>}<p className="muted">Gli storni si eseguono dalla postazione (permesso “cassa.storno”). Se lo scontrino era già emesso serve il documento di annullo/reso sul registratore.</p></section>
    <section className="list-section"><h2>Cronologia completa</h2><div className="data-list">{history.map((appointment) => <article className="data-row" key={appointment.id}><div><h3>{appointment.service} · € {Number(appointment.price).toFixed(2)}</h3><p className="muted">{appointment.startsAt.toLocaleString("it-IT", { timeZone: context.timezone })} · {appointment.staff} · {appointment.status} · {appointment.paymentStatus === "UNPAID" ? "PAGAMENTO IN SOSPESO" : appointment.paymentStatus === "PAID" ? "PAGATO" : ""}</p></div></article>)}</div></section>
  </main>;
}

