import { NextResponse } from "next/server";
import { getEntry, isUpdateApp, toPublic } from "@/lib/app-updates/manifest";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_request: Request, ctx: { params: Promise<{ app: string }> }) {
  const { app } = await ctx.params;
  if (!isUpdateApp(app)) return NextResponse.json({ error: "App sconosciuta" }, { status: 404 });
  const entry = await getEntry(app);
  if (!entry) return NextResponse.json({ error: "Nessuna versione pubblicata" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(toPublic(app, entry), { headers: { "Cache-Control": "no-store" } });
}
