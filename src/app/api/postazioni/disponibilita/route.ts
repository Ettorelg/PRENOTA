import { and, eq, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db/client";
import { services } from "@/db/schema";
import { ensureServicePricingSchema } from "@/lib/ensure-service-pricing-schema";
import { authenticateStation } from "@/lib/stations/auth";
import { getPublicAvailability } from "@/modules/availability/application/public-availability";
import { zonedLocalToUtc } from "@/modules/availability/domain/timezone";

/** Orari liberi per servizio e giorno (stessa logica dell'agenda e della prenotazione online). */
export async function GET(request: NextRequest) {
  const device = await authenticateStation(request);
  if (device instanceof NextResponse) return device;
  await ensureServicePricingSchema();
  const params = request.nextUrl.searchParams;
  const serviceId = params.get("serviceId") ?? "", date = params.get("date") ?? "", staffId = params.get("staffId") ?? "", requested = Number(params.get("durationMinutes"));
  if (!/^[0-9a-f-]{36}$/i.test(serviceId) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "Parametri non validi.", slots: [] }, { status: 400 });
  const [service] = await db.select({ duration: services.durationMinutes, capacity: services.capacity }).from(services).where(and(eq(services.id, serviceId), eq(services.businessId, device.businessId), eq(services.active, true))).limit(1);
  if (!service) return NextResponse.json({ error: "Servizio non trovato.", slots: [] }, { status: 404 });
  const [business] = (await db.execute(sql`select timezone from businesses where id=${device.businessId}`)).rows as { timezone: string }[];
  const timezone = business?.timezone ?? "Europe/Rome";
  const durationMinutes = Number.isInteger(requested) && requested >= 5 && requested <= 480 ? requested : service.duration;
  const slots = await getPublicAvailability({ businessId: device.businessId, serviceId, date, durationMinutes, timezone, capacity: service.capacity });
  return NextResponse.json({
    date, timezone, durationMinutes,
    slots: (staffId ? slots.filter(slot => slot.staffId === staffId) : slots).map(slot => ({ ...slot, startsAt: zonedLocalToUtc(slot.localStart, timezone).toISOString() })),
  }, { headers: { "Cache-Control": "no-store" } });
}
