import { NextResponse } from "next/server";
import type { StationDevice } from "./auth";
import { OperationError, operatorAllowed } from "./operations";

/**
 * Letture sensibili (report, scheda cliente): la postazione dichiara l'operatore che ha sbloccato l'app con il PIN
 * (`X-Operator-Id`) e il server verifica che sia attivo e abbia il permesso. Il PIN è verificato offline sul
 * dispositivo: vedi il modello di minaccia in docs/API_POSTAZIONE.md.
 */
export async function requireOperatorPermission(request: Request, device: StationDevice, permission: string) {
  const operatorId = request.headers.get("x-operator-id")?.trim() ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(operatorId)) return NextResponse.json({ error: "Operatore mancante." }, { status: 403 });
  try {
    return await operatorAllowed(device, operatorId, permission);
  } catch (error) {
    if (error instanceof OperationError) return NextResponse.json({ error: error.message }, { status: 403 });
    throw error;
  }
}
