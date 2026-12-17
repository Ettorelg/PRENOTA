import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { ensureCustomerExtrasSchema } from "@/lib/ensure-customer-extras-schema";
import { lockAppointment, recordAppointmentPayment } from "@/modules/appointments/application/status";
import { DomainError, runUnit, type ActorContext, type Tx, type UnitOptions } from "@/modules/shared/application/actor";
import { addDays, balanceAfter, giftCardCode, normalizeCode, packageCoverage, packageUsableError, pickPackage, sessionValue, VOUCHER_METHODS, voucherPaymentError, type VoucherKind } from "../domain/rules";

type Row = Record<string, unknown>;
const rows = async (tx: Tx, query: ReturnType<typeof sql>) => (await tx.execute(query)).rows as Row[];
const money = (value: unknown) => Number(value ?? 0).toFixed(2);
const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : value ? new Date(String(value)).toISOString() : null);
export type SaleMethod = "CASH" | "CARD" | "TRANSFER" | "OTHER";

async function settings(tx: Tx, businessId: string) {
  const [row] = await rows(tx, sql`select package_receipt_at_sale from wallet_settings where business_id=${businessId}`);
  return { packageReceiptAtSale: row ? Boolean(row.package_receipt_at_sale) : true };
}

export async function saveWalletSettings(actor: ActorContext, input: { packageReceiptAtSale: boolean }, options?: UnitOptions) {
  await ensureCustomerExtrasSchema();
  return runUnit(options, async tx => {
    await tx.execute(sql`insert into wallet_settings(business_id,package_receipt_at_sale) values(${actor.businessId},${input.packageReceiptAtSale}) on conflict(business_id) do update set package_receipt_at_sale=excluded.package_receipt_at_sale, updated_at=now()`);
    return input;
  });
}

export async function savePackageTemplate(actor: ActorContext, input: { templateId?: string; name: string; serviceId: string; sessions: number; price: number; validityDays: number; active?: boolean }, options?: UnitOptions) {
  await ensureCustomerExtrasSchema();
  return runUnit(options, async tx => {
    const [service] = await rows(tx, sql`select id from services where id=${input.serviceId} and business_id=${actor.businessId}`);
    if (!service) throw new DomainError("Servizio non trovato.");
    const id = input.templateId ?? crypto.randomUUID();
    const [row] = await rows(tx, sql`insert into package_templates(id,business_id,name,service_id,sessions,price,validity_days,active) values(${id},${actor.businessId},${input.name},${input.serviceId},${input.sessions},${input.price.toFixed(2)},${input.validityDays},${input.active ?? true})
      on conflict(id) do update set name=excluded.name, service_id=excluded.service_id, sessions=excluded.sessions, price=excluded.price, validity_days=excluded.validity_days, active=excluded.active, updated_at=now()
      where package_templates.business_id=excluded.business_id returning id`);
    if (!row) throw new DomainError("Pacchetto non trovato.");
    return { templateId: id };
  });
}

async function requireCustomer(tx: Tx, businessId: string, customerId: string) {
  const [row] = await rows(tx, sql`select id, name from customer_relations where id=${customerId} and business_id=${businessId}`);
  if (!row) throw new DomainError("Cliente non trovato.");
  return row;
}

/** Vendita di un pacchetto: incasso ricevuto subito (metodo indicato). Lo scontrino alla vendita dipende da wallet_settings. */
export async function sellPackage(actor: ActorContext, input: { packageId?: string; customerId: string; templateId: string; method: SaleMethod; now?: Date }, options?: UnitOptions) {
  await ensureCustomerExtrasSchema();
  return runUnit(options, async tx => {
    await requireCustomer(tx, actor.businessId, input.customerId);
    const [template] = await rows(tx, sql`select id, name, service_id, sessions, price, validity_days from package_templates where id=${input.templateId} and business_id=${actor.businessId} and active`);
    if (!template) throw new DomainError("Pacchetto non disponibile.");
    const id = input.packageId ?? crypto.randomUUID(), expiresAt = addDays(input.now ?? new Date(), Number(template.validity_days));
    await tx.execute(sql`insert into customer_packages(id,business_id,customer_relation_id,template_id,name,service_id,sessions_total,price,payment_method,expires_at,sold_by)
      values(${id},${actor.businessId},${input.customerId},${template.id},${template.name},${template.service_id},${template.sessions},${template.price},${input.method},${expiresAt},${actor.actorLabel})`);
    const { packageReceiptAtSale } = await settings(tx, actor.businessId);
    return { packageId: id, name: String(template.name), price: money(template.price), sessions: Number(template.sessions), expiresAt: expiresAt.toISOString(), receiptAtSale: packageReceiptAtSale };
  });
}

/** Scala una seduta da un pacchetto del cliente e registra il pagamento (metodo PACKAGE) pari al prezzo del servizio principale. */
export async function consumePackageSession(actor: ActorContext, input: { appointmentId: string; packageId?: string; now?: Date }, options?: UnitOptions) {
  await ensureCustomerExtrasSchema();
  return runUnit(options, async (tx, defer) => {
    const appointment = await lockAppointment(tx, actor.businessId, input.appointmentId, "Prenotazione non disponibile.");
    if (["CANCELLED", "NO_SHOW"].includes(appointment.status)) throw new DomainError("Prenotazione non disponibile.");
    const candidates = (await rows(tx, sql`select id, service_id, sessions_total, sessions_used, expires_at, price, name from customer_packages
      where business_id=${actor.businessId} and customer_relation_id=${appointment.customerRelationId} ${input.packageId ? sql`and id=${input.packageId}` : sql``} for update`))
      .map(r => ({ id: String(r.id), serviceId: String(r.service_id), sessionsTotal: Number(r.sessions_total), sessionsUsed: Number(r.sessions_used), expiresAt: new Date(String(r.expires_at)), price: String(r.price), name: String(r.name) }));
    const now = input.now ?? new Date();
    if (input.packageId && !candidates.length) throw new DomainError("Pacchetto non trovato per questo cliente.");
    const pkg = input.packageId ? candidates[0] : pickPackage(candidates, appointment.serviceId, now);
    if (!pkg) throw new DomainError("Nessun pacchetto valido per questo servizio.");
    const unusable = packageUsableError(pkg, appointment.serviceId, now);
    if (unusable) throw new DomainError(unusable);
    const [used] = await rows(tx, sql`select 1 from package_usages pu where pu.appointment_id=${appointment.id}`);
    if (used) throw new DomainError("Seduta di pacchetto già usata per questo appuntamento.");
    const [totals] = await rows(tx, sql`select coalesce((select sum(price::numeric) from appointment_additional_services where appointment_id=${appointment.id}),0) as extras, coalesce((select sum(quantity*unit_price) from appointment_products where appointment_id=${appointment.id}),0) as products`);
    const residual = Number(appointment.price) + Number(totals.extras) + Number(totals.products) - Number(appointment.amountPaid);
    const covered = packageCoverage(appointment.price, residual);
    const value = sessionValue(pkg.price, pkg.sessionsTotal, pkg.sessionsUsed);
    await tx.execute(sql`update customer_packages set sessions_used=sessions_used+1 where id=${pkg.id}`);
    await tx.execute(sql`insert into package_usages(business_id,package_id,appointment_id,value) values(${actor.businessId},${pkg.id},${appointment.id},${value})`);
    const payment = Number(covered) > 0
      ? await recordAppointmentPayment(actor, { appointmentId: appointment.id, amount: Number(covered), method: "PACKAGE", note: `Seduta ${pkg.sessionsUsed + 1}/${pkg.sessionsTotal} · ${pkg.name}`, autoComplete: true }, { tx, defer })
      : null;
    return { packageId: pkg.id, sessionsUsed: pkg.sessionsUsed + 1, sessionsTotal: pkg.sessionsTotal, covered, payment };
  });
}

/** Vendita gift card / prepagata: buono multiuso, nessuno scontrino alla vendita (si emette al consumo). */
export async function sellGiftCard(actor: ActorContext, input: { cardId?: string; kind: VoucherKind; code?: string | null; customerId?: string | null; beneficiary?: string | null; amount: number; method: SaleMethod; validityDays?: number | null; now?: Date }, options?: UnitOptions) {
  await ensureCustomerExtrasSchema();
  return runUnit(options, async tx => {
    if (input.kind === "PREPAID" && !input.customerId) throw new DomainError("La prepagata va intestata a un cliente.");
    if (input.customerId) await requireCustomer(tx, actor.businessId, input.customerId);
    const id = input.cardId ?? crypto.randomUUID(), now = input.now ?? new Date();
    const code = input.code ? normalizeCode(input.code) : giftCardCode();
    if (code.length < 4 || code.length > 40) throw new DomainError("Codice non valido.");
    const [dup] = await rows(tx, sql`select id from gift_cards where business_id=${actor.businessId} and code=${code}`);
    if (dup) throw new DomainError("Codice già in uso.");
    const expiresAt = input.validityDays ? addDays(now, input.validityDays) : null;
    await tx.execute(sql`insert into gift_cards(id,business_id,kind,code,customer_relation_id,beneficiary,initial_amount,balance,payment_method,expires_at,sold_by)
      values(${id},${actor.businessId},${input.kind},${code},${input.customerId ?? null},${input.beneficiary ?? null},${input.amount.toFixed(2)},${input.amount.toFixed(2)},${input.method},${expiresAt},${actor.actorLabel})`);
    await tx.execute(sql`insert into gift_card_movements(business_id,card_id,amount,kind,note) values(${actor.businessId},${id},${input.amount.toFixed(2)},'SALE',${input.method})`);
    return { cardId: id, code, balance: input.amount.toFixed(2), expiresAt: iso(expiresAt), fiscalReceipt: false };
  });
}

/** Paga l'intero conto con gift card/prepagata (niente conto diviso, niente acconto). */
export async function payWithVoucher(actor: ActorContext, input: { appointmentId: string; code?: string | null; cardId?: string | null; amount: number; now?: Date }, options?: UnitOptions) {
  await ensureCustomerExtrasSchema();
  return runUnit(options, async (tx, defer) => {
    const appointment = await lockAppointment(tx, actor.businessId, input.appointmentId, "Prenotazione non disponibile.");
    if (["CANCELLED", "NO_SHOW"].includes(appointment.status)) throw new DomainError("Prenotazione non disponibile.");
    const [card] = input.cardId
      ? await rows(tx, sql`select * from gift_cards where id=${input.cardId} and business_id=${actor.businessId} for update`)
      : await rows(tx, sql`select * from gift_cards where code=${normalizeCode(input.code ?? "")} and business_id=${actor.businessId} for update`);
    if (!card) throw new DomainError("Carta non trovata.");
    if (card.kind === "PREPAID" && card.customer_relation_id !== appointment.customerRelationId) throw new DomainError("La prepagata appartiene a un altro cliente.");
    const [totals] = await rows(tx, sql`select coalesce((select sum(price::numeric) from appointment_additional_services where appointment_id=${appointment.id}),0) as extras, coalesce((select sum(quantity*unit_price) from appointment_products where appointment_id=${appointment.id}),0) as products`);
    const total = Number(appointment.price) + Number(totals.extras) + Number(totals.products);
    const error = voucherPaymentError({ active: Boolean(card.active), balance: String(card.balance), expiresAt: card.expires_at ? new Date(String(card.expires_at)) : null, now: input.now ?? new Date(), total, alreadyPaid: appointment.amountPaid, amount: input.amount });
    if (error) throw new DomainError(error);
    const balance = balanceAfter(String(card.balance), input.amount), kind = card.kind as VoucherKind;
    await tx.execute(sql`update gift_cards set balance=${balance}, updated_at=now() where id=${card.id}`);
    await tx.execute(sql`insert into gift_card_movements(business_id,card_id,amount,kind,appointment_id) values(${actor.businessId},${card.id},${(-input.amount).toFixed(2)},'REDEEM',${appointment.id})`);
    const payment = await recordAppointmentPayment(actor, { appointmentId: appointment.id, amount: input.amount, method: VOUCHER_METHODS[kind], note: `${kind === "GIFT" ? "Gift card" : "Prepagata"} ${card.code}`, autoComplete: true }, { tx, defer });
    return { cardId: String(card.id), code: String(card.code), balance, payment };
  });
}

export async function setGiftCardActive(actor: ActorContext, input: { cardId: string; active: boolean }, options?: UnitOptions) {
  await ensureCustomerExtrasSchema();
  return runUnit(options, async tx => {
    const [row] = await rows(tx, sql`update gift_cards set active=${input.active}, updated_at=now() where id=${input.cardId} and business_id=${actor.businessId} returning id`);
    if (!row) throw new DomainError("Carta non trovata.");
    return { active: input.active };
  });
}

const mapPackage = (p: Row) => ({ id: p.id, customerId: p.customer_relation_id, templateId: p.template_id ?? null, name: p.name, serviceId: p.service_id, sessionsTotal: Number(p.sessions_total), sessionsUsed: Number(p.sessions_used), price: money(p.price), paymentMethod: p.payment_method, expiresAt: iso(p.expires_at), createdAt: iso(p.created_at) });
const mapCard = (c: Row) => ({ id: c.id, kind: c.kind, code: c.code, customerId: c.customer_relation_id ?? null, beneficiary: c.beneficiary ?? null, initialAmount: money(c.initial_amount), balance: money(c.balance), paymentMethod: c.payment_method, expiresAt: iso(c.expires_at), active: Boolean(c.active), createdAt: iso(c.created_at) });

/** Dati portafoglio per la sync (modelli, pacchetti con sedute residue, carte attive con saldo). */
export async function walletSnapshot(businessId: string) {
  await ensureCustomerExtrasSchema();
  const q = async (query: ReturnType<typeof sql>) => (await db.execute(query)).rows as Row[];
  const [templates, packages, cards, cfg] = await Promise.all([
    q(sql`select id, name, service_id, sessions, price, validity_days, active from package_templates where business_id=${businessId} order by name`),
    q(sql`select * from customer_packages where business_id=${businessId} and sessions_used < sessions_total and expires_at > now() - interval '30 days' order by expires_at limit 5000`),
    q(sql`select * from gift_cards where business_id=${businessId} and active and balance > 0 order by created_at desc limit 5000`),
    q(sql`select package_receipt_at_sale from wallet_settings where business_id=${businessId}`),
  ]);
  return {
    settings: { packageReceiptAtSale: cfg[0] ? Boolean(cfg[0].package_receipt_at_sale) : true },
    packageTemplates: templates.map(t => ({ id: t.id, name: t.name, serviceId: t.service_id, sessions: Number(t.sessions), price: money(t.price), validityDays: Number(t.validity_days), active: Boolean(t.active) })),
    packages: packages.map(mapPackage),
    giftCards: cards.map(mapCard),
  };
}

/** Portafoglio completo di un cliente (scheda cliente). */
export async function customerWallet(businessId: string, customerId: string) {
  await ensureCustomerExtrasSchema();
  const q = async (query: ReturnType<typeof sql>) => (await db.execute(query)).rows as Row[];
  const [packages, cards] = await Promise.all([
    q(sql`select * from customer_packages where business_id=${businessId} and customer_relation_id=${customerId} order by created_at desc`),
    q(sql`select * from gift_cards where business_id=${businessId} and customer_relation_id=${customerId} order by created_at desc`),
  ]);
  return { packages: packages.map(mapPackage), giftCards: cards.map(mapCard) };
}
