import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateStation } from "@/lib/stations/auth";
import { applyOperation, operationSchema } from "@/lib/stations/operations";

export async function POST(request: Request) {
  const device = await authenticateStation(request);
  if (device instanceof NextResponse) return device;
  const parsed = z.object({ operations: z.array(z.unknown()).max(200) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Formato non valido." }, { status: 400 });
  const results = [];
  for (const raw of parsed.data.operations) {
    const op = operationSchema.safeParse(raw);
    if (!op.success) { results.push({ id: (raw as { id?: string })?.id ?? "", ok: false, error: "Operazione non valida.", retry: false }); continue; }
    results.push(await applyOperation(device, op.data)); // in ordine: le operazioni successive possono dipendere dalle precedenti
  }
  return NextResponse.json({ results });
}
