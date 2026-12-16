import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { appointments, serviceCategories, services, staffMembers } from "@/db/schema";
import { buildReport } from "../domain/report";

/** Report incassi/esiti usato da /app/statistics e da GET /api/postazioni/report. */
export async function computeBusinessReport(input: { businessId: string; timezone: string; from?: string | null; to?: string | null; now?: Date }) {
  const { businessId } = input;
  const rows = await db.select({ id: appointments.id, customerId: appointments.customerRelationId, price: appointments.price, startsAt: appointments.startsAt, status: appointments.status, service: appointments.serviceName, categoryId: serviceCategories.id, category: serviceCategories.name, staff: staffMembers.name, staffId: staffMembers.id })
    .from(appointments)
    .innerJoin(staffMembers, and(eq(appointments.staffId, staffMembers.id), eq(staffMembers.businessId, businessId)))
    .innerJoin(services, and(eq(appointments.serviceId, services.id), eq(services.businessId, businessId)))
    .innerJoin(serviceCategories, and(eq(services.categoryId, serviceCategories.id), eq(serviceCategories.businessId, businessId)))
    .where(eq(appointments.businessId, businessId)).orderBy(asc(appointments.startsAt));
  return buildReport(rows, { from: input.from, to: input.to, timezone: input.timezone, now: input.now ?? new Date() });
}
