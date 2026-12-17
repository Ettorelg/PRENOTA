import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { ensureFidelitySchema } from "@/lib/ensure-fidelity-schema";
import { ensureInventorySchema } from "@/lib/ensure-inventory-schema";
import { ensureAdditionalServicesSchema } from "@/lib/ensure-additional-services-schema";
import { ensurePaymentSchema } from "@/lib/ensure-payment-schema";
import { ensureCustomerExtrasSchema } from "@/lib/ensure-customer-extras-schema";
import { listConsents } from "@/lib/consents/service";
import { techEntries, techTypes } from "@/modules/customers/application/tech-card";
import { customerWallet } from "@/modules/wallet/application/wallet";

type Row = Record<string, unknown>;
const money = (value: unknown) => Number(value ?? 0).toFixed(2);
const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : value ? new Date(String(value)).toISOString() : null);

/** Scheda cliente completa per la postazione: anagrafica, storico appuntamenti, incassi, punti e riscatti. */
export async function stationCustomerHistory(businessId: string, customerId: string) {
  await Promise.all([ensurePaymentSchema(), ensureFidelitySchema(), ensureInventorySchema(), ensureAdditionalServicesSchema(), ensureCustomerExtrasSchema()]);
  const q = async (query: ReturnType<typeof sql>) => (await db.execute(query)).rows as Row[];
  const [customer] = await q(sql`select id, name, phone, email, notes, alert, user_id, created_at from customer_relations where id=${customerId} and business_id=${businessId}`);
  if (!customer) return null;
  const [appointments, payments, card, redemptions, tech, types, wallet, consents] = await Promise.all([
    q(sql`select a.id, a.staff_id, s.name as staff_name, a.service_id, a.service_name, a.starts_at, a.ends_at, a.status, a.price, a.amount_paid, a.payment_status, a.notes, a.source,
      a.price::numeric + coalesce((select sum(x.price::numeric) from appointment_additional_services x where x.appointment_id=a.id),0) + coalesce((select sum(p.quantity*p.unit_price) from appointment_products p where p.appointment_id=a.id),0) as total
      from appointments a left join staff_members s on s.id=a.staff_id where a.business_id=${businessId} and a.customer_relation_id=${customerId} order by a.starts_at desc limit 500`),
    q(sql`select p.id, p.appointment_id, p.amount, p.method, p.note, p.paid_at, p.reversal_of, p.reversed_at, p.reversal_reason from appointment_payments p join appointments a on a.id=p.appointment_id where p.business_id=${businessId} and a.customer_relation_id=${customerId} order by p.paid_at desc limit 500`),
    q(sql`select card_number, points, points_expires_at from fidelity_cards where business_id=${businessId} and customer_relation_id=${customerId}`),
    q(sql`select id, rule_id, appointment_id, points_spent, reward_type, reward_value, service_id, reversed_at, created_at from fidelity_redemptions where business_id=${businessId} and customer_relation_id=${customerId} order by created_at desc`),
    techEntries(businessId, customerId),
    techTypes(businessId),
    customerWallet(businessId, customerId),
    listConsents(businessId, { customerId, limit: 100 }),
  ]);
  const completed = appointments.filter(a => a.status === "COMPLETED");
  return {
    customer: { id: customer.id, name: customer.name, phone: customer.phone ?? null, email: customer.email ?? null, notes: customer.notes ?? null, alert: customer.alert || null, hasAccount: Boolean(customer.user_id), createdAt: iso(customer.created_at) },
    // v6: scheda tecnica e portafoglio (pacchetti, prepagate, gift card)
    techTypes: types, techEntries: tech, wallet,
    // v7: consensi informati firmati (testo completo da GET /api/postazioni/consensi/{id})
    consents: consents.map(c => ({ id: c.id, kind: c.kind, title: c.title, templateVersion: c.templateVersion, appointmentId: c.appointmentId, signerName: c.signerName, guardianName: c.guardianName, signedAt: c.signedAt })),
    summary: {
      appointments: appointments.length, completed: completed.length, noShow: appointments.filter(a => a.status === "NO_SHOW").length, cancelled: appointments.filter(a => a.status === "CANCELLED").length,
      spent: money(completed.reduce((sum, a) => sum + Number(a.total), 0)), paid: money(payments.reduce((sum, p) => sum + Number(p.amount), 0)),
      outstanding: money(completed.reduce((sum, a) => sum + Math.max(0, Number(a.total) - Number(a.amount_paid ?? 0)), 0)),
      lastVisit: iso(completed[0]?.starts_at), lastService: completed[0]?.service_name ?? null,
    },
    fidelity: card[0] ? { cardNumber: card[0].card_number, points: Number(card[0].points), pointsExpiresAt: iso(card[0].points_expires_at) } : { cardNumber: null, points: 0, pointsExpiresAt: null },
    appointments: appointments.map(a => ({ id: a.id, staffId: a.staff_id, staffName: a.staff_name ?? null, serviceId: a.service_id, serviceName: a.service_name, startsAt: iso(a.starts_at), endsAt: iso(a.ends_at), status: a.status, price: money(a.price), total: money(a.total), amountPaid: money(a.amount_paid), paymentStatus: a.payment_status, notes: a.notes ?? null, source: a.source })),
    payments: payments.map(p => ({ id: p.id, appointmentId: p.appointment_id, amount: money(p.amount), method: p.method, note: p.note ?? null, paidAt: iso(p.paid_at), reversalOf: p.reversal_of ?? null, reversedAt: iso(p.reversed_at), reversalReason: p.reversal_reason ?? null })),
    redemptions: redemptions.map(r => ({ id: r.id, ruleId: r.rule_id ?? null, appointmentId: r.appointment_id ?? null, pointsSpent: Number(r.points_spent), rewardType: r.reward_type, rewardValue: Number(r.reward_value), serviceId: r.service_id ?? null, reversed: Boolean(r.reversed_at), createdAt: iso(r.created_at) })),
  };
}
