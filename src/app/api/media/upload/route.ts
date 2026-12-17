import { NextRequest, NextResponse } from "next/server";
import { requireBusinessContext } from "@/lib/business-context";
import { MEDIA_ERROR, sniffImageType, storeBusinessImage } from "@/lib/media-upload";

export async function POST(request: NextRequest) {
  const c = await requireBusinessContext();
  if (c.role !== "OWNER") return NextResponse.json({ error: "Non autorizzato" }, { status: 403 });
  const file = (await request.formData()).get("file");
  const type = await sniffImageType(file);
  if (!type || !(file instanceof File)) return NextResponse.json({ error: MEDIA_ERROR }, { status: 400 });
  return NextResponse.json({ key: await storeBusinessImage(c.businessId, file, type) });
}
