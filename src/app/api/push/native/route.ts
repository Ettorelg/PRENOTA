import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { auth } from "@/lib/auth";
import { ensurePushSchema } from "@/lib/push-notifications";

const schema = z.object({ token: z.string().min(20).max(4096), platform: z.enum(["android", "ios"]), app: z.enum(["staff", "clienti"]).default("staff") });

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  const input = schema.parse(await request.json());
  await ensurePushSchema();
  await db.execute(sql`insert into native_push_tokens(token,user_id,platform,app) values(${input.token},${session.user.id},${input.platform},${input.app}) on conflict(token) do update set user_id=excluded.user_id,platform=excluded.platform,app=excluded.app,updated_at=now()`);
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  const { token } = z.object({ token: z.string().min(1) }).parse(await request.json());
  await ensurePushSchema();
  await db.execute(sql`delete from native_push_tokens where token=${token} and user_id=${session.user.id}`);
  return NextResponse.json({ ok: true });
}
