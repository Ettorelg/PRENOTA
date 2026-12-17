import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { sql } from "drizzle-orm";
import { consentHtml, getConsent, signatureUrl } from "@/lib/consents/service";
import { authenticateStation } from "@/lib/stations/auth";
import { requireOperatorPermission } from "@/lib/stations/operator-auth";

/** Consenso firmato completo + documento stampabile (HTML con firma da URL firmato di 10 minuti). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const device = await authenticateStation(request);
  if (device instanceof NextResponse) return device;
  const operator = await requireOperatorPermission(request, device, "clienti.view");
  if (operator instanceof NextResponse) return operator;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Consenso non valido." }, { status: 400 });
  const record = await getConsent(device.businessId, id);
  if (!record) return NextResponse.json({ error: "Consenso non trovato." }, { status: 404 });
  const url = await signatureUrl(device.businessId, record.signatureKey);
  const [b] = (await db.execute(sql`select name from businesses where id=${device.businessId}`)).rows as { name: string }[];
  return NextResponse.json({ consent: { ...record, signatureKey: undefined }, signatureUrl: url, html: consentHtml({ businessName: b?.name ?? "", record, signatureSrc: url }) }, { headers: { "Cache-Control": "no-store" } });
}
