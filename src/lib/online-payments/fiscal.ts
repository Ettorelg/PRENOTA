import { sql } from "drizzle-orm";
import { DomainError, type Tx } from "@/modules/shared/application/actor";

/**
 * Trattamento fiscale dei pagamenti online (decisione del commercialista, 2026-12-19; vedi docs/PAGAMENTI_ONLINE.md):
 * il pagamento online è un ACCONTO (o pagamento completo) e il documento commerciale per l'importo pagato online si emette
 * alla prima occasione dopo il pagamento, dalla postazione (pagamento elettronico).
 *
 * Exactly-once: prima di emettere la postazione prende in carico il pagamento (`online.fiscal.claim`); la presa in carico
 * non scade da sola (un'emissione interrotta non deve permettere a un'altra postazione di emettere un secondo scontrino):
 * si chiude con l'esito (`fiscal.receipt` kind ACCONTO) o con il rilascio esplicito (`online.fiscal.release`, solo admin).
 *
 * Colonne su appointments (aggiunte in schema.ts):
 * - online_fiscalized_at: parte online già documentata (con lo scontrino acconto o, in ripiego, con lo scontrino in cassa)
 * - online_fiscal_mode: ACCONTO | CASSA; online_fiscal_doc / _doc_date / _cents / _outcome: documento dell'acconto
 * - online_fiscal_claim_device / _claimed_at: presa in carico per l'emissione
 * - online_void_needed_at / online_void_doc / _doc_date / _cents / online_void_done_at: annullo da fare dopo un rimborso
 */

type Row = Record<string, unknown>;
const netCents = (r: Row) => Math.max(0, Number(r.online_paid_cents ?? 0) - Number(r.online_refunded_cents ?? 0));
const counted = (r: Row) => r.online_payment_status === "PAID" || r.online_payment_status === "PARTIALLY_REFUNDED";

export const ONLINE_FISCAL_DDL = [
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_fiscal_mode text`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_fiscal_doc text`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_fiscal_doc_date text`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_fiscal_cents integer`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_fiscal_outcome text`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_fiscal_claim_device uuid`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_fiscal_claimed_at timestamptz`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_void_needed_at timestamptz`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_void_doc text`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_void_doc_date text`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_void_cents integer`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_void_done_at timestamptz`,
  `CREATE INDEX IF NOT EXISTS appointments_online_to_fiscalize_idx ON appointments(business_id) WHERE online_fiscalized_at IS NULL AND online_paid_cents > 0`,
] as const;

const DESCRIPTION = sql`(case when a.online_paid_cents - a.online_refunded_cents >= round((a.price::numeric + coalesce((select sum(x.price::numeric) from appointment_additional_services x where x.appointment_id=a.id),0)) * 100) then 'Pagamento prenotazione ' else 'Acconto prenotazione ' end)
  || coalesce(a.service_name, 'servizio') || ' del ' || to_char(a.starts_at at time zone coalesce(b.timezone, 'Europe/Rome'), 'DD/MM/YYYY')`;
/** Riga breve per il registratore (larghezza limitata): tipo + data + servizio, es. "Acconto 24/12/26 Piega". */
const RECEIPT_TEXT = sql`(case when a.online_paid_cents - a.online_refunded_cents >= round((a.price::numeric + coalesce((select sum(x.price::numeric) from appointment_additional_services x where x.appointment_id=a.id),0)) * 100) then 'Pagamento ' else 'Acconto ' end)
  || to_char(a.starts_at at time zone coalesce(b.timezone, 'Europe/Rome'), 'DD/MM/YY') || ' ' || coalesce(a.service_name, 'servizio')`;

/** Pagamenti online confermati non ancora documentati (istantanea v12 `onlineAcconti`), di qualsiasi data e stato appuntamento. */
export async function accontiToFiscalize(runner: Pick<Tx, "execute">, businessId: string) {
  const rows = (await runner.execute(sql`select a.id, a.customer_relation_id, c.name as customer_name, a.service_name, a.starts_at, a.status, a.online_payment_status, a.online_paid_cents, a.online_refunded_cents,
      a.online_fiscal_claim_device, a.online_fiscal_claimed_at, d.name as claim_device_name, ${DESCRIPTION} as description, ${RECEIPT_TEXT} as receipt_text,
      (select max(p.created_at) from appointment_payments p where p.appointment_id=a.id and p.method='ONLINE' and p.amount::numeric > 0) as paid_at
    from appointments a join businesses b on b.id=a.business_id left join customer_relations c on c.id=a.customer_relation_id
    left join station_devices d on d.id=a.online_fiscal_claim_device
    where a.business_id=${businessId} and a.online_fiscalized_at is null and a.online_payment_status in ('PAID','PARTIALLY_REFUNDED')
      and a.online_paid_cents > a.online_refunded_cents
    order by a.starts_at limit 500`)).rows as Row[];
  return rows.map(r => ({
    appointmentId: String(r.id), customerId: r.customer_relation_id ?? null, customerName: r.customer_name ?? null, serviceName: r.service_name ?? null,
    startsAt: r.starts_at instanceof Date ? r.starts_at.toISOString() : r.starts_at, appointmentStatus: r.status,
    amount: (netCents(r) / 100).toFixed(2), description: String(r.description), receiptText: String(r.receipt_text),
    paidAt: r.paid_at instanceof Date ? r.paid_at.toISOString() : r.paid_at ?? null,
    claimedBy: r.online_fiscal_claim_device ?? null, claimedByName: r.claim_device_name ?? null,
    claimedAt: r.online_fiscal_claimed_at instanceof Date ? r.online_fiscal_claimed_at.toISOString() : r.online_fiscal_claimed_at ?? null,
  }));
}

/** Annulli da fare (istantanea v12 `onlineVoidTasks`): scontrino acconto emesso e poi rimborsato in tutto o in parte. */
export async function onlineVoidTasks(runner: Pick<Tx, "execute">, businessId: string) {
  const rows = (await runner.execute(sql`select a.id, c.name as customer_name, a.service_name, a.starts_at, a.online_void_needed_at, a.online_void_doc, a.online_void_doc_date, a.online_void_cents,
      a.online_paid_cents, a.online_refunded_cents
    from appointments a left join customer_relations c on c.id=a.customer_relation_id
    where a.business_id=${businessId} and a.online_void_needed_at is not null and a.online_void_done_at is null order by a.online_void_needed_at limit 200`)).rows as Row[];
  return rows.map(r => ({
    appointmentId: String(r.id), customerName: r.customer_name ?? null, serviceName: r.service_name ?? null,
    startsAt: r.starts_at instanceof Date ? r.starts_at.toISOString() : r.starts_at,
    neededAt: r.online_void_needed_at instanceof Date ? r.online_void_needed_at.toISOString() : r.online_void_needed_at,
    document: r.online_void_doc ?? null, documentDate: r.online_void_doc_date ?? null,
    amount: (Number(r.online_void_cents ?? 0) / 100).toFixed(2),
    // importo trattenuto (non rimborsato): dopo l'annullo torna tra gli acconti da scontrinare
    retained: (Math.max(0, Number(r.online_paid_cents ?? 0) - Number(r.online_refunded_cents ?? 0)) / 100).toFixed(2),
  }));
}

async function lockedRow(tx: Pick<Tx, "execute">, businessId: string, appointmentId: string) {
  const [row] = (await tx.execute(sql`select * from appointments where id=${appointmentId} and business_id=${businessId} for update`)).rows as Row[];
  if (!row) throw new DomainError("Appuntamento non trovato.");
  return row;
}

/**
 * Presa in carico per l'emissione dello scontrino acconto. Riuscita solo se la parte online non è documentata e nessun'altra
 * postazione l'ha già presa in carico. La stessa postazione può riprenderla (idempotente, es. dopo un riavvio senza invio).
 */
export async function claimAcconto(tx: Pick<Tx, "execute">, businessId: string, deviceId: string, appointmentId: string) {
  const row = await lockedRow(tx, businessId, appointmentId);
  if (!counted(row) || netCents(row) <= 0) throw new DomainError("Nessun pagamento online da scontrinare.");
  if (row.online_fiscalized_at) throw new DomainError("Pagamento online già scontrinato.");
  if (row.online_fiscal_claim_device && String(row.online_fiscal_claim_device) !== deviceId) throw new DomainError("Scontrino dell'acconto in emissione su un'altra postazione.");
  await tx.execute(sql`update appointments set online_fiscal_claim_device=${deviceId}, online_fiscal_claimed_at=coalesce(online_fiscal_claimed_at, now()) where id=${appointmentId}`);
  const [d] = (await tx.execute(sql`select ${DESCRIPTION} as description, ${RECEIPT_TEXT} as receipt_text from appointments a join businesses b on b.id=a.business_id where a.id=${appointmentId}`)).rows as Row[];
  return { appointmentId, claimed: true, amount: (netCents(row) / 100).toFixed(2), description: String(d?.description ?? "Acconto prenotazione"), receiptText: String(d?.receipt_text ?? "Acconto") };
}

/** Rilascio esplicito della presa in carico (solo admin): da usare dopo aver verificato sul registratore che nulla è stato emesso. */
export async function releaseAcconto(tx: Pick<Tx, "execute">, businessId: string, appointmentId: string) {
  const row = await lockedRow(tx, businessId, appointmentId);
  if (row.online_fiscalized_at) throw new DomainError("Pagamento online già scontrinato.");
  await tx.execute(sql`update appointments set online_fiscal_claim_device=null, online_fiscal_claimed_at=null where id=${appointmentId}`);
  return { appointmentId, released: true };
}

/**
 * Esito dello scontrino acconto (fiscal.receipt kind ACCONTO). EMITTED/UNCERTAIN = documentato (un esito incerto non si
 * ripete mai: va verificato sul registratore); FAILED = non emesso, presa in carico rilasciata, torna da scontrinare.
 * Se nel frattempo è arrivato un rimborso (importo dello scontrino > netto attuale) si apre subito un annullo da fare.
 */
export async function recordAccontoReceipt(tx: Pick<Tx, "execute">, businessId: string, deviceId: string,
  data: { appointmentId: string; amount: number; outcome: "EMITTED" | "UNCERTAIN" | "FAILED"; documentNumber?: string | null; documentDate?: string | null }) {
  const row = await lockedRow(tx, businessId, data.appointmentId);
  const claimer = row.online_fiscal_claim_device ? String(row.online_fiscal_claim_device) : null;
  if (data.outcome === "FAILED") {
    if (!row.online_fiscalized_at && (claimer === null || claimer === deviceId)) await tx.execute(sql`update appointments set online_fiscal_claim_device=null, online_fiscal_claimed_at=null where id=${data.appointmentId}`);
    return;
  }
  const amountCents = Math.round(data.amount * 100);
  if (row.online_fiscalized_at) {
    // Non dovrebbe accadere (presa in carico): un secondo documento per la stessa parte online va annullato.
    if (!row.online_void_needed_at || row.online_void_done_at) await tx.execute(sql`update appointments set online_void_needed_at=now(), online_void_done_at=null, online_void_doc=${data.documentNumber ?? null}, online_void_doc_date=${data.documentDate ?? null}, online_void_cents=${amountCents} where id=${data.appointmentId}`);
    return;
  }
  await tx.execute(sql`update appointments set online_fiscalized_at=now(), online_fiscal_mode='ACCONTO', online_fiscal_doc=${data.documentNumber ?? null}, online_fiscal_doc_date=${data.documentDate ?? null},
    online_fiscal_cents=${amountCents}, online_fiscal_outcome=${data.outcome}, online_fiscal_claim_device=null, online_fiscal_claimed_at=null where id=${data.appointmentId}`);
  if (amountCents > netCents(row)) await openVoidTask(tx, data.appointmentId);
}

/** Scontrino in cassa che include la parte online come pagamento elettronico (ripiego, v9). */
export async function recordCassaInclusion(tx: Pick<Tx, "execute">, businessId: string, appointmentId: string, outcome: "EMITTED" | "UNCERTAIN" | "FAILED") {
  if (outcome === "FAILED") {
    await tx.execute(sql`update appointments set online_fiscalized_at=null, online_fiscal_mode=null where id=${appointmentId} and business_id=${businessId} and online_fiscal_mode is distinct from 'ACCONTO'`);
    return;
  }
  await tx.execute(sql`update appointments set online_fiscalized_at=coalesce(online_fiscalized_at, now()), online_fiscal_mode=coalesce(online_fiscal_mode, 'CASSA'),
    online_fiscal_claim_device=null, online_fiscal_claimed_at=null where id=${appointmentId} and business_id=${businessId}`);
}

async function openVoidTask(tx: Pick<Tx, "execute">, appointmentId: string) {
  await tx.execute(sql`update appointments set online_void_needed_at=now(), online_void_done_at=null, online_void_doc=online_fiscal_doc, online_void_doc_date=online_fiscal_doc_date,
    online_void_cents=online_fiscal_cents where id=${appointmentId} and online_fiscal_mode='ACCONTO' and online_fiscalized_at is not null and (online_void_needed_at is null or online_void_done_at is not null)`);
}

/**
 * Dopo un rimborso (nella transazione che lo registra): se lo scontrino acconto è già stato emesso va annullato sul registratore
 * (annullo da fare); se non è ancora emesso non serve nulla, l'importo da scontrinare scende al netto (o sparisce se 0).
 * Lo scontrino in cassa (ripiego, modalità CASSA) comprende anche il servizio: il reso resta manuale come prima.
 */
export async function onOnlineRefund(tx: Pick<Tx, "execute">, appointmentId: string) {
  await openVoidTask(tx, appointmentId);
}

/**
 * Annullo dello scontrino acconto eseguito (automatico sul Dado o fatto a mano sul registratore). Se resta un importo trattenuto
 * (rimborso parziale) la parte online torna da scontrinare per quell'importo: la postazione emette un nuovo scontrino acconto.
 */
export async function resolveVoidTask(tx: Pick<Tx, "execute">, businessId: string, appointmentId: string, voidDocument?: string | null) {
  const row = await lockedRow(tx, businessId, appointmentId);
  if (!row.online_void_needed_at || row.online_void_done_at) return { appointmentId, resolved: false };
  const reissue = counted(row) && netCents(row) > 0 && row.online_void_doc === row.online_fiscal_doc;
  await tx.execute(sql`update appointments set online_void_done_at=now() where id=${appointmentId}`);
  if (row.online_void_doc === row.online_fiscal_doc) await tx.execute(sql`update appointments set online_fiscalized_at=null, online_fiscal_mode=null, online_fiscal_doc=null, online_fiscal_doc_date=null,
    online_fiscal_cents=null, online_fiscal_outcome=null where id=${appointmentId}`);
  await tx.execute(sql`insert into appointment_events(appointment_id,business_id,type,note) values(${appointmentId},${businessId},'NOTE_ADDED',${`Annullo scontrino acconto ${row.online_void_doc ?? ""}${voidDocument ? ` (annullo ${voidDocument})` : ""}${reissue ? ": da riemettere per l'importo trattenuto" : ""}`})`);
  return { appointmentId, resolved: true, reissue };
}
