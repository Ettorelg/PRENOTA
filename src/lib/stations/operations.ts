import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { BUSINESS_TYPES, normalizeBusinessType, OPTIONAL_MODULES, parseModules, serializeModules } from "@/lib/business-settings";
import { businessMediaPrefix, businessProfileSchema, MAX_GALLERY_IMAGES, saveBusinessProfileFor } from "@/lib/business-profile";
import { ensureAdditionalServicesSchema } from "@/lib/ensure-additional-services-schema";
import { ensureFidelitySchema } from "@/lib/ensure-fidelity-schema";
import { ensureInventorySchema } from "@/lib/ensure-inventory-schema";
import { ensurePaymentSchema } from "@/lib/ensure-payment-schema";
import { ensureOnlinePaymentSchema } from "@/lib/online-payments/schema";
import { claimAcconto, recordAccontoReceipt, recordCassaInclusion, releaseAcconto, resolveVoidTask } from "@/lib/online-payments/fiscal";
import { ensureRescheduleSchema } from "@/lib/ensure-reschedule-schema";
import { ensureServicePricingSchema } from "@/lib/ensure-service-pricing-schema";
import { ensureCustomerExtrasSchema } from "@/lib/ensure-customer-extras-schema";
import { ensureBusinessProfileSchema } from "@/lib/ensure-business-profile-schema";
import { ensureReminderSchema } from "@/lib/reminders/schema";
import { consentKind, saveConsentTemplate, signConsent, templateInput, type SignInput } from "@/lib/consents/service";
import { ensureConsentSchema } from "@/lib/consents/schema";
import { ensureBusinessSettingsSchema } from "@/lib/ensure-business-settings-schema";
import { ensurePetSchema } from "@/lib/pets/schema";
import { applyCategoryProfile } from "@/lib/categories/apply";
import { BUSINESS_CATEGORIES, categoryProfile } from "@/lib/categories/catalogue";
import { createStay, saveBoardingSettings, saveServiceSizes, savePet, setPetActive, setStayStatus, type PetInput } from "@/lib/pets/service";
import { saveReminderSettings } from "@/lib/reminders/settings";
import { addAppointmentNote } from "@/modules/appointments/application/staff-app";
import { bookAppointment } from "@/modules/appointments/application/booking";
import { addAdditionalService, addCustomProductToAppointment, addInventoryProductToAppointment, changeAppointmentService, removeAdditionalService, removeProductFromAppointment, updateAppointmentPrice } from "@/modules/appointments/application/edit";
import { approveCustomerReschedule, cancelServiceOccurrence, createServiceOccurrences, moveAppointment, proposeAppointmentReschedule, rejectCustomerReschedule, removeWaitlistEntry } from "@/modules/appointments/application/reschedule";
import { reversePayment } from "@/modules/appointments/application/reversal";
import { changeAppointmentStatus, lockAppointment, recordAppointmentPayment } from "@/modules/appointments/application/status";
import { parseTimeToMinutes } from "@/modules/availability/domain/time-slots";
import { createService, createServiceCategory, deleteService, updateService } from "@/modules/catalog/application/catalog";
import { mergeDuplicateCustomers, updateCustomer } from "@/modules/customers/application/customers";
import { deleteTechEntry, saveTechEntry, saveTechTypes } from "@/modules/customers/application/tech-card";
import { consumePackageSession, payWithVoucher, savePackageTemplate, saveWalletSettings, sellGiftCard, sellPackage, setGiftCardActive } from "@/modules/wallet/application/wallet";
import { createFidelityRule, createPromotion, deleteFidelityRule, deletePromotion, saveFidelitySettings, sendPromotionToAllCustomers } from "@/modules/fidelity/application/config";
import { redeemFidelityReward } from "@/modules/fidelity/application/points";
import { createInventoryCategory, createInventoryProduct, linkInventoryCategoryToService, linkInventoryCategoryToServiceCategory, linkProductToService, moveStock } from "@/modules/inventory/application/inventory";
import { sellAtCounter, voidCounterSale } from "@/modules/sales/application/counter-sale";
import { ensureCounterSaleSchema } from "@/lib/ensure-counter-sale-schema";
import { assertPlanModules } from "@/lib/billing/service";
import { ensureBillingSchema } from "@/lib/billing/schema";
import { PlanLimitError } from "@/lib/billing/state";
import { DomainError, type ActorContext, type DeferredTask, type Tx, type UnitOptions } from "@/modules/shared/application/actor";
import { addStaffAbsence, assignServiceToStaff, createStaffMember, deleteStaffMember, removeServiceFromStaff, saveWorkingDay, updateStaffMember } from "@/modules/staff/application/staff";
import type { StationDevice } from "./auth";
import { fiscalClosingSchema } from "./fiscal-closing";
import { fiscalSettingsSchema, storeFiscalSettings } from "./fiscal-settings";
import { ensureStationSchema } from "./schema";

export class OperationError extends Error { constructor(message: string, public retry = false) { super(message); } }

const uuid = z.string().uuid();
const isoInstant = z.string().datetime({ offset: true }).transform(value => new Date(value));
const money = z.coerce.number().min(0).max(100000);
export const ADMIN_PERMISSION = "admin";
export const operationSchema = z.object({ id: uuid, type: z.string(), operatorId: uuid.nullish(), at: z.string().optional(), data: z.record(z.string(), z.unknown()) });
export type StationOperation = z.infer<typeof operationSchema>;
export type OperationResult = { id: string; ok: boolean; error?: string; retry?: boolean; result?: unknown };

type Ctx = { tx: Tx; options: UnitOptions; actor: ActorContext; device: StationDevice; op: StationOperation; business: () => Promise<{ timezone: string; name: string; modules: string[] }> };
type Handler = { permission: string; run: (ctx: Ctx) => Promise<unknown> };

/** Permesso richiesto per tipo ("admin" = solo operatori amministratori). */
const ADMIN = ADMIN_PERMISSION;

const serviceFields = z.object({
  categoryId: uuid, name: z.string().trim().min(2).max(100), description: z.string().trim().max(180).nullish(),
  durationMinutes: z.coerce.number().int().min(5).max(480), price: money,
  repeatPrice: money.nullish(), repeatPriceEnabled: z.boolean().default(false), repeatDurationMinutes: z.coerce.number().int().min(5).max(480).nullish(),
  onlineBookable: z.boolean().default(true), capacity: z.coerce.number().int().min(1).max(500).default(1),
  waitlistEnabled: z.boolean().default(false), waitlistConfirmationMinutes: z.coerce.number().int().min(15).max(10080).default(120),
  addsDuration: z.boolean().default(true), additionalServiceMode: z.enum(["ALL", "NONE", "SELECTED"]).default("ALL"),
});
const time = z.string().regex(/^\d{2}:\d{2}$/).transform(value => parseTimeToMinutes(value));

/** Toelettatura: ogni appuntamento è legato a un animale. */
export async function requiresPet(exec: Pick<Tx, "execute">, businessId: string) {
  const [row] = (await exec.execute(sql`select business_category from businesses where id=${businessId}`)).rows as { business_category: string | null }[];
  return categoryProfile(row?.business_category)?.pet?.kind === "GROOMING";
}

async function requireInventory(ctx: Ctx) {
  if (!(await ctx.business()).modules.includes("INVENTORY")) throw new DomainError("Modulo magazzino non attivo.");
}

/** Limite anti-enumerazione dei codici gift card: al massimo CODE_FAILURE_LIMIT codici errati per dispositivo in 10 minuti. */
export const CODE_FAILURE_LIMIT = 10;
async function assertCodeAttemptsLeft(device: StationDevice) {
  const [row] = (await db.execute(sql`select count(*)::int as n from station_code_failures where device_id=${device.id} and created_at > now() - interval '10 minutes'`)).rows as { n: number }[];
  if ((row?.n ?? 0) >= CODE_FAILURE_LIMIT) throw new DomainError("Troppi codici errati da questa postazione: riprova tra qualche minuto.");
}
/** Registrato fuori dalla transazione dell'operazione (che viene annullata). */
async function recordCodeFailure(device: StationDevice) {
  await db.execute(sql`insert into station_code_failures(business_id,device_id) values(${device.businessId},${device.id})`);
  await db.execute(sql`delete from station_code_failures where created_at < now() - interval '1 day'`);
}

const ctxTx = (options: UnitOptions) => { if (!options.tx) throw new Error("transazione mancante"); return options.tx; };
const saleMethod = z.enum(["CASH", "CARD", "TRANSFER", "OTHER"]);

const HANDLERS: Record<string, Handler> = {
  // ---- v1 ----
  "appointment.status": { permission: "agenda.edit", run: async ({ actor, op, options }) => {
    const data = z.object({ appointmentId: uuid, status: z.enum(["CONFIRMED", "ARRIVED", "COMPLETED", "NO_SHOW", "CANCELLED"]).catch(() => { throw new DomainError("Stato non valido."); }) }).parse(op.data);
    await changeAppointmentStatus(actor, { appointmentId: data.appointmentId, status: data.status, payment: "PRESERVE", strict: true }, options);
  } },
  "appointment.create": { permission: "agenda.edit", run: async ({ tx, actor, op, options, business }) => {
    const data = z.object({ appointmentId: uuid, staffId: uuid, serviceId: uuid, startsAt: isoInstant, durationMinutes: z.coerce.number().int().min(5).max(480).nullish(), customerId: uuid.nullish(), customer: z.object({ name: z.string().trim().min(2).max(100), phone: z.string().trim().max(30).nullish(), email: z.string().trim().email().nullish().or(z.literal("")) }).nullish(), notes: z.string().max(500).nullish(),
      // v6: servizi aggiuntivi in sequenza, creati nella stessa transazione (tutto o niente)
      extras: z.array(z.object({ extraId: uuid.nullish(), serviceId: uuid, durationMinutes: z.coerce.number().int().min(0).max(480).nullish(), price: money.nullish() })).max(10).default([]),
      // v8: animale (toelettatura); obbligatorio se la categoria lo richiede
      petId: uuid.nullish() }).parse(op.data);
    if (!data.customerId && !data.customer) throw new DomainError("Cliente mancante.");
    if (!data.petId && await requiresPet(tx, actor.businessId)) throw new DomainError("Scegli l'animale per l'appuntamento.");
    const result = await bookAppointment(actor, {
      appointmentId: data.appointmentId, staffId: data.staffId, serviceId: data.serviceId, startsAt: data.startsAt, durationMinutes: data.durationMinutes ?? undefined, notes: data.notes,
      idempotencyKey: op.id, timezone: (await business()).timezone, source: "STATION",
      customer: data.customerId ? { id: data.customerId } : { name: data.customer!.name, phone: data.customer!.phone, email: data.customer!.email || null }, petId: data.petId ?? null,
      rules: { requireAssignment: false, requireFuture: false, ambiguousCustomer: "first", updateKnownCustomer: false, missingCustomerMessage: "Cliente non trovato.", notifyStoredEmail: true },
    }, options);
    const extraIds: string[] = [];
    for (const [index, extra] of (result.created ? data.extras : []).entries()) {
      const [service] = (await tx.execute(sql`select name, duration_minutes, price, adds_duration from services where id=${extra.serviceId} and business_id=${actor.businessId} and active`)).rows as { name: string; duration_minutes: number; price: string; adds_duration: boolean | null }[];
      if (!service) throw new DomainError(`Servizio aggiuntivo ${index + 1} non trovato: nessun appuntamento creato.`);
      try {
        // Creazione dalla postazione: stessa regola walk-in dell'appuntamento principale (solo sovrapposizioni).
        const added = await addAdditionalService(actor, { appointmentId: data.appointmentId, serviceId: extra.serviceId, extraId: extra.extraId ?? undefined, schedule: "overlap",
          durationMinutes: extra.durationMinutes ?? (service.adds_duration === false ? 0 : Number(service.duration_minutes)), price: extra.price ?? Number(service.price) }, options);
        extraIds.push(added.extraId);
      } catch (error) {
        if (error instanceof DomainError) throw new DomainError(`${service.name}: ${error.message} Nessun appuntamento creato.`);
        throw error;
      }
    }
    return { appointmentId: result.appointmentId, customerId: result.customerId, extraIds };
  } },
  "payment.record": { permission: "cassa.incassa", run: async ({ actor, op, options }) => {
    const data = z.object({ appointmentId: uuid, amount: z.coerce.number().positive().max(100000), method: z.enum(["CASH", "CARD", "TRANSFER", "OTHER"]), note: z.string().max(300).nullish() }).parse(op.data);
    return recordAppointmentPayment(actor, { ...data, autoComplete: true }, options);
  } },
  // Storno incasso (anche seduta pacchetto / gift card / prepagata). Il documento fiscale di annullo/reso va fatto sul registratore.
  "payment.reverse": { permission: "cassa.storno", run: async ({ actor, op, options }) => {
    const data = z.object({ paymentId: uuid, reason: z.string().trim().min(3).max(300) }).parse(op.data);
    return reversePayment(actor, { paymentId: data.paymentId, reason: data.reason, reversalId: op.id }, options);
  } },
  "fiscal.receipt": { permission: "cassa.fiscale", run: async ({ tx, device, op, actor }) => {
    const data = z.object({ appointmentId: uuid.nullish(), amount: z.coerce.number().min(0), documentNumber: z.string().max(60).nullish(), documentDate: z.string().max(40).nullish(), outcome: z.enum(["EMITTED", "UNCERTAIN", "FAILED"]), model: z.string().max(40).nullish(), detail: z.string().max(2000).nullish(), prepaidOnline: z.coerce.number().min(0).max(100000).nullish(),
      // v11: vendita al banco e annullo (kind VOID: documento di annullo dell'originale `originalDocument`)
      kind: z.enum(["SALE", "VOID", "ACCONTO"]).default("SALE"), saleId: uuid.nullish(), originalDocument: z.string().max(60).nullish(),
      // v12: annullo dello scontrino acconto di questo appuntamento (chiude l'annullo da fare)
      onlineAppointmentId: uuid.nullish() }).parse(op.data);
    if (data.appointmentId) await lockAppointment(tx, actor.businessId, data.appointmentId);
    // v9: scontrino che include la parte pagata online come pagamento elettronico → non va ripetuta su scontrini successivi.
    // Anche l'esito INCERTO la considera registrata (mai rischiare un doppio scontrino); un esito FAILED no.
    // Un FAILED (es. verificato "non emesso") rende di nuovo da scontrinare la parte online.
    if (data.kind === "SALE" && data.appointmentId && (data.prepaidOnline ?? 0) > 0) await recordCassaInclusion(tx, actor.businessId, data.appointmentId, data.outcome);
    // v12: scontrino acconto (pagamento online documentato alla prima occasione, decisione del commercialista 2026-12-19)
    if (data.kind === "ACCONTO") {
      if (!data.appointmentId) throw new OperationError("Scontrino acconto senza appuntamento.");
      await recordAccontoReceipt(tx, actor.businessId, device.id, { appointmentId: data.appointmentId, amount: data.amount, outcome: data.outcome, documentNumber: data.documentNumber, documentDate: data.documentDate });
    }
    if (data.kind === "VOID" && data.onlineAppointmentId && data.outcome !== "FAILED") await resolveVoidTask(tx, actor.businessId, data.onlineAppointmentId, data.documentNumber);
    await tx.execute(sql`insert into fiscal_receipts(id,business_id,device_id,operator_id,appointment_id,amount,outcome,model,document_number,document_date,detail,kind,sale_id,original_document) values(${op.id},${device.businessId},${device.id},${op.operatorId ?? null},${data.appointmentId ?? null},${data.amount.toFixed(2)},${data.outcome},${data.model ?? null},${data.documentNumber ?? null},${data.documentDate ?? null},${data.detail ?? null},${data.kind},${data.saleId ?? null},${data.originalDocument ?? null}) on conflict(id) do nothing`);
  } },
  // ---- v12: scontrino acconto dei pagamenti online (exactly-once tra più postazioni) ----
  "online.fiscal.claim": { permission: "cassa.fiscale", run: async ({ tx, device, actor, op }) =>
    claimAcconto(tx, actor.businessId, device.id, z.object({ appointmentId: uuid }).parse(op.data).appointmentId) },
  "online.fiscal.release": { permission: ADMIN, run: async ({ tx, actor, op }) =>
    releaseAcconto(tx, actor.businessId, z.object({ appointmentId: uuid }).parse(op.data).appointmentId) },
  // Annullo dello scontrino acconto fatto a mano sul registratore (DCR13, Dado senza riferimento, scontrini di altre postazioni)
  "online.void.done": { permission: "cassa.fiscale", run: async ({ tx, actor, op }) => {
    const data = z.object({ appointmentId: uuid, documentNumber: z.string().max(60).nullish() }).parse(op.data);
    return resolveVoidTask(tx, actor.businessId, data.appointmentId, data.documentNumber);
  } },
  // Chiusura Z: stesso closingId = aggiornamento (es. esito incerto poi verificato), mai una seconda riga.
  "fiscal.closing": { permission: "chiusure", run: async ({ tx, device, op }) => {
    const data = fiscalClosingSchema.parse(op.data);
    await tx.execute(sql`insert into fiscal_closings(id,business_id,device_id,operator_id,kind,outcome,model,z_number,closing_date,total,receipts_count,detail)
      values(${data.closingId},${device.businessId},${device.id},${op.operatorId ?? null},${data.kind},${data.outcome},${data.model ?? null},${data.zNumber ?? null},${data.closingDate}::date,${data.total.toFixed(2)},${data.receiptsCount},${data.detail ?? null})
      on conflict(id) do update set outcome=excluded.outcome, z_number=coalesce(excluded.z_number, fiscal_closings.z_number), detail=excluded.detail, operator_id=excluded.operator_id, updated_at=now()
      where fiscal_closings.business_id=excluded.business_id`);
    return { closingId: data.closingId };
  } },
  // ---- v2: agenda ----
  "appointment.reschedule": { permission: "agenda.edit", run: async ({ actor, op, options, business }) => {
    const data = z.object({ appointmentId: uuid, startsAt: isoInstant, staffId: uuid.nullish(), expectedVersion: z.number().int().nullish() }).parse(op.data);
    return moveAppointment(actor, { appointmentId: data.appointmentId, startsAt: data.startsAt, staffId: data.staffId ?? undefined, expectedVersion: data.expectedVersion ?? undefined, timezone: (await business()).timezone }, options);
  } },
  "appointment.service": { permission: "agenda.edit", run: async ({ actor, op, options }) => {
    const data = z.object({ appointmentId: uuid, serviceId: uuid, durationMinutes: z.coerce.number().int().min(5).max(480).nullish(), force: z.boolean().default(false) }).parse(op.data);
    return changeAppointmentService(actor, { appointmentId: data.appointmentId, serviceId: data.serviceId, durationMinutes: data.durationMinutes ?? undefined, schedule: data.force ? "overlap" : "full" }, options);
  } },
  "appointment.extra.add": { permission: "agenda.edit", run: async ({ actor, op, options }) => {
    // force: l'operatore ha confermato di sforare turno/assenza (come un walk-in); le sovrapposizioni restano vietate.
    const data = z.object({ appointmentId: uuid, extraId: uuid.nullish(), serviceId: uuid, durationMinutes: z.coerce.number().int().min(0).max(480), price: money, force: z.boolean().default(false) }).parse(op.data);
    return addAdditionalService(actor, { appointmentId: data.appointmentId, serviceId: data.serviceId, durationMinutes: data.durationMinutes, price: data.price, extraId: data.extraId ?? undefined, schedule: data.force ? "overlap" : "full" }, options);
  } },
  "appointment.extra.remove": { permission: "agenda.edit", run: async ({ actor, op, options }) => removeAdditionalService(actor, z.object({ extraId: uuid }).parse(op.data), options) },
  "appointment.product.add": { permission: "agenda.edit", run: async ctx => {
    await requireInventory(ctx);
    const data = z.object({ appointmentId: uuid, lineId: uuid.nullish(), quantity: z.coerce.number().int().positive().max(1000), productId: uuid.nullish(), description: z.string().trim().min(2).max(120).nullish(), unitPrice: money.nullish() }).parse(ctx.op.data);
    if (data.productId) return addInventoryProductToAppointment(ctx.actor, { appointmentId: data.appointmentId, productId: data.productId, quantity: data.quantity, lineId: data.lineId ?? undefined }, ctx.options);
    if (!data.description || data.unitPrice == null) throw new DomainError("Indica un articolo di magazzino oppure descrizione e prezzo.");
    return addCustomProductToAppointment(ctx.actor, { appointmentId: data.appointmentId, description: data.description, quantity: data.quantity, unitPrice: data.unitPrice, lineId: data.lineId ?? undefined }, ctx.options);
  } },
  "appointment.product.remove": { permission: "agenda.edit", run: async ({ actor, op, options }) => removeProductFromAppointment(actor, z.object({ lineId: uuid }).parse(op.data), options) },
  "appointment.price": { permission: "cassa.incassa", run: async ({ actor, op, options }) => {
    const data = z.object({ appointmentId: uuid, price: money, expectedVersion: z.number().int().nullish() }).parse(op.data);
    return updateAppointmentPrice(actor, { appointmentId: data.appointmentId, price: data.price, expectedVersion: data.expectedVersion ?? undefined }, options);
  } },
  "appointment.series.create": { permission: "agenda.edit", run: async ({ actor, op, options, business }) => {
    const data = z.object({ serviceId: uuid, staffId: uuid, startsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/), capacity: z.coerce.number().int().min(1).max(500), frequency: z.enum(["ONCE", "DAILY", "WEEKLY"]), occurrences: z.coerce.number().int().min(1).max(104).default(1), interval: z.coerce.number().int().min(1).max(12).default(1) }).parse(op.data);
    return createServiceOccurrences(actor, { ...data, timezone: (await business()).timezone }, options);
  } },
  "appointment.series.cancel": { permission: "agenda.edit", run: async ({ actor, op, options }) => cancelServiceOccurrence(actor, z.object({ occurrenceId: uuid }).parse(op.data), options) },
  "appointment.reschedule.propose": { permission: "agenda.edit", run: async ({ actor, op, options, business }) => {
    const data = z.object({ appointmentId: uuid, startsAt: isoInstant, staffId: uuid.nullish() }).parse(op.data);
    const info = await business();
    return proposeAppointmentReschedule(actor, { appointmentId: data.appointmentId, startsAt: data.startsAt, staffId: data.staffId ?? undefined, timezone: info.timezone, businessName: info.name }, options);
  } },
  "reschedule.approve": { permission: "agenda.edit", run: async ({ actor, op, options }) => approveCustomerReschedule(actor, z.object({ requestId: uuid }).parse(op.data), options) },
  "reschedule.reject": { permission: "agenda.edit", run: async ({ actor, op, options }) => rejectCustomerReschedule(actor, z.object({ requestId: uuid }).parse(op.data), options) },
  "waitlist.remove": { permission: "agenda.edit", run: async ({ actor, op, options }) => removeWaitlistEntry(actor, z.object({ entryId: uuid }).parse(op.data), options) },
  "staff.absence.add": { permission: "agenda.edit", run: async ({ actor, op, options, business }) => {
    const data = z.object({ absenceId: uuid.nullish(), staffId: uuid, startsAt: isoInstant, endsAt: isoInstant, reason: z.string().trim().max(120).nullish(), force: z.boolean().default(false) }).parse(op.data);
    const info = await business();
    return addStaffAbsence(actor, { ...data, absenceId: data.absenceId ?? undefined, timezone: info.timezone, businessName: info.name }, options);
  } },
  // ---- v2: clienti / fidelity ----
  "customer.update": { permission: "clienti.edit", run: async ({ actor, op, options }) => {
    const data = z.object({ customerId: uuid, name: z.string().trim().min(2).max(100).optional(), phone: z.string().trim().max(30).nullable().optional(), email: z.string().trim().email().or(z.literal("")).nullable().optional(), notes: z.string().max(2000).nullable().optional(), alert: z.string().trim().max(300).nullable().optional() }).parse(op.data);
    const { alert, ...fields } = data;
    await updateCustomer(actor, fields, options);
    // v6: avviso importante mostrato in agenda/nuovo appuntamento (colonna fuori dallo schema Drizzle, vedi ensure-customer-extras-schema)
    if (alert !== undefined) await ctxTx(options).execute(sql`update customer_relations set alert=${alert || null} where id=${data.customerId} and business_id=${actor.businessId}`);
  } },
  "customer.merge": { permission: "clienti.edit", run: async ({ actor, op, options }) => mergeDuplicateCustomers(actor, z.object({ customerId: uuid }).parse(op.data), options) },
  "fidelity.redeem": { permission: "cassa.incassa", run: async ({ actor, op, options }) => redeemFidelityReward(actor, z.object({ customerId: uuid, ruleId: uuid, appointmentId: uuid.nullish() }).parse(op.data), options) },
  // ---- v2: magazzino ----
  "stock.move": { permission: "magazzino", run: async ctx => {
    await requireInventory(ctx);
    const data = z.object({ productId: uuid, reason: z.enum(["CARICO", "SCARICO", "VENDITA", "RETTIFICA"]), quantity: z.coerce.number().int().min(0).max(100000), note: z.string().trim().max(160).nullish() }).parse(ctx.op.data);
    if (data.reason !== "RETTIFICA" && data.quantity === 0) throw new DomainError("Quantità non valida.");
    return moveStock(ctx.actor, data, ctx.options);
  } },
  "product.category.create": { permission: "magazzino", run: async ctx => {
    await requireInventory(ctx);
    const data = z.object({ categoryId: uuid.nullish(), name: z.string().trim().min(2).max(80) }).parse(ctx.op.data);
    return createInventoryCategory(ctx.actor, { name: data.name, categoryId: data.categoryId ?? undefined }, ctx.options);
  } },
  "product.create": { permission: "magazzino", run: async ctx => {
    await requireInventory(ctx);
    const data = z.object({ productId: uuid.nullish(), categoryId: uuid, name: z.string().trim().min(2).max(120), sku: z.string().trim().max(60).nullish(), price: money, stock: z.coerce.number().int().min(0).default(0), minimum: z.coerce.number().int().min(0).default(0) }).parse(ctx.op.data);
    return createInventoryProduct(ctx.actor, { ...data, sku: data.sku || null, productId: data.productId ?? undefined }, ctx.options);
  } },
  "inventory.link.product": { permission: "magazzino", run: async ctx => {
    await requireInventory(ctx);
    return linkProductToService(ctx.actor, z.object({ productId: uuid, serviceId: uuid, quantity: z.coerce.number().int().min(1).max(1000) }).parse(ctx.op.data), ctx.options);
  } },
  "inventory.link.category": { permission: "magazzino", run: async ctx => {
    await requireInventory(ctx);
    const data = z.object({ inventoryCategoryId: uuid, serviceId: uuid.nullish(), serviceCategoryId: uuid.nullish() }).parse(ctx.op.data);
    if (Boolean(data.serviceId) === Boolean(data.serviceCategoryId)) throw new DomainError("Indica un servizio oppure una categoria di servizi.");
    return data.serviceId
      ? linkInventoryCategoryToService(ctx.actor, { inventoryCategoryId: data.inventoryCategoryId, serviceId: data.serviceId }, ctx.options)
      : linkInventoryCategoryToServiceCategory(ctx.actor, { inventoryCategoryId: data.inventoryCategoryId, serviceCategoryId: data.serviceCategoryId! }, ctx.options);
  } },
  // ---- v3: fidelity (solo operatori admin) ----
  "fidelity.settings": { permission: ADMIN, run: async ({ actor, op, options }) => {
    const data = z.object({ awardMode: z.enum(["BY_SPEND", "PER_SERVICE", "PER_APPOINTMENT"]), spendEuros: z.coerce.number().min(1).max(100000), pointsAward: z.coerce.number().int().min(1).max(100000), pointsValidityMonths: z.coerce.number().int().min(1).max(60), allowRewardStacking: z.boolean().default(false) }).parse(op.data);
    return saveFidelitySettings(actor, { awardMode: data.awardMode, spendCents: Math.round(data.spendEuros * 100), pointsAward: data.pointsAward, pointsValidityMonths: data.pointsValidityMonths, allowRewardStacking: data.allowRewardStacking }, options);
  } },
  "fidelity.rule.create": { permission: ADMIN, run: async ({ actor, op, options }) => {
    const data = z.object({ ruleId: uuid.nullish(), points: z.coerce.number().int().min(1).max(1000000), type: z.enum(["DISCOUNT_EUR", "DISCOUNT_PERCENT", "FREE_SERVICE"]), value: z.coerce.number().min(0).max(100000).default(0), serviceId: uuid.nullish() }).parse(op.data);
    return createFidelityRule(actor, { ...data, ruleId: data.ruleId ?? undefined }, options);
  } },
  "fidelity.rule.delete": { permission: ADMIN, run: async ({ actor, op, options }) => deleteFidelityRule(actor, z.object({ ruleId: uuid }).parse(op.data), options) },
  "promotion.create": { permission: ADMIN, run: async ({ actor, op, options }) => {
    const data = z.object({ promotionId: uuid.nullish(), serviceId: uuid, discountPercent: z.coerce.number().int().min(1).max(100), startsAt: isoInstant, endsAt: isoInstant }).parse(op.data);
    return createPromotion(actor, { ...data, promotionId: data.promotionId ?? undefined }, options);
  } },
  "promotion.delete": { permission: ADMIN, run: async ({ actor, op, options }) => deletePromotion(actor, z.object({ promotionId: uuid }).parse(op.data), options) },
  "promotion.send": { permission: ADMIN, run: async ({ actor, op, options, business }) => {
    const info = await business();
    const result = await sendPromotionToAllCustomers(actor, { promotionId: z.object({ promotionId: uuid }).parse(op.data).promotionId, businessName: info.name, timezone: info.timezone }, options);
    return { broadcastId: result.broadcastId, recipients: result.recipients };
  } },
  // ---- v4: note, promemoria clienti ----
  "appointment.note": { permission: "agenda.edit", run: async ({ actor, op, options }) => addAppointmentNote(actor, z.object({ appointmentId: uuid, note: z.string().max(500) }).parse(op.data), options) },
  "customer.reminders": { permission: "clienti.edit", run: async ({ tx, actor, op }) => {
    const data = z.object({ customerId: uuid, optOut: z.boolean() }).parse(op.data);
    const rows = await tx.execute(sql`update customer_relations set reminders_opt_out_at = case when ${data.optOut} then coalesce(reminders_opt_out_at, now()) else null end where id=${data.customerId} and business_id=${actor.businessId} returning id`);
    if (!rows.rows.length) throw new DomainError("Cliente non trovato.");
    return { optOut: data.optOut };
  } },
  "reminders.settings": { permission: ADMIN, run: async ({ tx, actor, op }) => {
    const data = z.object({ enabled: z.boolean(), mode: z.enum(["HOURS_BEFORE", "DAY_BEFORE_AT"]), hoursBefore: z.coerce.number().int().min(3).max(72), dayBeforeTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), shortEnabled: z.boolean(), shortHoursBefore: z.coerce.number().int().min(1).max(6),
      channels: z.object({ EMAIL: z.boolean(), PUSH: z.boolean(), WHATSAPP: z.boolean() }) }).parse(op.data);
    // Nella transazione dell'operazione: se la registrazione dell'operazione fallisce, le impostazioni non restano salvate a metà.
    return saveReminderSettings(actor.businessId, { ...data, channels: { ...data.channels, SMS: false } }, tx);
  } },
  // ---- v5: configurazione (solo operatori admin) ----
  "fiscal.settings": { permission: ADMIN, run: async ({ tx, actor, op }) => storeFiscalSettings(tx, actor.businessId, fiscalSettingsSchema.parse(op.data)) },
  "business.modules": { permission: ADMIN, run: async ({ tx, actor, op }) => {
    const data = z.object({ modules: z.array(z.enum(OPTIONAL_MODULES)).max(OPTIONAL_MODULES.length), businessType: z.enum(BUSINESS_TYPES).nullish() }).parse(op.data);
    try { await assertPlanModules(actor.businessId, data.modules, undefined, tx); } catch (error) { if (error instanceof PlanLimitError) throw new DomainError(error.message); throw error; }
    const modules = serializeModules(data.modules), businessType = data.businessType ? normalizeBusinessType(data.businessType) : undefined;
    const rows = await tx.execute(sql`update businesses set enabled_modules=${modules}, ${businessType ? sql`business_type=${businessType}, ` : sql``}updated_at=now() where id=${actor.businessId} returning business_type`);
    return { modules: parseModules(modules), businessType: (rows.rows[0] as { business_type?: string } | undefined)?.business_type ?? null };
  } },
  "business.profile": { permission: ADMIN, run: async ({ tx, actor, op }) => {
    const prefix = businessMediaPrefix(actor.businessId);
    const mediaKey = z.string().max(300).refine(key => key.startsWith(prefix) && !key.includes(".."), "Immagine non valida.");
    const text = (max: number) => z.string().trim().max(max).nullish().transform(value => value ?? "");
    const data = z.object({
      name: z.string().trim().min(2).max(120), address: text(160), city: text(80), postalCode: text(16), phone: text(30),
      email: z.string().trim().email().nullish().or(z.literal("")).transform(value => value ?? ""), description: text(800), website: text(200), instagram: text(100),
      logoKey: mediaKey.nullish().or(z.literal("")), coverKey: mediaKey.nullish().or(z.literal("")), galleryKeys: z.array(mediaKey).max(MAX_GALLERY_IMAGES).default([]),
    }).parse(op.data);
    const profile = businessProfileSchema.parse({ ...data, logoKey: data.logoKey ?? "", coverKey: data.coverKey ?? "", galleryKeys: [...new Set(data.galleryKeys)].join(",") });
    // Stessa funzione della dashboard, nella transazione dell'operazione.
    await saveBusinessProfileFor(actor.businessId, profile, tx);
    return { saved: true };
  } },
  // ---- v7: categoria, consensi informati ----
  "consent.sign": { permission: "clienti.edit", run: async ({ actor, op, options, device }) => signConsent(actor, op.data as SignInput, { ...options, deviceId: device.id }) },
  "consent.template": { permission: ADMIN, run: async ({ actor, op, options }) => {
    const data = templateInput.extend({ kind: consentKind }).parse(op.data);
    const t = await saveConsentTemplate(actor, data.kind, data, options);
    return { templateId: t.id, version: t.version };
  } },
  "service.consent": { permission: ADMIN, run: async ({ tx, actor, op }) => {
    const data = z.object({ serviceId: uuid, kind: consentKind.nullable() }).parse(op.data);
    const r = await tx.execute(sql`update services set requires_consent=${data.kind !== null}, consent_kind=${data.kind}, updated_at=now() where id=${data.serviceId} and business_id=${actor.businessId} returning id`);
    if (!r.rows.length) throw new DomainError("Servizio non trovato.");
    return { requiresConsent: data.kind !== null };
  } },
  // ---- v8: animali, prezzi per taglia, pensione ----
  "pet.save": { permission: "clienti.edit", run: async ({ tx, actor, op, options }) => {
    const data = z.object({ newCustomer: z.object({ id: uuid, name: z.string().trim().min(2).max(100), phone: z.string().trim().max(30).nullish(), email: z.string().trim().email().nullish().or(z.literal("")) }).nullish() }).passthrough().parse(op.data);
    // Nuovo proprietario creato insieme all'animale (idempotente sull'id generato dalla postazione).
    if (data.newCustomer) await tx.execute(sql`insert into customer_relations(id,business_id,name,phone,email) values(${data.newCustomer.id},${actor.businessId},${data.newCustomer.name},${data.newCustomer.phone || null},${data.newCustomer.email ? data.newCustomer.email.toLowerCase() : null}) on conflict(id) do nothing`);
    return savePet(actor, { ...(op.data as PetInput), customerId: data.newCustomer?.id ?? (op.data as PetInput).customerId }, options);
  } },
  "pet.active": { permission: "clienti.edit", run: async ({ actor, op, options }) => setPetActive(actor, z.object({ petId: uuid, active: z.boolean() }).parse(op.data), options) },
  "service.sizes": { permission: ADMIN, run: async ({ actor, op, options }) => saveServiceSizes(actor, op.data as never, options) },
  "boarding.settings": { permission: ADMIN, run: async ({ actor, op, options }) => saveBoardingSettings(actor, op.data as never, options) },
  "boarding.stay.create": { permission: "agenda.edit", run: async ({ actor, op, options }) => createStay(actor, { ...(op.data as object), source: "STATION" } as never, options) },
  "boarding.stay.status": { permission: "agenda.edit", run: async ({ actor, op, options }) => setStayStatus(actor, z.object({ stayId: uuid, status: z.enum(["CONFIRMED", "CHECKED_IN", "COMPLETED", "CANCELLED", "REJECTED"]) }).parse(op.data), options) },
  "business.category": { permission: ADMIN, run: async ({ actor, op, options }) => {
    const data = z.object({ category: z.enum(BUSINESS_CATEGORIES), services: z.array(z.string().max(60)).max(50).optional(), techTypes: z.array(z.string().max(60)).max(30).optional(), modules: z.array(z.enum(OPTIONAL_MODULES)).optional() }).parse(op.data);
    return applyCategoryProfile(actor.businessId, data.category, data, options);
  } },
  // ---- v6: scheda tecnica, pacchetti, prepagate e gift card ----
  "customer.tech.save": { permission: "clienti.edit", run: async ({ actor, op, options }) => {
    const data = z.object({ entryId: uuid.nullish(), customerId: uuid, petId: uuid.nullish(), type: z.string().trim().min(2).max(60), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), text: z.string().trim().min(1).max(4000) }).parse(op.data);
    return saveTechEntry(actor, { ...data, entryId: data.entryId ?? undefined }, options);
  } },
  "customer.tech.delete": { permission: "clienti.edit", run: async ({ actor, op, options }) => deleteTechEntry(actor, z.object({ entryId: uuid }).parse(op.data), options) },
  "customer.tech.types": { permission: ADMIN, run: async ({ actor, op, options }) => saveTechTypes(actor, z.object({ names: z.array(z.string().trim().min(2).max(60)).min(1).max(30) }).parse(op.data), options) },
  "package.template.save": { permission: ADMIN, run: async ({ actor, op, options }) => {
    const data = z.object({ templateId: uuid.nullish(), name: z.string().trim().min(2).max(100), serviceId: uuid, sessions: z.coerce.number().int().min(1).max(100), price: money, validityDays: z.coerce.number().int().min(1).max(3650), active: z.boolean().default(true) }).parse(op.data);
    return savePackageTemplate(actor, { ...data, templateId: data.templateId ?? undefined }, options);
  } },
  // ---- v10: vendita al banco senza appuntamento (articoli e/o righe libere) ----
  "sale.quick": { permission: "cassa.incassa", run: async ({ actor, op, options, business }) => {
    const data = z.object({ saleId: uuid, method: saleMethod, customerId: uuid.nullish(),
      lines: z.array(z.object({ lineId: uuid.nullish(), productId: uuid.nullish(), description: z.string().trim().min(2).max(120).nullish(), quantity: z.coerce.number().int().positive().max(1000), unitPrice: money.nullish() })).min(1).max(50) }).parse(op.data);
    return sellAtCounter(actor, { saleId: data.saleId, method: data.method, customerId: data.customerId ?? null, inventoryEnabled: (await business()).modules.includes("INVENTORY"),
      lines: data.lines.map(l => ({ lineId: l.lineId ?? undefined, productId: l.productId ?? null, description: l.description ?? null, quantity: l.quantity, unitPrice: l.unitPrice ?? null })) }, options);
  } },
  // ---- v11: storno vendita al banco (giacenza ricaricata, punti tolti, storno nel report) ----
  "sale.void": { permission: "cassa.storno", run: async ({ actor, op, options }) => {
    const data = z.object({ saleId: uuid, reason: z.string().trim().min(3).max(200) }).parse(op.data);
    return voidCounterSale(actor, data, options);
  } },
  "package.sell": { permission: "cassa.incassa", run: async ({ actor, op, options }) => {
    const data = z.object({ packageId: uuid.nullish(), customerId: uuid, templateId: uuid, method: saleMethod }).parse(op.data);
    return sellPackage(actor, { ...data, packageId: data.packageId ?? undefined }, options);
  } },
  "package.consume": { permission: "cassa.incassa", run: async ({ actor, op, options }) => {
    const data = z.object({ appointmentId: uuid, packageId: uuid.nullish() }).parse(op.data);
    return consumePackageSession(actor, { appointmentId: data.appointmentId, packageId: data.packageId ?? undefined }, options);
  } },
  "giftcard.sell": { permission: "cassa.incassa", run: async ({ actor, op, options }) => {
    const data = z.object({ cardId: uuid.nullish(), kind: z.enum(["GIFT", "PREPAID"]), code: z.string().trim().max(40).nullish(), customerId: uuid.nullish(), beneficiary: z.string().trim().max(100).nullish(), amount: z.coerce.number().positive().max(10000), method: saleMethod, validityDays: z.coerce.number().int().min(1).max(3650).nullish() }).parse(op.data);
    return sellGiftCard(actor, { ...data, cardId: data.cardId ?? undefined }, options);
  } },
  "giftcard.pay": { permission: "cassa.incassa", run: async ({ actor, op, options, device }) => {
    const data = z.object({ appointmentId: uuid, code: z.string().trim().max(40).nullish(), cardId: uuid.nullish(), amount: z.coerce.number().positive().max(100000) }).parse(op.data);
    if (!data.code && !data.cardId) throw new DomainError("Indica il codice della carta.");
    if (data.code && !data.cardId) await assertCodeAttemptsLeft(device);
    try {
      return await payWithVoucher(actor, data, options);
    } catch (error) {
      if (data.code && !data.cardId && error instanceof DomainError && error.message === "Carta non trovata.") await recordCodeFailure(device);
      throw error;
    }
  } },
  "giftcard.active": { permission: ADMIN, run: async ({ actor, op, options }) => setGiftCardActive(actor, z.object({ cardId: uuid, active: z.boolean() }).parse(op.data), options) },
  "wallet.settings": { permission: ADMIN, run: async ({ actor, op, options }) => saveWalletSettings(actor, z.object({ packageReceiptAtSale: z.boolean() }).parse(op.data), options) },
  // ---- v2: amministrazione (solo operatori admin) ----
  "category.create": { permission: ADMIN, run: async ({ actor, op, options }) => {
    const data = z.object({ categoryId: uuid.nullish(), name: z.string().trim().min(2).max(60) }).parse(op.data);
    return createServiceCategory(actor, { name: data.name, categoryId: data.categoryId ?? undefined }, options);
  } },
  "service.create": { permission: ADMIN, run: async ({ actor, op, options }) => {
    const data = serviceFields.extend({ serviceId: uuid.nullish() }).parse(op.data);
    return createService(actor, { ...data, serviceId: data.serviceId ?? undefined }, options);
  } },
  "service.update": { permission: ADMIN, run: async ({ actor, op, options }) => updateService(actor, serviceFields.extend({ serviceId: uuid, compatibleServiceIds: z.array(uuid).max(200).optional() }).parse(op.data), options) },
  "service.delete": { permission: ADMIN, run: async ({ actor, op, options }) => deleteService(actor, z.object({ serviceId: uuid }).parse(op.data), options) },
  "staff.create": { permission: ADMIN, run: async ({ actor, op, options }) => {
    const data = z.object({ staffId: uuid.nullish(), name: z.string().trim().min(2).max(100), title: z.string().trim().max(80).nullish() }).parse(op.data);
    return createStaffMember(actor, { name: data.name, title: data.title, staffId: data.staffId ?? undefined }, options);
  } },
  "staff.update": { permission: ADMIN, run: async ({ actor, op, options }) => {
    const result = await updateStaffMember(actor, z.object({ staffId: uuid, name: z.string().trim().min(2).max(100), title: z.string().trim().max(80).nullish() }).parse(op.data), options);
    if (!result.found) throw new DomainError("Operatore non trovato.");
  } },
  "staff.delete": { permission: ADMIN, run: async ({ actor, op, options }) => deleteStaffMember(actor, z.object({ staffId: uuid }).parse(op.data), options) },
  "staff.service.assign": { permission: ADMIN, run: async ({ actor, op, options }) => assignServiceToStaff(actor, z.object({ staffId: uuid, serviceId: uuid }).parse(op.data), options) },
  "staff.service.remove": { permission: ADMIN, run: async ({ actor, op, options }) => removeServiceFromStaff(actor, z.object({ staffId: uuid, serviceId: uuid }).parse(op.data), options) },
  "hours.set": { permission: ADMIN, run: async ({ actor, op, options }) => {
    const data = z.object({ staffId: uuid, weekday: z.number().int().min(0).max(6), shifts: z.array(z.object({ start: time, end: time })).max(2) }).parse(op.data);
    return saveWorkingDay(actor, { staffId: data.staffId, weekday: data.weekday, shifts: data.shifts.map(s => ({ startMinutes: s.start, endMinutes: s.end })) }, options);
  } },
};

export const OPERATION_TYPES = Object.fromEntries(Object.entries(HANDLERS).map(([type, handler]) => [type, handler.permission]));

let schemasReady: Promise<unknown> | undefined;
function ensureSchemas() {
  schemasReady ??= Promise.all([ensureStationSchema(), ensurePaymentSchema(), ensureFidelitySchema(), ensureAdditionalServicesSchema(), ensureInventorySchema(), ensureServicePricingSchema(), ensureRescheduleSchema(), ensureReminderSchema(), ensureCustomerExtrasSchema(), ensureBusinessProfileSchema(), ensureBillingSchema(), ensureConsentSchema(), ensureBusinessSettingsSchema(), ensurePetSchema(), ensureOnlinePaymentSchema(), ensureCounterSaleSchema()]).catch(error => { schemasReady = undefined; throw error; });
  return schemasReady;
}

/** Permessi il cui ambito si restringe al membro dello staff collegato (come il ruolo STAFF della dashboard). */
const SCOPED_PERMISSIONS = new Set(["agenda.edit"]);

export async function operatorAllowed(device: StationDevice, operatorId: string | null | undefined, permission: string) {
  if (!operatorId) throw new OperationError("Operatore mancante.");
  const rows = await db.execute(sql`select name, permissions, admin, active, staff_member_id from station_operators where id=${operatorId} and business_id=${device.businessId}`);
  const op = rows.rows[0] as { name: string; permissions: string; admin: boolean; active: boolean; staff_member_id: string | null } | undefined;
  if (!op?.active) throw new OperationError("Operatore non valido o disattivato.");
  const permissions = JSON.parse(op.permissions || "[]") as string[];
  if (!op.admin && (permission === ADMIN || !permissions.includes(permission))) throw new OperationError(permission === ADMIN ? "Operazione riservata agli operatori amministratori." : "Permesso negato per questo operatore.");
  // Operatore collegato a un membro dello staff senza "agenda.all": solo i propri appuntamenti/assenze.
  const staffRestrictionId = !op.admin && op.staff_member_id && !permissions.includes("agenda.all") && SCOPED_PERMISSIONS.has(permission) ? op.staff_member_id : undefined;
  return { name: op.name, staffRestrictionId };
}

const parseResult = (value: string | null | undefined) => { try { return value ? JSON.parse(value) : undefined; } catch { return undefined; } };

type StoredOutcome = { ok: boolean; error: string | null; result: string | null };
const outcomeOf = (id: string, previous: StoredOutcome): OperationResult => {
  const result = parseResult(previous.result);
  return previous.ok ? { id, ok: true, ...(result !== undefined ? { result } : {}) } : { id, ok: false, error: previous.error ?? "Operazione rifiutata.", retry: false, ...(result !== undefined ? { result } : {}) };
};
/** Esito già registrato per questo id, solo se appartiene all'attività del dispositivo (un id di un'altra attività non rivela nulla). */
async function storedOutcome(device: StationDevice, id: string) {
  const done = await db.execute(sql`select ok, error, result from station_operations where id=${id} and business_id=${device.businessId}`);
  return done.rows[0] as StoredOutcome | undefined;
}
const pgError = (error: unknown) => {
  const e = error as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
  return { code: e?.code ?? e?.cause?.code, constraint: e?.constraint ?? e?.cause?.constraint };
};
/** Violazione della chiave primaria di station_operations: lo stesso id è stato registrato in parallelo (doppio invio). */
export const isDuplicateOperationId = (error: unknown) => { const { code, constraint } = pgError(error); return code === "23505" && constraint === "station_operations_pkey"; };
const DUPLICATE_ID_ERROR = "Dati in conflitto con lo stato attuale (id duplicato o riferimento non valido).";

/** Applica un'operazione in modo idempotente (stesso id → stessa risposta, nessun nuovo effetto). */
export async function applyOperation(device: StationDevice, op: StationOperation): Promise<OperationResult> {
  await ensureSchemas();
  const previous = await storedOutcome(device, op.id);
  if (previous) return outcomeOf(op.id, previous);
  try {
    const handler = HANDLERS[op.type];
    if (!handler) throw new OperationError(`Tipo di operazione non supportato: ${op.type}`);
    const operator = await operatorAllowed(device, op.operatorId, handler.permission);
    const actor: ActorContext = { businessId: device.businessId, actorUserId: null, actorLabel: `Postazione: ${device.name} · ${operator.name}`, ...(operator.staffRestrictionId ? { staffRestrictionId: operator.staffRestrictionId } : {}) };
    let businessInfo: { timezone: string; name: string; modules: string[] } | undefined;
    const business = async () => {
      if (!businessInfo) {
        const [row] = (await db.execute(sql`select name, timezone, enabled_modules from businesses where id=${device.businessId}`)).rows as { name: string; timezone: string; enabled_modules: string | null }[];
        businessInfo = { name: row?.name ?? "", timezone: row?.timezone ?? "Europe/Rome", modules: parseModules(row?.enabled_modules) };
      }
      return businessInfo;
    };
    const followUps: DeferredTask[] = [];
    const result = await db.transaction(async tx => {
      const value = await handler.run({ tx, options: { tx, defer: task => followUps.push(task) }, actor, device, op, business });
      const stored = value === undefined ? null : JSON.stringify(value);
      await tx.execute(sql`insert into station_operations(id,business_id,device_id,operator_id,type,ok,result) values(${op.id},${device.businessId},${device.id},${op.operatorId ?? null},${op.type},true,${stored})`);
      return value;
    });
    for (const task of followUps) await task().catch(error => console.error("Station follow-up failed", error));
    return { id: op.id, ok: true, ...(result !== undefined ? { result } : {}) };
  } catch (error) {
    // Doppio invio concorrente dello stesso id: l'altra richiesta ha già registrato l'esito → si restituisce quello.
    if (isDuplicateOperationId(error)) {
      const stored = await storedOutcome(device, op.id);
      return stored ? outcomeOf(op.id, stored) : { id: op.id, ok: false, error: DUPLICATE_ID_ERROR, retry: false };
    }
    const { code } = pgError(error);
    const constraint = code === "23505" || code === "23P01" || code === "23503" || code === "22P02" || code === "23514";
    const known = error instanceof OperationError || error instanceof DomainError || error instanceof z.ZodError || constraint;
    const message = error instanceof z.ZodError ? "Dati operazione non validi." : constraint ? DUPLICATE_ID_ERROR : error instanceof Error ? error.message : "Errore";
    if (!known) { console.error("Station operation failed", op.type, error); return { id: op.id, ok: false, error: "Errore temporaneo del server.", retry: true }; }
    const details = error instanceof DomainError && error.details !== undefined ? error.details : undefined;
    const inserted = await db.execute(sql`insert into station_operations(id,business_id,device_id,operator_id,type,ok,error,result) values(${op.id},${device.businessId},${device.id},${op.operatorId ?? null},${op.type},false,${message},${details === undefined ? null : JSON.stringify(details)}) on conflict(id) do nothing returning id`);
    if (!inserted.rows.length) {
      // Un invio parallelo dello stesso id ha già registrato un esito (anche positivo): vale quello.
      const stored = await storedOutcome(device, op.id);
      return stored ? outcomeOf(op.id, stored) : { id: op.id, ok: false, error: DUPLICATE_ID_ERROR, retry: false };
    }
    return { id: op.id, ok: false, error: message, retry: false, ...(details !== undefined ? { result: details } : {}) };
  }
}
