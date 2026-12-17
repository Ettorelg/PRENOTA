import { and, asc, eq, gte, lt, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import { appointments, customerRelations, staffMembers } from "@/db/schema";
import { dashboardActor } from "@/lib/dashboard-actor";
import { zonedLocalToUtc } from "@/modules/availability/domain/timezone";

/** Contesto dell'app Staff: titolare = tutto il salone; operatore = solo il proprio profilo. */
export async function requireStaffApp() {
  const result = await dashboardActor();
  const isOwner = result.context.role === "OWNER";
  const [profile] = result.ownStaffId ? await db.select({ id: staffMembers.id, name: staffMembers.name, title: staffMembers.title }).from(staffMembers).where(eq(staffMembers.id, result.ownStaffId)).limit(1) : [];
  return { ...result, isOwner, profile };
}

export type StaffApp = Awaited<ReturnType<typeof requireStaffApp>>;

/** Filtro appuntamenti: l'operatore vede solo i propri (anche se senza profilo: nessuno). */
export function scopeCondition(app: StaffApp): SQL | undefined {
  if (app.isOwner) return undefined;
  return eq(appointments.staffId, app.actor.staffRestrictionId ?? "00000000-0000-0000-0000-000000000000");
}

export const todayIn = (timezone: string, date = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(date);
export function addDays(day: string, days: number) {
  const date = new Date(`${day}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export async function listWorkAppointments(app: StaffApp, fromDay: string, toDayExclusive: string, staffId?: string) {
  const tz = app.context.timezone;
  const conditions = [eq(appointments.businessId, app.context.businessId), gte(appointments.startsAt, zonedLocalToUtc(`${fromDay}T00:00`, tz)), lt(appointments.startsAt, zonedLocalToUtc(`${toDayExclusive}T00:00`, tz)), scopeCondition(app)];
  if (app.isOwner && staffId) conditions.push(eq(appointments.staffId, staffId));
  return db.select({
    id: appointments.id, startsAt: appointments.startsAt, endsAt: appointments.endsAt, status: appointments.status, serviceName: appointments.serviceName,
    notes: appointments.notes, staffId: appointments.staffId, staffName: staffMembers.name, customerName: customerRelations.name, customerPhone: customerRelations.phone,
  }).from(appointments)
    .innerJoin(customerRelations, eq(customerRelations.id, appointments.customerRelationId))
    .innerJoin(staffMembers, eq(staffMembers.id, appointments.staffId))
    .where(and(...conditions)).orderBy(asc(appointments.startsAt));
}

export const STATUS_LABEL: Record<string, string> = { BOOKED: "Prenotato", CONFIRMED: "Confermato", ARRIVED: "Arrivato", COMPLETED: "Completato", CANCELLED: "Annullato", NO_SHOW: "Non presentato" };
export const ACTION_LABEL: Record<string, string> = { ARRIVED: "Segna arrivato", COMPLETED: "Completato", NO_SHOW: "Non presentato" };

export function timeIn(date: Date, timezone: string) { return date.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: timezone }); }
export function dayLabel(day: string) { return new Date(`${day}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }); }
export function dayOf(date: Date, timezone: string) { return todayIn(timezone, date); }
/** Numero in formato wa.me (prefisso italiano se assente). */
export function whatsappNumber(phone: string) {
  const digits = phone.replace(/[^\d+]/g, "").replace(/^00/, "+");
  const plain = digits.replace(/^\+/, "");
  return digits.startsWith("+") ? plain : plain.length <= 10 ? `39${plain}` : plain;
}

/** Primo appuntamento attivo non ancora superato da oltre 15 minuti. */
export function nextAppointment<T extends { startsAt: Date }>(rows: T[], now = new Date()) {
  return rows.find(row => row.startsAt.getTime() + 15 * 60_000 >= now.getTime());
}
