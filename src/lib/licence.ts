import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { businesses } from "@/db/schema";

export const SUSPENDED_PUBLIC_MESSAGE = "Questa attività al momento non accetta prenotazioni online. Contatta direttamente il salone.";

export class BusinessSuspendedError extends Error { constructor() { super(SUSPENDED_PUBLIC_MESSAGE); } }

/** Licenza attiva (businesses.active)? Una licenza sospesa blocca dashboard, app staff, postazioni e azioni dei clienti. */
export async function isBusinessActive(businessId: string, executor: Pick<typeof db, "select"> = db) {
  const [row] = await executor.select({ active: businesses.active }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  return Boolean(row?.active);
}

export async function assertBusinessActive(businessId: string, executor: Pick<typeof db, "select"> = db) {
  if (!(await isBusinessActive(businessId, executor))) throw new BusinessSuspendedError();
}
