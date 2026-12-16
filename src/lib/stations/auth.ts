import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { safeEqualHex, sha256 } from "./crypto";
import { ensureStationSchema } from "./schema";

export type StationDevice = { id: string; businessId: string; name: string };

/** Autentica la postazione da `Authorization: Bearer <deviceId>.<credential>`. */
export async function authenticateStation(request: Request): Promise<StationDevice | NextResponse> {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer ([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,})$/i.exec(header.trim());
  if (!match) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await ensureStationSchema();
  const rows = await db.execute(sql`select d.id, d.business_id, d.name, d.credential_hash, d.revoked_at, b.active from station_devices d join businesses b on b.id=d.business_id where d.id=${match[1]} limit 1`);
  const row = rows.rows[0] as { id: string; business_id: string; name: string; credential_hash: string; revoked_at: Date | null; active: boolean } | undefined;
  if (!row || !safeEqualHex(row.credential_hash, sha256(match[2]))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (row.revoked_at || !row.active) return NextResponse.json({ error: "revoked" }, { status: 403 });
  await db.execute(sql`update station_devices set last_seen_at=now() where id=${row.id}`);
  return { id: row.id, businessId: row.business_id, name: row.name };
}

/** Permessi massimi concessi a una postazione (tetto per i permessi operatore). */
import { STATION_PERMISSIONS } from "./schema";
export const DEVICE_PERMISSIONS: string[] = STATION_PERMISSIONS.map(([id]) => id);
