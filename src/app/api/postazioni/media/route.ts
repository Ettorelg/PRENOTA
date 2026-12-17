import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { NextResponse } from "next/server";
import { z } from "zod";
import { bucket, bucketConfigured } from "@/lib/bucket";
import { businessMediaPrefix } from "@/lib/business-profile";
import { MEDIA_ERROR, MEDIA_MAX_BYTES, sniffImageType, storeBusinessImage } from "@/lib/media-upload";
import { authenticateStation } from "@/lib/stations/auth";
import { petPhotoPrefix, petPhotoUrl, storePetPhoto } from "@/lib/pets/service";
import { DomainError } from "@/modules/shared/application/actor";
import { ADMIN_PERMISSION, OperationError, operatorAllowed } from "@/lib/stations/operations";

const noStore = { "Cache-Control": "no-store" };
const unavailable = () => NextResponse.json({ error: "Archivio immagini non configurato sul server." }, { status: 503, headers: noStore });

/** Caricamento immagini del profilo attività dalla postazione (solo operatori amministratori). */
export async function POST(request: Request) {
  const device = await authenticateStation(request);
  if (device instanceof NextResponse) return device;
  const operatorId = z.string().uuid().safeParse(request.headers.get("x-operator-id"));
  if (!operatorId.success) return NextResponse.json({ error: "Operatore mancante." }, { status: 403, headers: noStore });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MEDIA_MAX_BYTES + 64 * 1024) return NextResponse.json({ error: MEDIA_ERROR }, { status: 413, headers: noStore });
  const form = await request.formData().catch(() => null);
  // v8: foto dell'animale (archivio privato) con il permesso "clienti.edit"; le altre immagini restano solo per gli amministratori.
  const petId = z.string().uuid().safeParse(form?.get("petId") ?? request.headers.get("x-pet-id"));
  try { await operatorAllowed(device, operatorId.data, petId.success ? "clienti.edit" : ADMIN_PERMISSION); }
  catch (error) { if (error instanceof OperationError) return NextResponse.json({ error: error.message }, { status: 403, headers: noStore }); throw error; }
  const file = form?.get("file");
  const type = await sniffImageType(file);
  if (!type || !(file instanceof File)) return NextResponse.json({ error: MEDIA_ERROR }, { status: 400, headers: noStore });
  if (!bucketConfigured()) return unavailable();
  if (petId.success) {
    try { return NextResponse.json(await storePetPhoto({ businessId: device.businessId, actorLabel: `Postazione: ${device.name}` }, petId.data, Buffer.from(await file.arrayBuffer()), type), { headers: noStore }); }
    catch (error) { if (error instanceof DomainError) return NextResponse.json({ error: error.message }, { status: 404, headers: noStore }); throw error; }
  }
  return NextResponse.json({ key: await storeBusinessImage(device.businessId, file, type) }, { headers: noStore });
}

/** URL firmato (1 h) per l'anteprima di un'immagine dell'attività: `?key=businesses/<id>/...`. */
export async function GET(request: Request) {
  const device = await authenticateStation(request);
  if (device instanceof NextResponse) return device;
  const key = new URL(request.url).searchParams.get("key") ?? "";
  if (key.startsWith(petPhotoPrefix(device.businessId))) {
    const url = await petPhotoUrl(device.businessId, key);
    return url ? NextResponse.json({ url }, { headers: noStore }) : NextResponse.json({ error: "Immagine non trovata." }, { status: 404, headers: noStore });
  }
  if (!key.startsWith(businessMediaPrefix(device.businessId)) || key.includes("..") || key.length > 300) return NextResponse.json({ error: "Immagine non trovata." }, { status: 404, headers: noStore });
  if (!bucketConfigured()) return unavailable();
  const { client, bucketName } = bucket();
  return NextResponse.json({ url: await getSignedUrl(client, new GetObjectCommand({ Bucket: bucketName, Key: key }), { expiresIn: 3600 }) }, { headers: noStore });
}
