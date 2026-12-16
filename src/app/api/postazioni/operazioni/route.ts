import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateStation } from "@/lib/stations/auth";
import { applyOperation, operationSchema, type OperationResult } from "@/lib/stations/operations";

export async function POST(request: Request) {
  const device = await authenticateStation(request);
  if (device instanceof NextResponse) return device;
  const parsed = z.object({ operations: z.array(z.unknown()).max(200) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Formato non valido." }, { status: 400 });
  const results: OperationResult[] = [];
  let halted = false;
  for (const raw of parsed.data.operations) {
    // Dopo un errore temporaneo non si applica il resto del lotto: l'ordine delle operazioni va preservato.
    if (halted) { results.push({ id: (raw as { id?: string })?.id ?? "", ok: false, error: "Rinviata dopo un errore temporaneo.", retry: true }); continue; }
    const op = operationSchema.safeParse(raw);
    if (!op.success) { results.push({ id: (raw as { id?: string })?.id ?? "", ok: false, error: "Operazione non valida.", retry: false }); continue; }
    const result = await applyOperation(device, op.data); // in ordine: le operazioni successive possono dipendere dalle precedenti
    results.push(result);
    if (!result.ok && result.retry) halted = true;
  }
  return NextResponse.json({ results });
}
