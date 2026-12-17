"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requestCustomerReschedule } from "@/lib/customer-reschedule";
import { verifyReminderToken } from "@/lib/reminders/links";

/** Richiesta di spostamento dal link firmato del promemoria (nessun login: il token HMAC identifica l'appuntamento). */
export async function requestRescheduleFromReminder(formData: FormData) {
  const input = z.object({ token: z.string().min(40).max(200), staffId: z.string().uuid(), startsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/) }).parse(Object.fromEntries(formData));
  const id = verifyReminderToken(input.token);
  const page = `/promemoria/${encodeURIComponent(input.token)}/sposta`;
  if (!id) redirect("/promemoria/non-valido");
  let error: string | null = null;
  try {
    await requestCustomerReschedule({ appointmentId: id, staffId: input.staffId, startsAtLocal: input.startsAt, userId: null });
  } catch (cause) {
    error = cause instanceof Error ? cause.message : "Richiesta non riuscita.";
  }
  redirect(error ? `${page}?date=${input.startsAt.slice(0, 10)}&errore=${encodeURIComponent(error)}` : `${page}?inviata=1`);
}
