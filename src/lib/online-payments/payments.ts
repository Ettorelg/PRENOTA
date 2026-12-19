import { sql } from "drizzle-orm";
import type Stripe from "stripe";
import { db } from "@/db/client";
import { appBaseUrl, getStripe } from "@/lib/billing/stripe";
import { notifyBusinessTeam } from "@/lib/push-notifications";
import { sendBookingConfirmation } from "@/lib/staff-invitations";
import { reverseAppointmentRedemption } from "@/modules/fidelity/application/points";
import { DomainError, type Tx } from "@/modules/shared/application/actor";
import { applicationFee, feeRefundTarget, PAYMENT_HOLD_MINUTES, policyRefundCents, type PaymentChoice } from "./fees";
import { onOnlineRefund } from "./fiscal";
import { ensureOnlinePaymentSchema } from "./schema";
import { connectConfigured, loadOnlinePaymentSettings } from "./settings";

/**
 * Ciclo di vita del pagamento online di una prenotazione:
 * PENDING (slot bloccato, Checkout aperto) → PAID → (PARTIALLY_)REFUNDED, oppure PENDING → EXPIRED (slot liberato).
 * L'appuntamento in attesa resta BOOKED così che la disponibilità lo conti ovunque; alla scadenza diventa CANCELLED.
 * Solo dati letti da Stripe lato server (webhook firmato o rilettura della sessione) confermano un pagamento.
 */

type Row = Record<string, unknown>;
const cents = (value: unknown) => Math.round(Number(value ?? 0) * 100);

async function appointmentRow(runner: Pick<Tx, "execute">, where: ReturnType<typeof sql>, lock = false) {
  const [row] = (await runner.execute(sql`select a.*, (a.price::numeric + coalesce((select sum(x.price::numeric) from appointment_additional_services x where x.appointment_id=a.id),0)
      + coalesce((select sum(p.quantity*p.unit_price) from appointment_products p where p.appointment_id=a.id),0)) as total
    from appointments a where ${where} ${lock ? sql`for update of a` : sql``}`)).rows as Row[];
  return row;
}

function paymentStatusFor(status: string, totalCents: number, paidCents: number) {
  if (paidCents <= 0) return status === "COMPLETED" ? "UNPAID" : "NOT_DUE";
  return paidCents >= totalCents ? "PAID" : "PARTIALLY_PAID";
}

/** Prepara (nella transazione della prenotazione) il blocco dello slot in attesa del pagamento. */
export async function markPendingPayment(tx: Tx, input: { appointmentId: string; businessId: string; accountId: string; amountCents: number; kind: PaymentChoice; commissionBps: number }) {
  const fee = applicationFee(input.amountCents, input.commissionBps);
  await tx.execute(sql`update appointments set online_payment_status='PENDING', online_payment_kind=${input.kind}, online_amount_cents=${input.amountCents},
    online_fee_cents=${fee}, stripe_account_id=${input.accountId}, online_hold_expires_at=now() + make_interval(mins => ${PAYMENT_HOLD_MINUTES + 1})
    where id=${input.appointmentId} and business_id=${input.businessId}`);
  return fee;
}

/** Crea la sessione Stripe Checkout sull'account del salone (addebito diretto con application_fee_amount). */
export async function createCheckoutSession(appointmentId: string, opts: { slug: string; customerEmail?: string | null }) {
  await ensureOnlinePaymentSchema();
  const stripe = getStripe();
  if (!stripe || !connectConfigured()) throw new DomainError("Pagamenti online non disponibili.");
  const a = await appointmentRow(db, sql`a.id=${appointmentId}`);
  if (!a || a.online_payment_status !== "PENDING" || !a.stripe_account_id) throw new DomainError("Prenotazione non in attesa di pagamento.");
  if (a.stripe_checkout_session_id) {
    const existing = await stripe.checkout.sessions.retrieve(String(a.stripe_checkout_session_id), {}, { stripeAccount: String(a.stripe_account_id) });
    if (existing.status === "open" && existing.url) return existing.url;
  }
  const [business] = (await db.execute(sql`select name from businesses where id=${a.business_id}`)).rows as { name: string }[];
  const base = appBaseUrl();
  const amount = Number(a.online_amount_cents);
  const kindLabel = a.online_payment_kind === "FULL" ? "Pagamento" : "Acconto";
  const expiresAt = Math.floor(Date.now() / 1000) + PAYMENT_HOLD_MINUTES * 60 + 30;
  const metadata = { alpha_appointment: appointmentId, alpha_business: String(a.business_id) };
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    allowed_payment_method_types: ["card"],
    locale: "it",
    client_reference_id: appointmentId,
    customer_email: opts.customerEmail ?? undefined,
    expires_at: expiresAt,
    line_items: [{ quantity: 1, price_data: { currency: "eur", unit_amount: amount, product_data: { name: `${kindLabel} · ${String(a.service_name)}`.slice(0, 250), description: business?.name?.slice(0, 250) } } }],
    payment_intent_data: { application_fee_amount: Number(a.online_fee_cents), metadata, description: `${kindLabel} prenotazione ${appointmentId}` },
    metadata,
    success_url: `${base}/s/${encodeURIComponent(opts.slug)}/pagamento?session_id={CHECKOUT_SESSION_ID}&a=${appointmentId}`,
    cancel_url: `${base}/s/${encodeURIComponent(opts.slug)}/pagamento?annullato=1&a=${appointmentId}`,
  }, { stripeAccount: String(a.stripe_account_id), idempotencyKey: `alpha-prenota-checkout:${appointmentId}` });
  await db.execute(sql`update appointments set stripe_checkout_session_id=${session.id} where id=${appointmentId} and stripe_checkout_session_id is null`);
  if (!session.url) throw new DomainError("Stripe non ha restituito la pagina di pagamento.");
  return session.url;
}

/** Libera lo slot (appuntamento annullato) se il pagamento è ancora in attesa. Idempotente. */
export async function releaseHold(appointmentId: string, reason: string) {
  await ensureOnlinePaymentSchema();
  return db.transaction(async tx => {
    const a = await appointmentRow(tx, sql`a.id=${appointmentId}`, true);
    if (!a || a.online_payment_status !== "PENDING") return false;
    await tx.execute(sql`update appointments set status=${a.status === "BOOKED" || a.status === "CONFIRMED" ? "CANCELLED" : a.status}, online_payment_status='EXPIRED', online_hold_expires_at=null,
      version=version+1, updated_at=now() where id=${appointmentId}`);
    await reverseAppointmentRedemption(tx, String(a.business_id), appointmentId, String(a.customer_relation_id));
    await tx.execute(sql`insert into appointment_events(appointment_id,business_id,type,from_status,to_status,note) values(${appointmentId},${a.business_id},'STATUS_CHANGED',${a.status},'CANCELLED',${`Pagamento online non completato: ${reason}`})`);
    return true;
  });
}

function sessionAppointmentId(session: Stripe.Checkout.Session) {
  const id = session.metadata?.alpha_appointment ?? session.client_reference_id;
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

/**
 * Conferma da una sessione Checkout letta da Stripe (webhook firmato o rilettura server). Verifica importo, valuta,
 * account, commissione del PaymentIntent. Idempotente: un secondo arrivo non registra un secondo incasso.
 */
export async function confirmCheckoutSession(session: Stripe.Checkout.Session, accountId: string): Promise<"confirmed" | "duplicate" | "late_refunded" | "ignored"> {
  await ensureOnlinePaymentSchema();
  const appointmentId = sessionAppointmentId(session);
  if (!appointmentId || session.payment_status !== "paid") return "ignored";
  const stripe = getStripe();
  if (!stripe) throw new Error("Stripe non configurato.");
  const current = await appointmentRow(db, sql`a.id=${appointmentId}`);
  if (!current) return "ignored";
  if (current.stripe_account_id !== accountId || (current.stripe_checkout_session_id && current.stripe_checkout_session_id !== session.id)
    || session.amount_total !== Number(current.online_amount_cents) || session.currency !== "eur") throw new Error("Sessione Stripe non corrispondente alla prenotazione.");
  const intentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!intentId) throw new Error("PaymentIntent mancante.");
  const intent = await stripe.paymentIntents.retrieve(intentId, {}, { stripeAccount: accountId });
  if (intent.amount_received !== Number(current.online_amount_cents) || intent.currency !== "eur" || (intent.application_fee_amount ?? 0) !== Number(current.online_fee_cents)
    || intent.metadata?.alpha_appointment !== appointmentId) throw new Error("Pagamento Stripe non corrispondente alla prenotazione.");
  const chargeId = typeof intent.latest_charge === "string" ? intent.latest_charge : intent.latest_charge?.id ?? null;

  const outcome = await db.transaction(async tx => {
    const a = await appointmentRow(tx, sql`a.id=${appointmentId}`, true);
    if (!a) return "ignored" as const;
    if (["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(String(a.online_payment_status))) return "duplicate" as const;
    const amount = Number(a.online_amount_cents);
    await tx.execute(sql`update appointments set stripe_checkout_session_id=${session.id}, stripe_payment_intent_id=${intentId}, stripe_charge_id=${chargeId}, online_hold_expires_at=null where id=${appointmentId}`);
    if (a.online_payment_status !== "PENDING" || !["BOOKED", "CONFIRMED"].includes(String(a.status))) {
      // Pagamento arrivato dopo il rilascio dello slot: nessuna prenotazione riattivata, rimborso completo (gestito dopo il commit).
      await tx.execute(sql`update appointments set online_payment_status='PAID', online_paid_cents=${amount} where id=${appointmentId}`);
      return "late_refunded" as const;
    }
    const paid = cents(a.amount_paid) + amount;
    await tx.execute(sql`insert into appointment_payments(business_id,appointment_id,amount,method,note) values(${a.business_id},${appointmentId},${(amount / 100).toFixed(2)},'ONLINE',${`Stripe ${intentId}`})`);
    await tx.execute(sql`update appointments set online_payment_status='PAID', online_paid_cents=${amount}, amount_paid=${(paid / 100).toFixed(2)},
      payment_status=${paymentStatusFor(String(a.status), cents(a.total), paid)}, version=version+1, updated_at=now() where id=${appointmentId}`);
    await tx.execute(sql`insert into appointment_events(appointment_id,business_id,type,note) values(${appointmentId},${a.business_id},'PAYMENT_RECORDED',${`Pagamento online € ${(amount / 100).toFixed(2)} (${a.online_payment_kind === "FULL" ? "intero" : "acconto"})`})`);
    return "confirmed" as const;
  });
  if (outcome === "late_refunded") {
    await refundOnline(appointmentId, { mode: "full", reason: "Pagamento arrivato dopo la scadenza della prenotazione" }).catch(error => console.error("Late refund", error instanceof Error ? error.message : error));
  }
  if (outcome === "confirmed") await notifyConfirmed(appointmentId).catch(error => console.error("Online booking notify", error instanceof Error ? error.message : error));
  return outcome;
}

async function notifyConfirmed(appointmentId: string) {
  const [r] = (await db.execute(sql`select a.business_id, a.staff_id, a.service_name, a.starts_at, a.timezone, a.online_paid_cents, c.name as customer_name, c.email, b.name as business_name, b.address, b.phone
    from appointments a join customer_relations c on c.id=a.customer_relation_id join businesses b on b.id=a.business_id where a.id=${appointmentId}`)).rows as Row[];
  if (!r) return;
  const startsAt = new Date(r.starts_at as string);
  if (r.email) await sendBookingConfirmation({ businessId: String(r.business_id), email: String(r.email), businessName: String(r.business_name), serviceName: String(r.service_name), startsAt, timezone: String(r.timezone), address: r.address as string | null, phone: r.phone as string | null }).catch(() => {});
  await notifyBusinessTeam({ businessId: String(r.business_id), staffId: String(r.staff_id), title: "Nuova prenotazione pagata online", body: `${r.customer_name} · ${r.service_name} · € ${(Number(r.online_paid_cents) / 100).toFixed(2)} pagati`, url: `/app/lavoro/appuntamenti/${appointmentId}` });
}

/** Rilettura della sessione (pagina di ritorno e controllo periodico): solo letture Stripe, poi lo stesso gestore del webhook. */
export async function reconcileAppointment(appointmentId: string): Promise<string> {
  await ensureOnlinePaymentSchema();
  const stripe = getStripe();
  const a = await appointmentRow(db, sql`a.id=${appointmentId}`);
  if (!a) return "missing";
  if (a.online_payment_status !== "PENDING") return String(a.online_payment_status ?? "NONE");
  if (!stripe || !a.stripe_checkout_session_id || !a.stripe_account_id) return "PENDING";
  const session = await stripe.checkout.sessions.retrieve(String(a.stripe_checkout_session_id), {}, { stripeAccount: String(a.stripe_account_id) });
  if (session.status === "complete" && session.payment_status === "paid") await confirmCheckoutSession(session, String(a.stripe_account_id));
  else if (session.status === "expired") await releaseHold(appointmentId, "sessione scaduta");
  const after = await appointmentRow(db, sql`a.id=${appointmentId}`);
  return String(after?.online_payment_status ?? "NONE");
}

/**
 * Chiude un'attesa di pagamento: rilegge la sessione (potrebbe essere stata pagata), altrimenti la fa scadere su
 * Stripe (nessun pagamento tardivo possibile) e libera lo slot. Senza Stripe configurato libera direttamente.
 */
export async function settleHold(appointmentId: string, reason: string) {
  const [row] = (await db.execute(sql`select stripe_checkout_session_id, stripe_account_id from appointments where id=${appointmentId} and online_payment_status='PENDING'`)).rows as Row[];
  if (!row) return "not_pending";
  const stripe = getStripe();
  if (stripe && row.stripe_checkout_session_id && row.stripe_account_id) {
    const options = { stripeAccount: String(row.stripe_account_id) };
    let session = await stripe.checkout.sessions.retrieve(String(row.stripe_checkout_session_id), {}, options);
    if (session.status === "open") session = await stripe.checkout.sessions.expire(session.id, {}, options).catch(() => stripe.checkout.sessions.retrieve(session.id, {}, options));
    if (session.status === "complete" && session.payment_status === "paid") return confirmCheckoutSession(session, String(row.stripe_account_id));
    if (session.status === "open") return "open";
  }
  return (await releaseHold(appointmentId, reason)) ? "released" : "not_pending";
}

/** Prenotazioni in attesa con blocco scaduto (controllo periodico). */
export async function releaseExpiredHolds(limit = 25) {
  await ensureOnlinePaymentSchema();
  const rows = (await db.execute(sql`select id from appointments where online_payment_status='PENDING' and online_hold_expires_at < now() order by online_hold_expires_at limit ${limit}`)).rows as Row[];
  let released = 0;
  for (const row of rows) {
    try {
      if (await settleHold(String(row.id), "tempo scaduto") === "released") released++;
    } catch (error) {
      console.error("Online payment hold", row.id, error instanceof Error ? error.message : error);
    }
  }
  return released;
}

/**
 * Rimborso dall'account del salone. `policy`: secondo la regola del salone (ore di preavviso); `full`: tutto il residuo;
 * `amountCents`: importo manuale. La commissione Alpha viene restituita in proporzione da `applyChargeRefund`.
 */
export async function refundOnline(appointmentId: string, input: { mode: "policy" | "full"; reason: string } | { amountCents: number; reason: string }) {
  await ensureOnlinePaymentSchema();
  const stripe = getStripe();
  if (!stripe) throw new DomainError("Pagamenti online non configurati.");
  const a = await appointmentRow(db, sql`a.id=${appointmentId}`);
  if (!a || !a.stripe_payment_intent_id || !a.stripe_account_id) throw new DomainError("Nessun pagamento online da rimborsare.");
  const paid = Number(a.online_paid_cents), refunded = Number(a.online_refunded_cents);
  let amount: number;
  if ("amountCents" in input) amount = input.amountCents;
  else if (input.mode === "full") amount = paid - refunded;
  else {
    const settings = await loadOnlinePaymentSettings(String(a.business_id));
    amount = policyRefundCents({ paidCents: paid, alreadyRefundedCents: refunded, startsAt: new Date(a.starts_at as string), now: new Date(), hours: settings.refundHours });
  }
  if (!Number.isInteger(amount) || amount < 0 || amount > paid - refunded) throw new DomainError(`Importo non valido: rimborsabili € ${((paid - refunded) / 100).toFixed(2)}.`);
  if (amount === 0) return { refundedCents: 0 };
  const options = { stripeAccount: String(a.stripe_account_id), idempotencyKey: `alpha-prenota-refund:${appointmentId}:${refunded}:${amount}` };
  try {
    await stripe.refunds.create({ payment_intent: String(a.stripe_payment_intent_id), amount, reason: "requested_by_customer", metadata: { alpha_appointment: appointmentId, note: input.reason.slice(0, 400) } }, options);
  } catch (error) {
    await db.execute(sql`update appointments set online_refund_error=${error instanceof Error ? error.message.slice(0, 300) : "errore"} where id=${appointmentId}`);
    throw new DomainError("Rimborso Stripe non riuscito: riprova o rimborsa dalla dashboard Stripe.");
  }
  const intent = await stripe.paymentIntents.retrieve(String(a.stripe_payment_intent_id), { expand: ["latest_charge"] }, { stripeAccount: String(a.stripe_account_id) });
  const charge = intent.latest_charge && typeof intent.latest_charge !== "string" ? intent.latest_charge : null;
  if (charge) await applyChargeRefund(charge, String(a.stripe_account_id));
  return { refundedCents: amount };
}

/**
 * Registra un rimborso (anche fatto dalla dashboard Stripe) e restituisce la quota Alpha in proporzione,
 * come AlphaMenu record_refund: controlla quanto già restituito e usa una chiave di idempotenza.
 */
export async function applyChargeRefund(charge: Stripe.Charge, accountId: string) {
  await ensureOnlinePaymentSchema();
  const intentId = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
  if (!intentId) return "ignored";
  const a = await appointmentRow(db, sql`a.stripe_payment_intent_id=${intentId} and a.stripe_account_id=${accountId}`);
  if (!a) {
    if (charge.metadata?.alpha_appointment) throw new Error("Rimborso in attesa della conferma del pagamento: riprovare.");
    return "ignored";
  }
  const paid = Number(a.online_paid_cents), refunded = charge.amount_refunded;
  if (charge.currency !== "eur" || charge.amount !== paid || !Number.isInteger(refunded) || refunded < 0 || refunded > paid) throw new Error("Rimborso Stripe non corrispondente al pagamento.");
  const stripe = getStripe();
  const target = feeRefundTarget(Number(a.online_fee_cents), refunded, paid);
  const feeId = typeof charge.application_fee === "string" ? charge.application_fee : charge.application_fee?.id;
  if (target > 0 && stripe) {
    if (!feeId) throw new Error("Commissione Alpha del rimborso da verificare.");
    const fee = await stripe.applicationFees.retrieve(feeId);
    const feeAccount = typeof fee.account === "string" ? fee.account : fee.account.id;
    if (feeAccount !== accountId || fee.amount !== Number(a.online_fee_cents)) throw new Error("Commissione Stripe non corrispondente al salone.");
    const difference = target - fee.amount_refunded;
    if (difference > 0) await stripe.applicationFees.createRefund(feeId, { amount: difference }, { idempotencyKey: `alpha-prenota-fee-refund:${charge.id}:${refunded}` });
  }
  await db.transaction(async tx => {
    const row = await appointmentRow(tx, sql`a.id=${a.id}`, true);
    if (!row) return;
    const delta = refunded - Number(row.online_refunded_cents);
    if (delta <= 0) return;
    const amountPaid = Math.max(0, cents(row.amount_paid) - delta);
    await tx.execute(sql`insert into appointment_payments(business_id,appointment_id,amount,method,note) values(${row.business_id},${row.id},${(-delta / 100).toFixed(2)},'ONLINE','Rimborso pagamento online')`);
    await tx.execute(sql`update appointments set online_refunded_cents=${refunded}, online_payment_status=${refunded >= paid ? "REFUNDED" : "PARTIALLY_REFUNDED"}, online_refund_error=null,
      amount_paid=${(amountPaid / 100).toFixed(2)}, payment_status=${paymentStatusFor(String(row.status), cents(row.total), amountPaid)}, version=version+1, updated_at=now() where id=${row.id}`);
    await tx.execute(sql`insert into appointment_events(appointment_id,business_id,type,note) values(${row.id},${row.business_id},'PAYMENT_REVERSED',${`Rimborso online € ${(delta / 100).toFixed(2)}`})`);
    // Scontrino acconto già emesso → annullo da fare sul registratore (non blocca il rimborso, già avvenuto su Stripe).
    await onOnlineRefund(tx, String(row.id));
  });
  return "processed";
}

/** Dopo un annullamento (cliente o salone): rimborso secondo la politica. Non blocca l'annullamento in caso di errore. */
export async function refundAfterCancellation(appointmentId: string) {
  if (!connectConfigured()) return null;
  await ensureOnlinePaymentSchema();
  const [row] = (await db.execute(sql`select online_payment_status, online_paid_cents, online_refunded_cents from appointments where id=${appointmentId}`)).rows as Row[];
  if (!row) return null;
  if (row.online_payment_status === "PENDING") { await releaseHold(appointmentId, "prenotazione annullata"); return null; }
  if (!["PAID", "PARTIALLY_REFUNDED"].includes(String(row.online_payment_status))) return null;
  try {
    return await refundOnline(appointmentId, { mode: "policy", reason: "Annullamento prenotazione" });
  } catch (error) {
    console.error("Refund after cancellation", appointmentId, error instanceof Error ? error.message : error);
    return null;
  }
}
