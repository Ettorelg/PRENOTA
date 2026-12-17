import { z } from "zod";

/** Dati dell'operazione `fiscal.closing` (chiusura fiscale Z registrata da una postazione). */
export const fiscalClosingSchema = z.object({
  closingId: z.string().uuid(),
  kind: z.literal("Z").default("Z"),
  outcome: z.enum(["DONE", "UNCERTAIN", "FAILED"]),
  model: z.string().max(40).nullish(),
  zNumber: z.coerce.number().int().min(1).max(9999).nullish(),
  closingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  total: z.coerce.number().min(0).max(10_000_000),
  receiptsCount: z.coerce.number().int().min(0).max(100_000),
  detail: z.string().max(2000).nullish(),
});
export type FiscalClosingData = z.infer<typeof fiscalClosingSchema>;
export const closingOutcomeLabel: Record<string, string> = { DONE: "Eseguita", UNCERTAIN: "Esito incerto", FAILED: "Non eseguita" };
