"use server";

import { and, eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { appointmentEvents, appointments } from "@/db/schema";
import { cancelAppointmentAsCustomer } from "@/lib/customer-cancel";
import { notifyBusinessTeam } from "@/lib/push-notifications";
import { verifyReminderToken } from "@/lib/reminders/links";
import { ensureReminderSchema } from "@/lib/reminders/schema";

export async function reminderAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const action = String(formData.get("action") ?? "");
  const id = verifyReminderToken(token);
  if (!id) redirect("/promemoria/non-valido");
  const back = (result: string) => redirect(`/promemoria/${encodeURIComponent(token)}?esito=${result}`);
  const [booking] = await db.select({ id: appointments.id, businessId: appointments.businessId, staffId: appointments.staffId, status: appointments.status, startsAt: appointments.startsAt, serviceName: appointments.serviceName, customerRelationId: appointments.customerRelationId }).from(appointments).where(eq(appointments.id, id)).limit(1);
  if (!booking) back("errore");
  if (action === "conferma") {
    if (booking!.status === "CONFIRMED") back("confermato");
    if (booking!.status !== "BOOKED" || booking!.startsAt <= new Date()) back("non-modificabile");
    const updated = await db.update(appointments).set({ status: "CONFIRMED", version: sql`${appointments.version} + 1`, updatedAt: new Date() }).where(and(eq(appointments.id, id), eq(appointments.status, "BOOKED"))).returning({ id: appointments.id });
    if (updated.length) {
      await db.insert(appointmentEvents).values({ appointmentId: id, businessId: booking!.businessId, type: "STATUS_CHANGED", fromStatus: "BOOKED", toStatus: "CONFIRMED", note: "Confermato dal cliente dal promemoria" });
      await notifyBusinessTeam({ businessId: booking!.businessId, staffId: booking!.staffId, title: "Appuntamento confermato", body: booking!.serviceName, url: `/app/lavoro/appuntamenti/${id}` }).catch(() => {});
    }
    back("confermato");
  }
  if (action === "annulla") {
    try { await cancelAppointmentAsCustomer(id, { note: "Annullato dal cliente dal promemoria" }); } catch { back("non-modificabile"); }
    back("annullato");
  }
  if (action === "disiscrivi") {
    await ensureReminderSchema();
    await db.execute(sql`update customer_relations set reminders_opt_out_at = coalesce(reminders_opt_out_at, now()) where id = ${booking!.customerRelationId}`);
    back("disiscritto");
  }
  if (action === "riattiva") {
    await ensureReminderSchema();
    await db.execute(sql`update customer_relations set reminders_opt_out_at = null where id = ${booking!.customerRelationId}`);
    back("riattivato");
  }
  back("errore");
}
