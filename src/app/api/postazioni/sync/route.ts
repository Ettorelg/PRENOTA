import { NextResponse } from "next/server";
import { authenticateStation } from "@/lib/stations/auth";
import { stationSnapshot } from "@/lib/stations/sync";

export async function GET(request: Request) {
  const device = await authenticateStation(request);
  if (device instanceof NextResponse) return device;
  return NextResponse.json(await stationSnapshot(device.businessId), { headers: { "Cache-Control": "no-store" } });
}
