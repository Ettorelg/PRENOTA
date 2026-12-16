import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { ensureAdditionalServicesSchema } from "@/lib/ensure-additional-services-schema";
import { ensureFidelitySchema } from "@/lib/ensure-fidelity-schema";
import { ensureInventorySchema } from "@/lib/ensure-inventory-schema";
import { ensureStationSchema } from "./schema";

const money = (value: unknown) => Number(value ?? 0).toFixed(2);
const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : value ? new Date(String(value)).toISOString() : null);
type Row = Record<string, unknown>;

/** Istantanea completa per la postazione (vedi docs/API_POSTAZIONE.md). */
export async function stationSnapshot(businessId: string) {
  await Promise.all([ensureStationSchema(), ensureFidelitySchema(), ensureAdditionalServicesSchema(), ensureInventorySchema()]);
  const q = async (query: ReturnType<typeof sql>) => (await db.execute(query)).rows as Row[];
  const [business] = await q(sql`select id, name, slug, timezone, address, phone from businesses where id=${businessId}`);
  const [services, staff, operators, customers, appointments, fiscal] = await Promise.all([
    q(sql`select s.id, s.name, s.duration_minutes, s.price, s.active, c.name as category from services s left join service_categories c on c.id=s.category_id where s.business_id=${businessId} order by c.name nulls last, s.name`),
    q(sql`select id, name, title, active from staff_members where business_id=${businessId} order by name`),
    q(sql`select id, name, pin_salt, pin_hash, iterations, permissions, admin from station_operators where business_id=${businessId} and active order by name`),
    q(sql`select c.id, c.name, c.phone, c.email, coalesce(f.points,0) as points from customer_relations c left join fidelity_cards f on f.business_id=c.business_id and f.customer_relation_id=c.id where c.business_id=${businessId} order by c.name limit 20000`),
    q(sql`select a.id, a.staff_id, a.service_id, a.service_name, a.customer_relation_id, c.name as customer_name, c.phone as customer_phone, a.starts_at, a.ends_at, a.status, a.price, a.amount_paid, a.payment_status, a.notes, a.source,
      a.price::numeric + coalesce((select sum(x.price::numeric) from appointment_additional_services x where x.appointment_id=a.id),0) + coalesce((select sum(p.quantity*p.unit_price) from appointment_products p where p.appointment_id=a.id),0) as total
      from appointments a join customer_relations c on c.id=a.customer_relation_id
      where a.business_id=${businessId} and a.starts_at >= date_trunc('day', now() - interval '1 day') and a.starts_at < now() + interval '31 days'
      order by a.starts_at`),
    q(sql`select model, host, port, vat_code, verified from station_fiscal_settings where business_id=${businessId}`),
  ]);
  const f = fiscal[0];
  return {
    serverTime: new Date().toISOString(),
    business: business && { id: business.id, name: business.name, slug: business.slug, timezone: business.timezone, address: business.address ?? null, phone: business.phone ?? null },
    services: services.map(s => ({ id: s.id, name: s.name, durationMinutes: Number(s.duration_minutes), price: money(s.price), category: s.category ?? null, active: Boolean(s.active) })),
    staff: staff.map(s => ({ id: s.id, name: s.name, title: s.title ?? null, active: Boolean(s.active) })),
    operators: operators.map(o => ({ id: o.id, name: o.name, pinSalt: o.pin_salt, pinHash: o.pin_hash, iterations: Number(o.iterations), permissions: JSON.parse(String(o.permissions || "[]")) as string[], admin: Boolean(o.admin) })),
    customers: customers.map(c => ({ id: c.id, name: c.name, phone: c.phone ?? null, email: c.email ?? null, points: Number(c.points) })),
    appointments: appointments.map(a => ({ id: a.id, staffId: a.staff_id, serviceId: a.service_id, serviceName: a.service_name, customerId: a.customer_relation_id, customerName: a.customer_name, customerPhone: a.customer_phone ?? null, startsAt: iso(a.starts_at), endsAt: iso(a.ends_at), status: a.status, price: money(a.price), total: money(a.total), amountPaid: money(a.amount_paid), paymentStatus: a.payment_status, notes: a.notes ?? null, source: a.source })),
    fiscal: { model: f?.model ?? null, host: f?.host ?? null, port: f ? Number(f.port) : 80, vatCode: f?.vat_code ?? "1", verified: Boolean(f?.verified) },
  };
}
