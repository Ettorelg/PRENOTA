import Link from "next/link";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { euro } from "@/lib/online-payments/fees";
import { reconcileAppointment, settleHold } from "@/lib/online-payments/payments";
import { ensureOnlinePaymentSchema } from "@/lib/online-payments/schema";

export const dynamic = "force-dynamic";

/**
 * Ritorno da Stripe Checkout. La pagina non conferma nulla da sola: rilegge la sessione su Stripe (stesso gestore del
 * webhook). "annullato": il cliente è tornato indietro → la sessione viene fatta scadere e lo slot liberato.
 */
export default async function PaymentReturnPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ a?: string; annullato?: string }> }) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const id = z.string().uuid().safeParse(query.a);
  let status = "missing";
  let row: Record<string, unknown> | undefined;
  if (id.success) {
    await ensureOnlinePaymentSchema();
    const [owned] = (await db.execute(sql`select a.id from appointments a join businesses b on b.id=a.business_id where a.id=${id.data} and b.slug=${slug}`)).rows;
    if (owned) {
      try {
        status = query.annullato === "1" ? (await settleHold(id.data, "pagamento annullato dal cliente"), await reconcileAppointment(id.data)) : await reconcileAppointment(id.data);
      } catch (error) {
        console.error("Payment return", error instanceof Error ? error.message : error);
        status = "PENDING";
      }
      [row] = (await db.execute(sql`select a.status, a.service_name, a.starts_at, a.timezone, a.online_paid_cents,
        (a.price::numeric + coalesce((select sum(x.price::numeric) from appointment_additional_services x where x.appointment_id=a.id),0)) as total
        from appointments a where a.id=${id.data}`)).rows as Record<string, unknown>[];
    }
  }
  const paid = Number(row?.online_paid_cents ?? 0), total = Math.round(Number(row?.total ?? 0) * 100);
  const when = row ? new Date(row.starts_at as string).toLocaleString("it-IT", { dateStyle: "full", timeStyle: "short", timeZone: String(row.timezone) }) : "";
  const ok = status === "PAID" && row?.status !== "CANCELLED";
  if (status === "PAID" && !ok) status = "REFUNDED";
  return <main className="auth-shell"><section className="auth-card confirmation-card" data-testid="payment-return">
    <p className="confirmation-mark">{ok ? "✓" : status === "PENDING" ? "…" : "!"}</p>
    <p className="eyebrow">Alpha Prenota · Pagamento online</p>
    {ok ? <>
      <h1>Prenotazione confermata</h1>
      <p className="muted">{String(row?.service_name)} · {when}</p>
      <p className="booking-payment-summary"><span>Pagato online</span><strong>{euro(paid)}</strong></p>
      {total > paid ? <p className="booking-payment-summary"><span>Da saldare in salone</span><strong>{euro(total - paid)}</strong></p> : null}
      <p className="muted">Riceverai una email di conferma. Lo scontrino dell’importo pagato viene emesso dal salone; il resto si salda in salone.</p>
    </> : status === "PENDING" ? <>
      <h1>Pagamento in verifica</h1>
      <p className="muted">Stiamo ricevendo la conferma da Stripe. Aggiorna la pagina tra qualche secondo: non ripetere il pagamento.</p>
      <Link className="primary-button link-button" href={`/s/${slug}/pagamento?a=${id.success ? id.data : ""}`}>Aggiorna</Link>
    </> : status === "REFUNDED" || status === "PARTIALLY_REFUNDED" ? <>
      <h1>Pagamento rimborsato</h1>
      <p className="muted">Il pagamento è arrivato dopo la scadenza della prenotazione ed è stato rimborsato. Contatta il salone senza ripetere il pagamento.</p>
    </> : <>
      <h1>Prenotazione non completata</h1>
      <p className="muted">Il pagamento non è stato completato e l’orario è stato liberato. Puoi scegliere di nuovo un orario.</p>
    </>}
    <Link className="ghost-button link-button" href={`/s/${slug}`}>Torna al salone</Link>
  </section></main>;
}
