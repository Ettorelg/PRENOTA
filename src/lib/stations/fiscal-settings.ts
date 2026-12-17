import { sql } from "drizzle-orm";
import { z } from "zod";
import { FISCAL_MODELS } from "./schema";

type Executor = { execute: (query: ReturnType<typeof sql>) => Promise<unknown> };
const models = FISCAL_MODELS.map(([id]) => id) as [string, ...string[]];

/** Campi del registratore telematico (stessa validazione di dashboard › Dispositivi e dell'operazione `fiscal.settings`). */
export const fiscalSettingsFields = {
  model: z.enum(models).optional().nullable().or(z.literal("")),
  host: z.string().trim().max(100).optional().nullable(),
  port: z.coerce.number().int().min(1).max(65535).default(80),
  vatCode: z.string().trim().min(1).max(4).default("1"),
};
export const fiscalSettingsSchema = z.object({ ...fiscalSettingsFields, verified: z.boolean().default(false) });
export type FiscalSettingsInput = z.infer<typeof fiscalSettingsSchema>;

export async function storeFiscalSettings(executor: Executor, businessId: string, input: FiscalSettingsInput) {
  const value = { model: input.model || null, host: input.host || null, port: input.port, vatCode: input.vatCode, verified: Boolean(input.verified) };
  await executor.execute(sql`insert into station_fiscal_settings(business_id,model,host,port,vat_code,verified) values(${businessId},${value.model},${value.host},${value.port},${value.vatCode},${value.verified}) on conflict(business_id) do update set model=excluded.model, host=excluded.host, port=excluded.port, vat_code=excluded.vat_code, verified=excluded.verified, updated_at=now()`);
  return value;
}
