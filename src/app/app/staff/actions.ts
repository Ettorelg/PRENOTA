"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db/client";
import { serviceCategories, services, staffMembers, staffServices, workingHours } from "@/db/schema";
import { requireBusinessContext } from "@/lib/business-context";
import { issueStaffInvitation } from "@/lib/staff-invitations";
import { addStaffAbsence, assignServiceToStaff, createStaffMember as createStaff, deleteStaffMember as deleteStaff, removeServiceFromStaff, revokeStaffAccess as revokeAccess, saveWorkingDay as saveDay, updateStaffMember as updateStaff } from "@/modules/staff/application/staff";
import { DomainError, type ActorContext } from "@/modules/shared/application/actor";
import { assertStaffLimit } from "@/lib/billing/service";
import { PlanLimitError } from "@/lib/billing/state";
import { parseTimeToMinutes } from "@/modules/availability/domain/time-slots";
import { validateDailyShifts } from "@/modules/availability/domain/staff-shifts";
import { zonedLocalToUtc } from "@/modules/availability/domain/timezone";

const weekdayValues = [1, 2, 3, 4, 5, 6, 0];

function ownerOnly(role: string) {
  if (role !== "OWNER") throw new Error("Operazione riservata al titolare.");
}

const actorOf = (context: { businessId: string; user: { id: string; name?: string | null; email: string } }): ActorContext => ({ businessId: context.businessId, actorUserId: context.user.id, actorLabel: context.user.name || context.user.email });

function refreshStaffPages() {
  revalidatePath("/app/staff");
  revalidatePath("/s/[slug]", "page");
}

export async function createStaffMember(formData: FormData) {
  const context = await requireBusinessContext(); ownerOnly(context.role);
  const input = z.object({
    name: z.string().trim().min(2).max(100),
    title: z.string().trim().max(80).optional(),
    email: z.string().trim().email().optional(),
  }).parse({ name: formData.get("name"), title: formData.get("title") || undefined, email: formData.get("email") || undefined });
  let staffId: string;
  try { ({ staffId } = await createStaff(actorOf(context), { name: input.name, title: input.title, locationId: context.locationId })); }
  catch (error) { if (error instanceof DomainError) redirect(`/app/staff?errore=${encodeURIComponent(error.message)}`); throw error; }
  if (input.email) await issueStaffInvitation({ businessId: context.businessId, businessName: context.businessName, staffId, email: input.email, createdBy: context.user.id });
  refreshStaffPages();
}

export async function inviteStaffMember(formData: FormData) {
  const context = await requireBusinessContext(); ownerOnly(context.role);
  const input = z.object({ staffId: z.string().uuid(), email: z.string().trim().email() })
    .parse({ staffId: formData.get("staffId"), email: formData.get("email") });
  const [staff] = await db.select({ id: staffMembers.id, userId: staffMembers.userId }).from(staffMembers)
    .where(and(eq(staffMembers.id, input.staffId), eq(staffMembers.businessId, context.businessId), eq(staffMembers.active, true))).limit(1);
  if (!staff) throw new Error("Operatore non valido.");
  if (staff.userId) throw new Error("Questo operatore possiede già un account collegato.");
  const result = await issueStaffInvitation({ businessId: context.businessId, businessName: context.businessName, staffId: staff.id, email: input.email, createdBy: context.user.id });
  refreshStaffPages();
  // Il link viene mostrato al titolare una sola volta, da condividere anche via WhatsApp se l'email non arriva.
  redirect(`/app/staff?invito=${encodeURIComponent(result.invitationUrl)}&inviato=${result.sent ? "1" : "0"}#staff-invite-link`);
}

export async function revokeStaffAccess(formData: FormData) {
  const context = await requireBusinessContext(); ownerOnly(context.role);
  const staffId = z.string().uuid().parse(formData.get("staffId"));
  await revokeAccess(actorOf(context), { staffId });
  refreshStaffPages();
}

export async function createOwnerStaffProfile() {
  const context = await requireBusinessContext(); ownerOnly(context.role);
  const [existing] = await db.select({ id: staffMembers.id }).from(staffMembers)
    .where(and(eq(staffMembers.businessId, context.businessId), eq(staffMembers.userId, context.user.id))).limit(1);
  try { await assertStaffLimit(context.businessId); } catch (error) { if (error instanceof PlanLimitError) redirect(`/app/staff?errore=${encodeURIComponent(error.message)}`); throw error; }
  if (existing) {
    await db.update(staffMembers).set({ active: true, locationId: context.locationId, updatedAt: new Date() }).where(eq(staffMembers.id, existing.id));
  } else {
    const name = context.user.name?.trim() || context.user.email.split("@")[0];
    await db.insert(staffMembers).values({ businessId: context.businessId, locationId: context.locationId, userId: context.user.id, name, title: "Titolare" });
  }
  refreshStaffPages();
}

export async function updateStaffMember(formData: FormData) {
  const context = await requireBusinessContext(); ownerOnly(context.role);
  const input = z.object({ id: z.string().uuid(), name: z.string().trim().min(2).max(100), title: z.string().trim().max(80).optional() })
    .parse({ id: formData.get("id"), name: formData.get("name"), title: formData.get("title") || undefined });
  await updateStaff(actorOf(context), { staffId: input.id, name: input.name, title: input.title });
  refreshStaffPages();
}

export async function deleteStaffMember(formData: FormData) {
  const context = await requireBusinessContext(); ownerOnly(context.role);
  const id = z.string().uuid().parse(formData.get("id"));
  await deleteStaff(actorOf(context), { staffId: id });
  refreshStaffPages();
}

export async function assignService(formData: FormData) {
  const context = await requireBusinessContext(); ownerOnly(context.role);
  const input = z.object({ staffId: z.string().uuid(), serviceId: z.string().uuid() })
    .parse({ staffId: formData.get("staffId"), serviceId: formData.get("serviceId") });
  await assignServiceToStaff(actorOf(context), input);
  refreshStaffPages();
}

export async function removeAssignedService(formData: FormData) {
  const context = await requireBusinessContext(); ownerOnly(context.role);
  const input = z.object({ staffId: z.string().uuid(), serviceId: z.string().uuid() })
    .parse({ staffId: formData.get("staffId"), serviceId: formData.get("serviceId") });
  await removeServiceFromStaff(actorOf(context), input);
  refreshStaffPages();
}

export async function assignCategory(formData: FormData) {
  const context = await requireBusinessContext(); ownerOnly(context.role);
  const input = z.object({ staffId: z.string().uuid(), categoryId: z.string().uuid() })
    .parse({ staffId: formData.get("staffId"), categoryId: formData.get("categoryId") });
  const [staff] = await db.select({ id: staffMembers.id }).from(staffMembers)
    .where(and(eq(staffMembers.id, input.staffId), eq(staffMembers.businessId, context.businessId), eq(staffMembers.active, true))).limit(1);
  const [category] = await db.select({ id: serviceCategories.id }).from(serviceCategories)
    .where(and(eq(serviceCategories.id, input.categoryId), eq(serviceCategories.businessId, context.businessId), eq(serviceCategories.active, true))).limit(1);
  if (!staff || !category) throw new Error("Operatore o categoria non valida.");
  const categoryServices = await db.select({ id: services.id }).from(services)
    .where(and(eq(services.businessId, context.businessId), eq(services.categoryId, input.categoryId), eq(services.active, true)));
  if (categoryServices.length) await db.insert(staffServices).values(categoryServices.map((service) => ({ staffId: staff.id, serviceId: service.id, businessId: context.businessId }))).onConflictDoNothing();
  refreshStaffPages();
}

function parseWorkingHours(formData: FormData) {
  const input = z.object({ weekday: z.coerce.number().int().min(0).max(6), start: z.string(), end: z.string() })
    .parse({ weekday: formData.get("weekday"), start: formData.get("start"), end: formData.get("end") });
  const startMinutes = parseTimeToMinutes(input.start);
  const endMinutes = parseTimeToMinutes(input.end);
  if (endMinutes <= startMinutes) throw new Error("La fine del turno deve essere successiva all’inizio.");
  return { weekday: weekdayValues[input.weekday], startMinutes, endMinutes };
}

async function assertWorkingHoursAvailable(businessId: string, staffId: string, input: { weekday: number; startMinutes: number; endMinutes: number }, excludeId?: string) {
  const existing = await db.select({ id: workingHours.id, startMinutes: workingHours.startMinutes, endMinutes: workingHours.endMinutes })
    .from(workingHours).where(and(eq(workingHours.businessId, businessId), eq(workingHours.staffId, staffId), eq(workingHours.weekday, input.weekday)));
  validateDailyShifts([...existing.filter((slot) => slot.id !== excludeId).map(({ startMinutes, endMinutes }) => ({ startMinutes, endMinutes })), { startMinutes: input.startMinutes, endMinutes: input.endMinutes }]);
}

export async function saveWorkingDay(formData: FormData) {
  const context = await requireBusinessContext(); ownerOnly(context.role);
  const input = z.object({ staffId: z.string().uuid(), weekday: z.coerce.number().int().min(0).max(6), firstStart: z.string(), firstEnd: z.string(), secondStart: z.string().optional(), secondEnd: z.string().optional() }).parse({
    staffId: formData.get("staffId"), weekday: formData.get("weekday"), firstStart: formData.get("firstStart"), firstEnd: formData.get("firstEnd"), secondStart: formData.get("secondStart") || undefined, secondEnd: formData.get("secondEnd") || undefined,
  });
  if (Boolean(input.secondStart) !== Boolean(input.secondEnd)) throw new Error("Completa sia inizio sia fine del secondo turno.");
  await saveDay(actorOf(context), { staffId: input.staffId, weekday: weekdayValues[input.weekday], shifts: [
    { startMinutes: parseTimeToMinutes(input.firstStart), endMinutes: parseTimeToMinutes(input.firstEnd) },
    ...(input.secondStart && input.secondEnd ? [{ startMinutes: parseTimeToMinutes(input.secondStart), endMinutes: parseTimeToMinutes(input.secondEnd) }] : []),
  ] });
  refreshStaffPages();
}

export async function saveWorkingDayState(_state: { ok: boolean; error?: string }, formData: FormData): Promise<{ ok: boolean; error?: string }> {
  try {
    await saveWorkingDay(formData);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Impossibile salvare i turni." };
  }
}

export async function addWorkingHours(formData: FormData) {
  const context = await requireBusinessContext(); ownerOnly(context.role);
  const staffId = z.string().uuid().parse(formData.get("staffId"));
  const input = parseWorkingHours(formData);
  const [staff] = await db.select({ id: staffMembers.id }).from(staffMembers).where(and(eq(staffMembers.id, staffId), eq(staffMembers.businessId, context.businessId), eq(staffMembers.active, true))).limit(1);
  if (!staff) throw new Error("Operatore non valido.");
  await assertWorkingHoursAvailable(context.businessId, staffId, input);
  await db.insert(workingHours).values({ businessId: context.businessId, staffId, ...input });
  refreshStaffPages();
}

export async function updateWorkingHours(formData: FormData) {
  const context = await requireBusinessContext(); ownerOnly(context.role);
  const id = z.string().uuid().parse(formData.get("id"));
  const input = parseWorkingHours(formData);
  const [current] = await db.select({ staffId: workingHours.staffId }).from(workingHours).where(and(eq(workingHours.id, id), eq(workingHours.businessId, context.businessId))).limit(1);
  if (!current) throw new Error("Turno non trovato.");
  await assertWorkingHoursAvailable(context.businessId, current.staffId, input, id);
  await db.update(workingHours).set(input).where(and(eq(workingHours.id, id), eq(workingHours.businessId, context.businessId)));
  refreshStaffPages();
}

export async function deleteWorkingHours(formData: FormData) {
  const context = await requireBusinessContext(); ownerOnly(context.role);
  const id = z.string().uuid().parse(formData.get("id"));
  await db.delete(workingHours).where(and(eq(workingHours.id, id), eq(workingHours.businessId, context.businessId)));
  refreshStaffPages();
}

export async function addAbsence(formData: FormData) {
  const context = await requireBusinessContext();
  if (!["OWNER", "STAFF"].includes(context.role)) throw new Error("Operazione non autorizzata.");
  const input = z.object({ staffId: z.string().uuid().optional(), startsAt: z.string().min(16), endsAt: z.string().min(16), reason: z.string().trim().max(120).optional(), force: z.enum(["0", "1"]).default("0") })
    .parse({ staffId: formData.get("staffId") || undefined, startsAt: formData.get("startsAt"), endsAt: formData.get("endsAt"), reason: formData.get("reason") || undefined, force: String(formData.get("force") || "0") });
  const startsAt = zonedLocalToUtc(input.startsAt, context.timezone);
  const endsAt = zonedLocalToUtc(input.endsAt, context.timezone);
  if (endsAt <= startsAt) throw new Error("La fine dell’assenza deve essere successiva all’inizio.");
  const conditions = [eq(staffMembers.businessId, context.businessId), eq(staffMembers.active, true)];
  if (context.role === "STAFF") conditions.push(eq(staffMembers.userId, context.user.id));
  else if (input.staffId) conditions.push(eq(staffMembers.id, input.staffId));
  else throw new Error("Seleziona un operatore.");
  const [staff] = await db.select({ id: staffMembers.id }).from(staffMembers).where(and(...conditions)).limit(1);
  if (!staff) throw new Error("Profilo operatore non collegato.");
  await addStaffAbsence(actorOf(context), { staffId: staff.id, startsAt, endsAt, reason: input.reason, force: input.force === "1", timezone: context.timezone, businessName: context.businessName });
  refreshStaffPages();
  revalidatePath("/app/agenda");
}
