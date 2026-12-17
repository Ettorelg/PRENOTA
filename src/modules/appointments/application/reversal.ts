import { sql } from "drizzle-orm";
import { ensureCustomerExtrasSchema } from "@/lib/ensure-customer-extras-schema";
import { ensurePaymentSchema } from "@/lib/ensure-payment-schema";
import { ensureStationSchema } from "@/lib/stations/schema";
import { actorNote, DomainError, runUnit, type ActorContext, type Tx, type UnitOptions } from "@/modules/shared/application/actor";
import { reversalOutcome } from "../domain/reversal";
import { lockAppointment } from "./status";

type Row = Record<string, unknown>;
const rows = async (tx: Tx, query: ReturnType<typeof sql>) => (await tx.execute(query)).rows as Row[];

export const REAL_MONEY_METHODS = ["CASH", "CARD", "TRANSFER", "OTHER"] as const;

/**
 * Storno di un incasso: riga negativa collegata (reversal_of) e originale marcato reversed_at; aggiorna pagato e stato.
 * PACKAGE → restituisce la seduta al pacchetto; GIFT_CARD/PREPAID → riaccredita il saldo della carta (movimento REFUND).
 * Fiscale: se per l'appuntamento risulta uno scontrino emesso e l'incasso è in denaro, serve un documento di
 * annullo/reso sul registratore (non inviato da qui): l'esito lo segnala con `fiscalAction`.
 */
export async function reversePayment(actor: ActorContext, input: { paymentId: string; reason: string; reversalId?: string }, options?: UnitOptions) {
  const reason = input.reason.trim();
  if (reason.length < 3) throw new DomainError("Indica il motivo dello storno.");
  if (!options?.tx) await Promise.all([ensurePaymentSchema(), ensureCustomerExtrasSchema(), ensureStationSchema()]);
  return runUnit(options, async tx => {
    const [original] = await rows(tx, sql`select id, appointment_id, amount, method, reversal_of, reversed_at from appointment_payments where id=${input.paymentId} and business_id=${actor.businessId} for update`);
    if (!original) throw new DomainError("Incasso non trovato.");
    if (original.reversal_of) throw new DomainError("Uno storno non può essere stornato.");
    if (original.reversed_at) throw new DomainError("Incasso già stornato.");
    const amount = Number(original.amount);
    if (!(amount > 0)) throw new DomainError("Incasso non stornabile.");
    const appointment = await lockAppointment(tx, actor.businessId, String(original.appointment_id), "Prenotazione non disponibile.");
    if (actor.staffRestrictionId && appointment.staffId !== actor.staffRestrictionId) throw new DomainError("Puoi stornare solo gli incassi dei tuoi appuntamenti.");
    const method = String(original.method);
    const reversalId = input.reversalId ?? crypto.randomUUID();
    let restored: { packageId?: string; sessionsUsed?: number; cardId?: string; balance?: string } = {};

    if (method === "PACKAGE") {
      const [usage] = await rows(tx, sql`select pu.id, pu.package_id from package_usages pu join customer_packages cp on cp.id=pu.package_id where pu.appointment_id=${appointment.id} and cp.business_id=${actor.businessId} for update of cp`);
      if (usage) {
        const [pkg] = await rows(tx, sql`update customer_packages set sessions_used=greatest(0, sessions_used-1) where id=${usage.package_id} returning id, sessions_used`);
        await tx.execute(sql`delete from package_usages where id=${usage.id}`);
        restored = { packageId: String(pkg.id), sessionsUsed: Number(pkg.sessions_used) };
      }
    } else if (method === "GIFT_CARD" || method === "PREPAID") {
      const [movement] = await rows(tx, sql`select m.id, m.card_id from gift_card_movements m join gift_cards c on c.id=m.card_id
        where m.appointment_id=${appointment.id} and m.kind='REDEEM' and m.amount=${(-amount).toFixed(2)} and c.business_id=${actor.businessId}
          and not exists (select 1 from gift_card_movements r where r.reversal_of=m.id)
        order by m.created_at desc limit 1 for update of c`);
      if (movement) {
        const [card] = await rows(tx, sql`update gift_cards set balance=balance+${amount.toFixed(2)}, updated_at=now() where id=${movement.card_id} returning id, balance`);
        await tx.execute(sql`insert into gift_card_movements(business_id,card_id,amount,kind,appointment_id,note,reversal_of) values(${actor.businessId},${movement.card_id},${amount.toFixed(2)},'REFUND',${appointment.id},${reason},${movement.id})`);
        restored = { cardId: String(card.id), balance: Number(card.balance).toFixed(2) };
      }
    }

    await tx.execute(sql`insert into appointment_payments(id,business_id,appointment_id,amount,method,note,actor_id,reversal_of,reversal_reason)
      values(${reversalId},${actor.businessId},${appointment.id},${(-amount).toFixed(2)},${method},${`Storno: ${reason}${actor.actorUserId ? "" : ` · ${actor.actorLabel}`}`},${actor.actorUserId ?? null},${original.id},${reason})`);
    await tx.execute(sql`update appointment_payments set reversed_at=now(), reversal_reason=${reason} where id=${original.id}`);
    const outcome = reversalOutcome({ status: appointment.status, amountPaid: Number(appointment.amountPaid ?? 0), amount });
    await tx.execute(sql`update appointments set amount_paid=${outcome.amountPaid.toFixed(2)}, payment_status=${outcome.paymentStatus}, paid_at=null, version=version+1, updated_at=now() where id=${appointment.id}`);
    await tx.execute(sql`insert into appointment_events(appointment_id,business_id,type,actor_id,note) values(${appointment.id},${actor.businessId},'PAYMENT_REVERSED',${actor.actorUserId ?? null},${actorNote(actor, `Storno € ${amount.toFixed(2)} · ${method} · ${reason}`) ?? null})`);

    const realMoney = (REAL_MONEY_METHODS as readonly string[]).includes(method);
    const [receipt] = realMoney ? await rows(tx, sql`select 1 from fiscal_receipts where appointment_id=${appointment.id} and business_id=${actor.businessId} and outcome in ('EMITTED','UNCERTAIN') limit 1`): [];
    return {
      reversalId, paymentId: String(original.id), amount: amount.toFixed(2), method,
      amountPaid: outcome.amountPaid.toFixed(2), paymentStatus: outcome.paymentStatus, ...restored,
      refundToCustomer: realMoney ? amount.toFixed(2) : "0.00",
      fiscalAction: receipt ? "ANNULLO_O_RESO_SUL_REGISTRATORE" as const : null,
    };
  });
}

/** Storico incassi/storni di un appuntamento (sola lettura, dashboard e postazione). */
export async function paymentHistory(tx: Pick<Tx, "execute">, businessId: string, appointmentId: string) {
  const list = await tx.execute(sql`select id, amount, method, note, paid_at, reversal_of, reversed_at, reversal_reason from appointment_payments where business_id=${businessId} and appointment_id=${appointmentId} order by paid_at, created_at`);
  return (list.rows as Row[]).map(p => ({ id: String(p.id), amount: Number(p.amount).toFixed(2), method: String(p.method), note: p.note ? String(p.note) : null, paidAt: new Date(String(p.paid_at)).toISOString(), reversalOf: p.reversal_of ? String(p.reversal_of) : null, reversedAt: p.reversed_at ? new Date(String(p.reversed_at)).toISOString() : null, reason: p.reversal_reason ? String(p.reversal_reason) : null }));
}
