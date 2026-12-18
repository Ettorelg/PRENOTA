"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { ensureRescheduleSchema } from "@/lib/ensure-reschedule-schema";
import { cancelAppointmentAsCustomer } from "@/lib/customer-cancel";
import { requestCustomerReschedule } from "@/lib/customer-reschedule";

export async function cancelCustomerAppointment(formData: FormData) {
  await ensureRescheduleSchema();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/account/login");
  const id = z.string().uuid().parse(formData.get("id"));

  await cancelAppointmentAsCustomer(id, { userId: session.user.id, note: "Cancellato dal cliente" });
  revalidatePath("/account");
  redirect("/account");
}

export async function rescheduleCustomerAppointment(formData: FormData) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/account/login");
  const input = z.object({ id: z.string().uuid(), staffId: z.string().uuid(), startsAt: z.string().min(16) }).parse(Object.fromEntries(formData));
  await requestCustomerReschedule({ appointmentId: input.id, staffId: input.staffId, startsAtLocal: input.startsAt, userId: session.user.id });
  revalidatePath("/account"); revalidatePath("/app/agenda"); redirect("/account");
}
