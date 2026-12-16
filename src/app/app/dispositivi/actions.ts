"use server";
import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { activationCode, hashPin, normalizeCode, sha256 } from "@/lib/stations/crypto";
import { ensureStationSchema, FISCAL_MODELS, STATION_PERMISSIONS } from "@/lib/stations/schema";

async function owner() {
  const c = await requireBusinessContext();
  if (c.role !== "OWNER") throw new Error("Operazione riservata al titolare.");
  await ensureStationSchema();
  return c;
}

export async function createActivationCode(): Promise<{ code: string; expiresAt: string }> {
  const c = await owner();
  const code = activationCode();
  const expiresAt = new Date(Date.now() + 10 * 60_000);
  await db.execute(sql`insert into station_activation_codes(business_id,code_hash,expires_at,created_by) values(${c.businessId},${sha256(normalizeCode(code))},${expiresAt},${c.user.id})`);
  return { code, expiresAt: expiresAt.toISOString() };
}

export async function revokeDevice(formData: FormData) {
  const c = await owner();
  const id = z.string().uuid().parse(formData.get("id"));
  await db.execute(sql`update station_devices set revoked_at=now() where id=${id} and business_id=${c.businessId}`);
  revalidatePath("/app/dispositivi");
}

const permissionIds = STATION_PERMISSIONS.map(([id]) => id) as [string, ...string[]];

export async function saveOperator(formData: FormData) {
  const c = await owner();
  const input = z.object({ id: z.string().uuid().optional().or(z.literal("")), name: z.string().trim().min(2).max(60), pin: z.string().regex(/^\d{6,12}$/, "Il PIN deve avere da 6 a 12 cifre.").optional().or(z.literal("")), admin: z.literal("on").optional(), staffMemberId: z.string().uuid().optional().or(z.literal("")) }).parse(Object.fromEntries(formData));
  const staffMemberId = input.staffMemberId || null;
  if (staffMemberId) {
    const valid = await db.execute(sql`select id from staff_members where id=${staffMemberId} and business_id=${c.businessId}`);
    if (!valid.rows.length) throw new Error("Membro dello staff non valido.");
  }
  const permissions = formData.getAll("permissions").map(String).filter(p => permissionIds.includes(p));
  if (input.id) {
    const pin = input.pin ? hashPin(input.pin) : null;
    await db.execute(sql`update station_operators set name=${input.name}, permissions=${JSON.stringify(permissions)}, admin=${Boolean(input.admin)}, staff_member_id=${staffMemberId}, updated_at=now() ${pin ? sql`, pin_salt=${pin.salt}, pin_hash=${pin.hash}, iterations=${pin.iterations}` : sql``} where id=${input.id} and business_id=${c.businessId}`);
  } else {
    if (!input.pin) throw new Error("Imposta un PIN di 6-12 cifre.");
    const pin = hashPin(input.pin);
    await db.execute(sql`insert into station_operators(business_id,name,pin_salt,pin_hash,iterations,permissions,admin,staff_member_id) values(${c.businessId},${input.name},${pin.salt},${pin.hash},${pin.iterations},${JSON.stringify(permissions)},${Boolean(input.admin)},${staffMemberId})`);
  }
  revalidatePath("/app/dispositivi");
}

export async function deactivateOperator(formData: FormData) {
  const c = await owner();
  const id = z.string().uuid().parse(formData.get("id"));
  await db.execute(sql`update station_operators set active=false, updated_at=now() where id=${id} and business_id=${c.businessId}`);
  revalidatePath("/app/dispositivi");
}

export async function saveFiscalSettings(formData: FormData) {
  const c = await owner();
  const models = FISCAL_MODELS.map(([id]) => id) as [string, ...string[]];
  const input = z.object({ model: z.enum(models).optional().or(z.literal("")), host: z.string().trim().max(100).optional(), port: z.coerce.number().int().min(1).max(65535).default(80), vatCode: z.string().trim().min(1).max(4).default("1"), verified: z.literal("on").optional() }).parse(Object.fromEntries(formData));
  await db.execute(sql`insert into station_fiscal_settings(business_id,model,host,port,vat_code,verified) values(${c.businessId},${input.model || null},${input.host || null},${input.port},${input.vatCode},${Boolean(input.verified)}) on conflict(business_id) do update set model=excluded.model, host=excluded.host, port=excluded.port, vat_code=excluded.vat_code, verified=excluded.verified, updated_at=now()`);
  revalidatePath("/app/dispositivi");
}
