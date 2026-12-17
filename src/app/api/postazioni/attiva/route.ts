import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db/client";
import { DEVICE_PERMISSIONS } from "@/lib/stations/auth";
import { normalizeCode, safeEqualHex, sha256, signLease } from "@/lib/stations/crypto";
import { ensureStationSchema } from "@/lib/stations/schema";
import { assertStationLimit } from "@/lib/billing/service";
import { PlanLimitError } from "@/lib/billing/state";

const MAX_DEVICES = Number(process.env.STATION_MAX_DEVICES ?? 10);
const schema = z.object({ code: z.string().min(6).max(20), deviceId: z.string().uuid(), credential: z.string().regex(/^[A-Za-z0-9_-]{32,128}$/), name: z.string().trim().min(1).max(60), platform: z.enum(["android", "windows", "ios"]) });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dati di attivazione non validi." }, { status: 400 });
  const input = parsed.data;
  await ensureStationSchema();
  const credentialHash = sha256(input.credential);
  const result = await db.transaction(async tx => {
    // Ripetizione idempotente dello stesso dispositivo.
    const existing = (await tx.execute(sql`select d.id, d.business_id, d.credential_hash, d.revoked_at, b.name from station_devices d join businesses b on b.id=d.business_id where d.id=${input.deviceId}`)).rows[0] as { id: string; business_id: string; credential_hash: string; revoked_at: Date | null; name: string } | undefined;
    if (existing) {
      if (!safeEqualHex(existing.credential_hash, credentialHash) || existing.revoked_at) return { error: "Dispositivo già registrato. Reinstalla l'app per una nuova attivazione." };
      return { businessId: existing.business_id, businessName: existing.name };
    }
    const code = (await tx.execute(sql`select c.id, c.business_id, c.expires_at, c.used_at, b.name, b.active from station_activation_codes c join businesses b on b.id=c.business_id where c.code_hash=${sha256(normalizeCode(input.code))} for update of c`)).rows[0] as { id: string; business_id: string; expires_at: Date; used_at: Date | null; name: string; active: boolean } | undefined;
    if (!code || code.used_at || new Date(code.expires_at) < new Date() || !code.active) return { error: "Codice non valido, scaduto o già usato." };
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${code.business_id}))`);
    const [{ count }] = (await tx.execute(sql`select count(*)::int as count from station_devices where business_id=${code.business_id} and revoked_at is null`)).rows as { count: number }[];
    if (count >= MAX_DEVICES) return { error: `Limite di ${MAX_DEVICES} postazioni raggiunto: revocane una dalla dashboard.` };
    try { await assertStationLimit(code.business_id, tx); } catch (error) { if (error instanceof PlanLimitError) return { error: error.message }; throw error; }
    await tx.execute(sql`insert into station_devices(id,business_id,name,platform,credential_hash,last_seen_at) values(${input.deviceId},${code.business_id},${input.name},${input.platform},${credentialHash},now())`);
    await tx.execute(sql`update station_activation_codes set used_at=now(), used_by_device=${input.deviceId} where id=${code.id}`);
    return { businessId: code.business_id, businessName: code.name };
  });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ deviceId: input.deviceId, businessId: result.businessId, businessName: result.businessName, ...(await signLease({ deviceId: input.deviceId, businessId: result.businessId!, permissions: DEVICE_PERMISSIONS })) });
}
