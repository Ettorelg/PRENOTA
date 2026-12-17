"use server";

import { redirect } from "next/navigation";
import { requireBusinessContext } from "@/lib/business-context";
import { saveReminderSettings } from "@/lib/reminders/settings";

export async function saveReminderSettingsAction(formData: FormData) {
  const context = await requireBusinessContext();
  if (context.role !== "OWNER") throw new Error("Operazione riservata al titolare.");
  const on = (name: string) => formData.get(name) === "on";
  await saveReminderSettings(context.businessId, {
    enabled: on("enabled"),
    mode: formData.get("mode") === "DAY_BEFORE_AT" ? "DAY_BEFORE_AT" : "HOURS_BEFORE",
    hoursBefore: Number(formData.get("hoursBefore")),
    dayBeforeTime: String(formData.get("dayBeforeTime") ?? ""),
    shortEnabled: on("shortEnabled"),
    shortHoursBefore: Number(formData.get("shortHoursBefore")),
    channels: { EMAIL: on("channel_EMAIL"), PUSH: on("channel_PUSH"), WHATSAPP: on("channel_WHATSAPP"), SMS: false },
  });
  redirect("/app/settings/promemoria?saved=1");
}
