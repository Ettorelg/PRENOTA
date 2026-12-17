import { NextResponse } from "next/server";
import { authenticateStation } from "@/lib/stations/auth";
import { stationCustomerHistory } from "@/lib/stations/customer-history";
import { requireOperatorPermission } from "@/lib/stations/operator-auth";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const device = await authenticateStation(request);
  if (device instanceof NextResponse) return device;
  const operator = await requireOperatorPermission(request, device, "clienti.view");
  if (operator instanceof NextResponse) return operator;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Cliente non valido." }, { status: 400 });
  const history = await stationCustomerHistory(device.businessId, id);
  if (!history) return NextResponse.json({ error: "Cliente non trovato." }, { status: 404 });
  return NextResponse.json(history, { headers: { "Cache-Control": "no-store" } });
}
