"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { dashboardActor } from "@/lib/dashboard-actor";
import { ensureFidelitySchema } from "@/lib/ensure-fidelity-schema";
import { ensurePaymentSchema } from "@/lib/ensure-payment-schema";
import { addAppointmentNote, setStatusFromStaffApp } from "@/modules/appointments/application/staff-app";
import { DomainError } from "@/modules/shared/application/actor";
import { isStaffAppStatus } from "@/modules/staff/domain/permissions";

export type WorkActionState = { ok: boolean; message?: string };

function refresh(id: string) {
  revalidatePath("/app/lavoro"); revalidatePath(`/app/lavoro/appuntamenti/${id}`); revalidatePath("/app/agenda");
}

/** Arrivato / completato / non presentato dall'app Staff (permessi applicati nel dominio). */
export async function updateWorkStatus(_state: WorkActionState, formData: FormData): Promise<WorkActionState> {
  try {
    const { actor } = await dashboardActor();
    const id = z.string().uuid().parse(formData.get("id"));
    const status = String(formData.get("status") ?? "");
    if (!isStaffAppStatus(status)) return { ok: false, message: "Stato non valido." };
    if (status === "COMPLETED") { await ensureFidelitySchema(); await ensurePaymentSchema(); }
    await setStatusFromStaffApp(actor, { appointmentId: id, status });
    refresh(id);
    return { ok: true, message: "Stato aggiornato." };
  } catch (error) {
    return { ok: false, message: error instanceof DomainError || error instanceof Error ? error.message : "Operazione non riuscita." };
  }
}

export async function addWorkNote(_state: WorkActionState, formData: FormData): Promise<WorkActionState> {
  try {
    const { actor } = await dashboardActor();
    const id = z.string().uuid().parse(formData.get("id"));
    await addAppointmentNote(actor, { appointmentId: id, note: String(formData.get("note") ?? "") });
    refresh(id);
    return { ok: true, message: "Nota salvata." };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Operazione non riuscita." };
  }
}
