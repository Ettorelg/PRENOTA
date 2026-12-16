import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { authenticateStation, DEVICE_PERMISSIONS } from "@/lib/stations/auth";
import { signLease } from "@/lib/stations/crypto";

export async function GET(request: Request) {
  const device = await authenticateStation(request);
  if (device instanceof NextResponse) return device;
  const [business] = (await db.execute(sql`select name from businesses where id=${device.businessId}`)).rows as { name: string }[];
  const { lease } = await signLease({ deviceId: device.id, businessId: device.businessId, permissions: DEVICE_PERMISSIONS });
  return NextResponse.json({ lease, businessName: business?.name ?? "", serverTime: new Date().toISOString() });
}
