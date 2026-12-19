import { ensureCounterSaleSchema } from "@/lib/ensure-counter-sale-schema";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { bucketConfigured } from "@/lib/bucket";
import { BUSINESS_TYPES, OPTIONAL_MODULES, parseModules } from "@/lib/business-settings";
import { ensureBusinessProfileSchema } from "@/lib/ensure-business-profile-schema";
import { ensureAdditionalServicesSchema } from "@/lib/ensure-additional-services-schema";
import { ensureFidelitySchema } from "@/lib/ensure-fidelity-schema";
import { ensureInventorySchema } from "@/lib/ensure-inventory-schema";
import { ensurePaymentSchema } from "@/lib/ensure-payment-schema";
import { ensureOnlinePaymentSchema } from "@/lib/online-payments/schema";
import { accontiToFiscalize, onlineVoidTasks } from "@/lib/online-payments/fiscal";
import { ensureRescheduleSchema, expireStaleRescheduleRequests } from "@/lib/ensure-reschedule-schema";
import { ensureServicePricingSchema } from "@/lib/ensure-service-pricing-schema";
import { channelAvailability } from "@/lib/reminders/channels";
import { ensureReminderSchema } from "@/lib/reminders/schema";
import { getReminderSettings } from "@/lib/reminders/settings";
import { ensureCustomerExtrasSchema } from "@/lib/ensure-customer-extras-schema";
import { techTypes } from "@/modules/customers/application/tech-card";
import { ensureBusinessSettingsSchema } from "@/lib/ensure-business-settings-schema";
import { ensureConsentSchema } from "@/lib/consents/schema";
import { consentTemplates } from "@/lib/consents/service";
import { categoryProfile } from "@/lib/categories/catalogue";
import { ensurePetSchema } from "@/lib/pets/schema";
import { boardingSettings, listPets, listStays, sizePrices } from "@/lib/pets/service";
import { addDays } from "@/lib/pets/domain";
import { parseVocabularyOverrides, vocabularyFor } from "@/lib/categories/vocabulary";

/** Categoria dell'attività per la postazione (null se non scelta). */
function categoryInfo(business: Record<string, unknown> | undefined) {
  const p = categoryProfile(business?.business_category);
  return p ? { key: p.category, label: p.label, color: p.color, consentKinds: p.consentKinds } : null;
}
import { walletSnapshot } from "@/modules/wallet/application/wallet";
import { planLimits } from "@/lib/billing/service";
import { ensureStationSchema } from "./schema";

const money = (value: unknown) => Number(value ?? 0).toFixed(2);
const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : value ? new Date(String(value)).toISOString() : null);
type Row = Record<string, unknown>;

/** Istantanea completa per la postazione (vedi docs/API_POSTAZIONE.md). */
export async function stationSnapshot(businessId: string) {
  await Promise.all([ensureStationSchema(), ensurePaymentSchema(), ensureFidelitySchema(), ensureAdditionalServicesSchema(), ensureInventorySchema(), ensureServicePricingSchema(), ensureRescheduleSchema(), ensureReminderSchema(), ensureBusinessProfileSchema(), ensureCustomerExtrasSchema(), ensureBusinessSettingsSchema(), ensureConsentSchema(), ensurePetSchema(), ensureOnlinePaymentSchema(), ensureCounterSaleSchema()]);
  await expireStaleRescheduleRequests(businessId);
  const q = async (query: ReturnType<typeof sql>) => (await db.execute(query)).rows as Row[];
  // Moduli disponibili limitati dal piano dell'abbonamento (la postazione nasconde quelli non inclusi).
  const limits = await planLimits(businessId);
  const [business] = await q(sql`select id, name, slug, timezone, address, city, postal_code, phone, email, description, website, instagram, logo_key, cover_key, gallery_keys, business_type, enabled_modules, business_category, vocabulary_overrides from businesses where id=${businessId}`);
  const [services, staff, operators, customers, appointments, fiscal, closings] = await Promise.all([
    q(sql`select s.id, s.name, s.description, s.category_id, s.duration_minutes, s.price, s.repeat_price, s.repeat_price_enabled, s.repeat_duration_minutes, s.online_bookable, s.capacity, s.waitlist_enabled, s.waitlist_confirmation_minutes, s.adds_duration, s.additional_service_mode, s.active, s.requires_consent, s.consent_kind, c.name as category,
      coalesce((select json_agg(x.additional_service_id) from service_additional_compatibilities x where x.primary_service_id=s.id), '[]'::json) as compatible_ids from services s left join service_categories c on c.id=s.category_id where s.business_id=${businessId} order by c.name nulls last, s.name`),
    q(sql`select id, name, title, active from staff_members where business_id=${businessId} order by name`),
    q(sql`select id, name, pin_salt, pin_hash, iterations, permissions, admin, staff_member_id from station_operators where business_id=${businessId} and active order by name`),
    q(sql`select c.id, c.name, c.phone, c.email, c.notes, c.alert, coalesce(f.points,0) as points, c.reminders_opt_out_at from customer_relations c left join fidelity_cards f on f.business_id=c.business_id and f.customer_relation_id=c.id where c.business_id=${businessId} order by c.name limit 20000`),
    q(sql`select a.id, a.staff_id, a.service_id, a.service_name, a.customer_relation_id, a.pet_id, c.name as customer_name, c.phone as customer_phone, a.starts_at, a.ends_at, a.status, a.price, a.amount_paid, a.payment_status, a.notes, a.source, a.version, a.updated_at, a.duration_minutes, a.online_payment_status, a.online_paid_cents, a.online_refunded_cents, a.online_fiscalized_at, a.online_fiscal_mode, a.online_fiscal_doc, exists(select 1 from consent_records cr where cr.business_id=a.business_id and cr.appointment_id=a.id) as consent_signed,
      a.price::numeric + coalesce((select sum(x.price::numeric) from appointment_additional_services x where x.appointment_id=a.id),0) + coalesce((select sum(p.quantity*p.unit_price) from appointment_products p where p.appointment_id=a.id),0) as total
      from appointments a join customer_relations c on c.id=a.customer_relation_id
      where a.business_id=${businessId} and a.starts_at >= date_trunc('day', now() - interval '1 day') and a.starts_at < now() + interval '31 days'
      order by a.starts_at`),
    q(sql`select model, host, port, vat_code, verified from station_fiscal_settings where business_id=${businessId}`),
    q(sql`select id, device_id, outcome, z_number, to_char(closing_date,'YYYY-MM-DD') as closing_date, total, receipts_count, created_at from fiscal_closings where business_id=${businessId} order by created_at desc limit 10`),
  ]);
  // v11: vendite al banco di ieri e oggi (storico scontrini della postazione, storno)
  const counterSales = await q(sql`select s.id, s.customer_relation_id, c.name as customer_name, s.total, s.method, s.sold_by, s.created_at, s.voided_at, s.void_reason, s.fidelity_points,
      coalesce((select json_agg(json_build_object('lineId', l.id, 'productId', l.product_id, 'description', l.description, 'quantity', l.quantity, 'unitPrice', l.unit_price)) from counter_sale_lines l where l.sale_id=s.id), '[]'::json) as lines
    from counter_sales s left join customer_relations c on c.id=s.customer_relation_id
    where s.business_id=${businessId} and s.created_at >= date_trunc('day', now() - interval '1 day') order by s.created_at desc limit 500`);
  const appointmentIds = appointments.map(a => String(a.id));
  const [categories, staffServices, hours, absences, extras, products, requests, waitlist, invCategories, invProducts, fidelity, rules, promotions, occurrences, productLinks, categoryLinks, categoryGroupLinks, movements, broadcasts] = await Promise.all([
    q(sql`select id, name, sort_order, active from service_categories where business_id=${businessId} order by sort_order, name`),
    q(sql`select staff_id, service_id from staff_services where business_id=${businessId}`),
    q(sql`select id, staff_id, weekday, start_minutes, end_minutes from working_hours where business_id=${businessId} order by staff_id, weekday, start_minutes`),
    q(sql`select id, staff_id, starts_at, ends_at, reason from staff_absences where business_id=${businessId} and ends_at > now() - interval '1 day' and starts_at < now() + interval '60 days' order by starts_at`),
    appointmentIds.length ? q(sql`select id, appointment_id, service_id, service_name, duration_minutes, price from appointment_additional_services where business_id=${businessId} and appointment_id in (select a.id from appointments a where a.business_id=${businessId} and a.starts_at >= date_trunc('day', now() - interval '1 day') and a.starts_at < now() + interval '31 days') order by created_at`) : Promise.resolve([]),
    appointmentIds.length ? q(sql`select id, appointment_id, product_id, description, quantity, unit_price from appointment_products where business_id=${businessId} and appointment_id in (select a.id from appointments a where a.business_id=${businessId} and a.starts_at >= date_trunc('day', now() - interval '1 day') and a.starts_at < now() + interval '31 days') order by created_at`) : Promise.resolve([]),
    q(sql`select r.id, r.appointment_id, r.proposed_staff_id, r.proposed_starts_at, r.proposed_ends_at, r.proposer_type, r.expires_at, r.created_at from appointment_reschedule_requests r where r.business_id=${businessId} and r.status='PENDING' order by r.created_at`),
    q(sql`select w.id, w.service_id, w.staff_id, w.customer_relation_id, w.customer_name, w.email, w.phone, w.starts_at, w.requested_day, w.any_staff, w.status, w.offer_expires_at, w.created_at from service_waitlist w where w.business_id=${businessId} and w.status in ('WAITING','OFFERED') order by w.created_at`),
    q(sql`select id, name from inventory_categories where business_id=${businessId} order by name`),
    q(sql`select id, category_id, name, sku, sale_price, stock, minimum_stock from inventory_products where business_id=${businessId} order by name`),
    q(sql`select award_mode, spend_cents, points_award, points_validity_months, allow_reward_stacking from fidelity_settings where business_id=${businessId}`),
    q(sql`select id, points, type, value, service_id from fidelity_rules where business_id=${businessId} order by points`),
    q(sql`select id, service_id, discount_percent, starts_at, ends_at from fidelity_promotions where business_id=${businessId} and ends_at > now() order by starts_at`),
    q(sql`select id, service_id, staff_id, starts_at, ends_at, capacity from service_occurrences where business_id=${businessId} and active and starts_at >= date_trunc('day', now() - interval '1 day') and starts_at < now() + interval '61 days' order by starts_at`),
    q(sql`select product_id, service_id, quantity from inventory_product_services where business_id=${businessId}`),
    q(sql`select inventory_category_id, service_id from inventory_category_services where business_id=${businessId}`),
    q(sql`select inventory_category_id, service_category_id from inventory_category_service_categories where business_id=${businessId}`),
    q(sql`select id, product_id, quantity, reason, note, created_at from inventory_movements where business_id=${businessId} order by created_at desc limit 50`),
    q(sql`select id, promotion_id, status, recipient_count, success_count, failure_count, sent_at, created_at from promotion_broadcasts where business_id=${businessId} order by created_at desc limit 20`),
  ]);
  const petCategory = categoryProfile(business?.business_category)?.pet ?? null;
  const today = new Date().toISOString().slice(0, 10);
  const [pets, sizes, boarding, stays] = await Promise.all([
    listPets(businessId, { includeInactive: true }), sizePrices(businessId), boardingSettings(businessId),
    petCategory?.kind === "BOARDING" ? listStays(businessId, { from: addDays(today, -7), to: addDays(today, 62) }) : Promise.resolve([]),
  ]);
  const [reminderSettings, reminderChannels, reminderRows, wallet, technicalTypes, consentTpls] = await Promise.all([
    getReminderSettings(businessId),
    channelAvailability(businessId),
    q(sql`select l.appointment_id, l.kind, l.channel, l.status, l.detail, l.created_at, l.sent_at from reminder_log l join appointments a on a.id=l.appointment_id and a.starts_at=l.appointment_starts_at
      where l.business_id=${businessId} and a.starts_at >= date_trunc('day', now() - interval '1 day') and a.starts_at < now() + interval '31 days' order by l.created_at`),
    walletSnapshot(businessId),
    techTypes(businessId),
    consentTemplates(businessId),
  ]);
  const remindersBy = reminderRows.reduce<Record<string, Row[]>>((acc, row) => { (acc[String(row.appointment_id)] ??= []).push(row); return acc; }, {});
  const byAppointment = <T,>(rows: Row[], map: (row: Row) => T) => rows.reduce<Record<string, T[]>>((acc, row) => { (acc[String(row.appointment_id)] ??= []).push(map(row)); return acc; }, {});
  const extrasBy = byAppointment(extras, x => ({ id: x.id, serviceId: x.service_id ?? null, serviceName: x.service_name, durationMinutes: Number(x.duration_minutes), price: money(x.price) }));
  const productsBy = byAppointment(products, p => ({ id: p.id, productId: p.product_id ?? null, description: p.description, quantity: Number(p.quantity), unitPrice: money(p.unit_price) }));
  const fs = fidelity[0];
  const f = fiscal[0];
  return {
    serverTime: new Date().toISOString(),
    business: business && { id: business.id, name: business.name, slug: business.slug, timezone: business.timezone, address: business.address ?? null, phone: business.phone ?? null, bookingUrl: `${(process.env.APP_URL ?? "https://prenota.alphasystemsrl.it").replace(/\/$/, "")}/s/${business.slug}` },
    services: services.map(s => ({ id: s.id, name: s.name, durationMinutes: Number(s.duration_minutes), price: money(s.price), category: s.category ?? null, active: Boolean(s.active),
      categoryId: s.category_id, description: s.description ?? null, repeatPrice: s.repeat_price == null ? null : money(s.repeat_price), repeatPriceEnabled: Boolean(s.repeat_price_enabled), repeatDurationMinutes: s.repeat_duration_minutes == null ? null : Number(s.repeat_duration_minutes),
      onlineBookable: Boolean(s.online_bookable), capacity: Number(s.capacity), waitlistEnabled: Boolean(s.waitlist_enabled), waitlistConfirmationMinutes: Number(s.waitlist_confirmation_minutes), addsDuration: Boolean(s.adds_duration), additionalServiceMode: s.additional_service_mode, compatibleServiceIds: (s.compatible_ids ?? []) as string[],
      requiresConsent: Boolean(s.requires_consent), consentKind: (s.consent_kind as string | null) ?? null })),
    serviceCategories: categories.map(c => ({ id: c.id, name: c.name, sortOrder: Number(c.sort_order), active: Boolean(c.active) })),
    staffServices: staffServices.map(x => ({ staffId: x.staff_id, serviceId: x.service_id })),
    workingHours: hours.map(h => ({ id: h.id, staffId: h.staff_id, weekday: Number(h.weekday), startMinutes: Number(h.start_minutes), endMinutes: Number(h.end_minutes) })),
    absences: absences.map(a => ({ id: a.id, staffId: a.staff_id, startsAt: iso(a.starts_at), endsAt: iso(a.ends_at), reason: a.reason ?? null })),
    serviceOccurrences: occurrences.map(o => ({ id: o.id, serviceId: o.service_id, staffId: o.staff_id, startsAt: iso(o.starts_at), endsAt: iso(o.ends_at), capacity: Number(o.capacity) })),
    rescheduleRequests: requests.map(r => ({ id: r.id, appointmentId: r.appointment_id, proposedStaffId: r.proposed_staff_id, proposedStartsAt: iso(r.proposed_starts_at), proposedEndsAt: iso(r.proposed_ends_at), proposerType: r.proposer_type, expiresAt: iso(r.expires_at), createdAt: iso(r.created_at) })),
    waitlist: waitlist.map(w => ({ id: w.id, serviceId: w.service_id, staffId: w.staff_id, customerId: w.customer_relation_id ?? null, customerName: w.customer_name, email: w.email, phone: w.phone ?? null, startsAt: iso(w.starts_at), requestedDay: w.requested_day ?? null, anyStaff: Boolean(w.any_staff), status: w.status, offerExpiresAt: iso(w.offer_expires_at), createdAt: iso(w.created_at) })),
    inventory: {
      enabled: parseModules(business?.enabled_modules as string | null).includes("INVENTORY"),
      categories: invCategories.map(c => ({ id: c.id, name: c.name })),
      products: invProducts.map(p => ({ id: p.id, categoryId: p.category_id ?? null, name: p.name, sku: p.sku ?? null, salePrice: money(p.sale_price), stock: Number(p.stock), minimumStock: Number(p.minimum_stock) })),
      productServices: productLinks.map(l => ({ productId: l.product_id, serviceId: l.service_id, quantity: Number(l.quantity) })),
      categoryServices: categoryLinks.map(l => ({ inventoryCategoryId: l.inventory_category_id, serviceId: l.service_id })),
      categoryServiceCategories: categoryGroupLinks.map(l => ({ inventoryCategoryId: l.inventory_category_id, serviceCategoryId: l.service_category_id })),
      movements: movements.map(x => ({ id: x.id, productId: x.product_id, quantity: Number(x.quantity), reason: x.reason, note: x.note ?? null, createdAt: iso(x.created_at) })),
    },
    fidelity: {
      settings: fs ? { awardMode: fs.award_mode, spendCents: Number(fs.spend_cents), pointsAward: Number(fs.points_award), pointsValidityMonths: Number(fs.points_validity_months), allowRewardStacking: Boolean(fs.allow_reward_stacking) } : null,
      rules: rules.map(r => ({ id: r.id, points: Number(r.points), type: r.type, value: Number(r.value), serviceId: r.service_id ?? null })),
      promotions: promotions.map(p => ({ id: p.id, serviceId: p.service_id, discountPercent: Number(p.discount_percent), startsAt: iso(p.starts_at), endsAt: iso(p.ends_at) })),
      broadcasts: broadcasts.map(b => ({ id: b.id, promotionId: b.promotion_id ?? null, status: b.status, recipients: Number(b.recipient_count), sent: Number(b.success_count), failed: Number(b.failure_count), sentAt: iso(b.sent_at), createdAt: iso(b.created_at) })),
    },
    staff: staff.map(s => ({ id: s.id, name: s.name, title: s.title ?? null, active: Boolean(s.active) })),
    operators: operators.map(o => ({ id: o.id, name: o.name, pinSalt: o.pin_salt, pinHash: o.pin_hash, iterations: Number(o.iterations), permissions: JSON.parse(String(o.permissions || "[]")) as string[], admin: Boolean(o.admin), staffId: o.staff_member_id ?? null })),
    customers: customers.map(c => ({ id: c.id, name: c.name, phone: c.phone ?? null, email: c.email ?? null, points: Number(c.points), notes: c.notes ?? null, remindersOptOut: c.reminders_opt_out_at != null, alert: c.alert || null })),
    appointments: appointments.map(a => ({ id: a.id, staffId: a.staff_id, serviceId: a.service_id, serviceName: a.service_name, customerId: a.customer_relation_id, customerName: a.customer_name, customerPhone: a.customer_phone ?? null, startsAt: iso(a.starts_at), endsAt: iso(a.ends_at), status: a.status, price: money(a.price), total: money(a.total), amountPaid: money(a.amount_paid), paymentStatus: a.payment_status, notes: a.notes ?? null, source: a.source,
      version: Number(a.version), updatedAt: iso(a.updated_at), durationMinutes: Number(a.duration_minutes), petId: (a.pet_id as string | null) ?? null, extras: extrasBy[String(a.id)] ?? [], products: productsBy[String(a.id)] ?? [], consentSigned: Boolean(a.consent_signed),
      reminders: (remindersBy[String(a.id)] ?? []).map(r => ({ kind: r.kind, channel: r.channel, status: r.status, detail: r.detail ?? null, at: iso(r.sent_at ?? r.created_at) })),
      // aggiunte compatibili (apiVersion 9): pagamento online (Stripe). onlineToFiscalize = parte prepagata ancora da
      // registrare sullo scontrino come "pagamento elettronico" (0 dopo il primo scontrino emesso o incerto).
      ...onlineFields(a) })),
    // aggiunta compatibile (apiVersion 4): promemoria clienti
    reminders: { settings: reminderSettings, available: reminderChannels },
    // aggiunte compatibili (apiVersion 5): profilo pubblico, moduli, caricamento immagini
    profile: business ? { name: business.name, address: business.address ?? null, city: business.city ?? null, postalCode: business.postal_code ?? null, phone: business.phone ?? null, email: business.email ?? null,
      description: business.description ?? null, website: business.website ?? null, instagram: business.instagram ?? null, logoKey: business.logo_key || null, coverKey: business.cover_key || null,
      galleryKeys: String(business.gallery_keys ?? "").split(",").map(k => k.trim()).filter(Boolean), mediaUploads: bucketConfigured() } : null,
    modules: { businessType: business?.business_type ?? "BEAUTY", enabled: parseModules(business?.enabled_modules as string | null).filter(module => limits.modules.includes(module)), available: OPTIONAL_MODULES.filter(module => limits.modules.includes(module)), businessTypes: BUSINESS_TYPES },
    // aggiunte compatibili (apiVersion 6): avviso cliente, scheda tecnica (tipi), pacchetti, prepagate, gift card
    wallet,
    techTypes: technicalTypes,
    // aggiunte compatibili (apiVersion 7): categoria, vocabolario, modelli di consenso informato
    category: categoryInfo(business),
    labels: vocabularyFor({ category: business?.business_category as string | null, businessType: business?.business_type as string | null, overrides: parseVocabularyOverrides(business?.vocabulary_overrides) }),
    consentTemplates: consentTpls.map(t => ({ id: t.id, kind: t.kind, version: t.version, title: t.title, body: t.body, questions: t.questions, privacyNotice: t.privacyNotice })),
    // aggiunte compatibili (apiVersion 8): animali, prezzi per taglia, pensione
    pets: pets.map(p => ({ id: p.id, customerId: p.customerId, name: p.name, species: p.species, breed: p.breed, size: p.size, weightKg: p.weightKg, sex: p.sex, birthDate: p.birthDate, coatType: p.coatType, microchip: p.microchip,
      behaviourNotes: p.behaviourNotes, alert: p.alert, photoKey: p.photoKey, vaccinationDate: p.vaccinationDate, antiparasiticDate: p.antiparasiticDate, recallWeeks: p.recallWeeks, active: p.active, lastVisit: p.lastVisit, nextRecall: p.nextRecall })),
    petMode: petCategory ? { kind: petCategory.kind, requirePet: petCategory.kind === "GROOMING", defaultRecallWeeks: petCategory.recallWeeks } : null,
    serviceSizes: Object.entries(sizes).flatMap(([serviceId, list]) => list.map(v => ({ serviceId, size: v.size, durationMinutes: v.durationMinutes, price: v.price.toFixed(2) }))),
    boarding: petCategory?.kind === "BOARDING" ? { settings: boarding, stays } : null,
    // aggiunta compatibile (apiVersion 11): vendite al banco recenti (storno, storico scontrini)
    counterSales: counterSales.map(s => ({ id: s.id, customerId: s.customer_relation_id ?? null, customerName: s.customer_name ?? null, total: money(s.total), method: s.method, soldBy: s.sold_by ?? null, createdAt: iso(s.created_at),
      voidedAt: iso(s.voided_at), voidReason: s.void_reason ?? null, fidelityPoints: Number(s.fidelity_points ?? 0),
      lines: ((s.lines ?? []) as { lineId: string; productId: string | null; description: string; quantity: number; unitPrice: string | number }[]).map(l => ({ ...l, quantity: Number(l.quantity), unitPrice: money(l.unitPrice) })) })),
    // aggiunte compatibili (apiVersion 12): scontrini acconto dei pagamenti online e annulli da fare dopo un rimborso
    onlineAcconti: await accontiToFiscalize(db, businessId),
    onlineVoidTasks: await onlineVoidTasks(db, businessId),
    apiVersion: 12,
    fiscal: { model: f?.model ?? null, host: f?.host ?? null, port: f ? Number(f.port) : 80, vatCode: f?.vat_code ?? "1", verified: Boolean(f?.verified),
      // aggiunta compatibile (apiVersion 3): ultime 10 chiusure Z di tutte le postazioni
      closings: closings.map(c => ({ id: c.id, deviceId: c.device_id, outcome: c.outcome, zNumber: c.z_number == null ? null : Number(c.z_number), closingDate: c.closing_date, total: money(c.total), receiptsCount: Number(c.receipts_count), createdAt: iso(c.created_at) })) },
  };
}

/** Campi v9 del pagamento online di un appuntamento (importi come stringhe "0.00"). */
export function onlineFields(a: Record<string, unknown>) {
  const net = Math.max(0, Number(a.online_paid_cents ?? 0) - Number(a.online_refunded_cents ?? 0));
  const status = (a.online_payment_status as string | null) ?? null;
  const counted = status === "PAID" || status === "PARTIALLY_REFUNDED";
  return {
    onlinePaymentStatus: status,
    onlinePaid: (counted ? net / 100 : 0).toFixed(2),
    onlineToFiscalize: (counted && !a.online_fiscalized_at ? net / 100 : 0).toFixed(2),
    // v12: parte online già documentata con lo scontrino acconto (in cassa lo scontrino copre solo il resto) e suo numero
    onlineAccontoFiscalized: (counted && a.online_fiscalized_at && a.online_fiscal_mode === "ACCONTO" ? net / 100 : 0).toFixed(2),
    onlineAccontoDocument: a.online_fiscal_mode === "ACCONTO" ? (a.online_fiscal_doc as string | null) ?? null : null,
  };
}
