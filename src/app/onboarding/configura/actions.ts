"use server";
import { sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { DomainError } from "@/modules/shared/application/actor";
import { createStaffMember, saveWorkingDay } from "@/modules/staff/application/staff";

async function owner() {
  const c = await requireBusinessContext();
  if (c.role !== "OWNER") redirect("/app");
  return { c, actor: { businessId: c.businessId, actorUserId: c.user.id, actorLabel: c.user.name || c.user.email } };
}
const time = z.string().regex(/^\d{2}:\d{2}$/).transform(v => Number(v.slice(0, 2)) * 60 + Number(v.slice(3)));

async function staffIds(businessId: string) {
  return ((await db.execute(sql`select id from staff_members where business_id=${businessId} and active order by created_at`)).rows as { id: string }[]).map(r => r.id);
}
async function assignAllServices(businessId: string, staffId: string) {
  await db.execute(sql`insert into staff_services(business_id,staff_id,service_id) select ${businessId}, ${staffId}, id from services where business_id=${businessId} and active on conflict do nothing`);
}

/** Orari settimanali: applicati a tutto lo staff attivo (se non c'è nessuno viene creato il titolare). */
export async function saveHoursAction(formData: FormData) {
  const { c, actor } = await owner();
  const start = time.parse(formData.get("start")), end = time.parse(formData.get("end"));
  const days = [1, 2, 3, 4, 5, 6, 0].filter(d => formData.get(`day_${d}`) === "on");
  let ids = await staffIds(c.businessId);
  if (!ids.length) {
    const { staffId } = await createStaffMember(actor, { name: c.user.name || "Titolare" });
    await assignAllServices(c.businessId, staffId);
    ids = [staffId];
  }
  try {
    for (const staffId of ids) for (const weekday of [0, 1, 2, 3, 4, 5, 6])
      await saveWorkingDay(actor, { staffId, weekday, shifts: days.includes(weekday) ? [{ startMinutes: start, endMinutes: end }] : [] });
  } catch (error) { if (error instanceof DomainError) redirect(`/onboarding/configura?passo=orari&errore=${encodeURIComponent(error.message)}`); throw error; }
  redirect("/onboarding/configura?passo=staff");
}

/** Aggiunge collaboratori (uno per riga) con gli stessi orari del primo operatore e tutti i servizi. */
export async function saveStaffAction(formData: FormData) {
  const { c, actor } = await owner();
  const names = String(formData.get("names") ?? "").split("\n").map(n => n.trim()).filter(n => n.length >= 2).slice(0, 20);
  const [first] = await staffIds(c.businessId);
  const hours = first ? (await db.execute(sql`select weekday, start_minutes, end_minutes from working_hours where staff_id=${first}`)).rows as { weekday: number; start_minutes: number; end_minutes: number }[] : [];
  try {
    for (const name of names) {
      const { staffId } = await createStaffMember(actor, { name });
      await assignAllServices(c.businessId, staffId);
      for (const weekday of [0, 1, 2, 3, 4, 5, 6]) {
        const shifts = hours.filter(h => Number(h.weekday) === weekday).map(h => ({ startMinutes: Number(h.start_minutes), endMinutes: Number(h.end_minutes) }));
        if (shifts.length) await saveWorkingDay(actor, { staffId, weekday, shifts });
      }
    }
  } catch (error) { if (error instanceof DomainError) redirect(`/onboarding/configura?passo=staff&errore=${encodeURIComponent(error.message)}`); throw error; }
  redirect("/onboarding/configura?passo=link");
}
