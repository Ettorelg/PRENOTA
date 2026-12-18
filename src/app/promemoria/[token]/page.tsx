import { eq, sql } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db/client";
import { appointments, businesses, staffMembers } from "@/db/schema";
import { verifyReminderToken } from "@/lib/reminders/links";
import { formatWhen } from "@/lib/reminders/message";
import { ensureReminderSchema } from "@/lib/reminders/schema";
import { reminderAction } from "./actions";
import { loadCancellationPreview } from "@/lib/customer-cancel";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false } };

const RESULTS: Record<string, [string, boolean]> = {
  confermato: ["Grazie! Il tuo appuntamento è confermato.", true],
  annullato: ["Appuntamento annullato. Il salone è stato avvisato.", true],
  disiscritto: ["Non riceverai più promemoria da questa attività.", true],
  riattivato: ["Promemoria riattivati.", true],
  "non-modificabile": ["Questo appuntamento non può più essere modificato online. Contatta direttamente il salone.", false],
  errore: ["Operazione non riuscita.", false],
};

/** Pagina aperta dai link del promemoria. Le azioni richiedono un clic (POST): i link aperti da antivirus/anteprime non modificano nulla. */
export default async function ReminderPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ azione?: string; esito?: string }> }) {
  const { token } = await params;
  const { azione, esito } = await searchParams;
  const id = verifyReminderToken(decodeURIComponent(token));
  if (!id) return <main className="customer-shell"><section className="panel"><h1>Collegamento non valido</h1><p>Il link del promemoria non è corretto.</p></section></main>;
  await ensureReminderSchema();
  const [row] = await db.select({ status: appointments.status, startsAt: appointments.startsAt, timezone: appointments.timezone, serviceName: appointments.serviceName, staffName: staffMembers.name, businessName: businesses.name, address: businesses.address, city: businesses.city, phone: businesses.phone, optedOut: sql<boolean>`(select reminders_opt_out_at is not null from customer_relations where id = ${appointments.customerRelationId})` })
    .from(appointments).innerJoin(businesses, eq(businesses.id, appointments.businessId)).innerJoin(staffMembers, eq(staffMembers.id, appointments.staffId)).where(eq(appointments.id, id)).limit(1);
  if (!row) return <main className="customer-shell"><section className="panel"><h1>Appuntamento non trovato</h1></section></main>;
  const open = ["BOOKED", "CONFIRMED"].includes(row.status) && row.startsAt > new Date();
  const preview = open && azione === "annulla" ? await loadCancellationPreview(id) : null;
  const result = esito ? RESULTS[esito] : undefined;
  const plainToken = decodeURIComponent(token);
  const button = (action: string, label: string, className: string) => <form action={reminderAction}><input type="hidden" name="token" value={plainToken}/><input type="hidden" name="action" value={action}/><button className={className}>{label}</button></form>;
  return <main className="customer-shell"><section className="panel">
    <p className="eyebrow">{row.businessName} · Promemoria appuntamento</p>
    <h1>{row.serviceName}</h1>
    <p><strong>{formatWhen(row.startsAt, row.timezone)}</strong> con {row.staffName}</p>
    {row.address ? <p className="muted">{[row.address, row.city].filter(Boolean).join(", ")}</p> : null}
    {result ? <p className={result[1] ? "success-message" : "error-message"}>{result[0]}</p> : null}
    <p>Stato: <strong>{row.status === "CONFIRMED" ? "Confermato" : row.status === "BOOKED" ? "Prenotato" : row.status === "CANCELLED" ? "Annullato" : row.status}</strong></p>
    {open ? <div className="button-row" style={{ flexWrap: "wrap" }}>
      {row.status === "BOOKED" ? button("conferma", "Confermo, ci sarò", azione === "annulla" ? "ghost-button" : "primary-button") : null}
      <Link className="ghost-button link-button" href={`/promemoria/${encodeURIComponent(plainToken)}/sposta`}>Chiedi di spostarlo</Link>
      {azione === "annulla" ? null : <Link className="ghost-button link-button" href={`/promemoria/${encodeURIComponent(plainToken)}?azione=annulla`}>Annulla appuntamento</Link>}
    </div> : null}
    {azione === "annulla" && open && preview ? <div className="customer-cancel-confirm" data-testid="cancel-confirm">
      <p><strong>Confermi l’annullamento?</strong></p>
      <p>{preview.message}</p>
      <div className="button-row">{button("annulla", "Sì, annulla l’appuntamento", "danger-button")}<Link className="ghost-button link-button" href={`/promemoria/${encodeURIComponent(plainToken)}`}>No, mantieni</Link></div>
    </div> : null}
    {row.phone ? <p className="muted">Per altre esigenze chiama {row.phone}.</p> : null}
    <hr/>
    {row.optedOut ? button("riattiva", "Riattiva i promemoria", "ghost-button") : button("disiscrivi", "Non voglio più ricevere promemoria", azione === "disiscrivi" ? "primary-button" : "ghost-button")}
  </section></main>;
}
