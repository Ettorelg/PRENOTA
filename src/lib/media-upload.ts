import { PutObjectCommand } from "@aws-sdk/client-s3";
import { bucket } from "@/lib/bucket";
import { businessMediaPrefix } from "@/lib/business-profile";

export const MEDIA_MAX_BYTES = 5 * 1024 * 1024;
export const MEDIA_TYPES = /^image\/(jpeg|png|webp)$/;
export const MEDIA_ERROR = "Carica un’immagine JPG, PNG o WebP fino a 5 MB.";

/** Controllo preliminare (tipo dichiarato e dimensione); il contenuto si verifica con `sniffImageType`. */
export function validImage(file: unknown): file is File {
  return file instanceof File && MEDIA_TYPES.test(file.type) && file.size > 0 && file.size <= MEDIA_MAX_BYTES;
}

export type ImageType = "image/jpeg" | "image/png" | "image/webp";
/** Tipo reale dai primi byte (magic number): JPEG FF D8 FF, PNG 89 50 4E 47 0D 0A 1A 0A, WebP "RIFF"....“WEBP”. */
export function imageTypeFromBytes(bytes: Uint8Array): ImageType | null {
  const at = (offset: number, ...values: number[]) => values.every((value, i) => bytes[offset + i] === value);
  if (bytes.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (bytes.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (bytes.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

/** Validazione completa usata da /api/media/upload (dashboard) e /api/postazioni/media: tipo reale = tipo ammesso. */
export async function sniffImageType(file: unknown): Promise<ImageType | null> {
  if (!validImage(file)) return null;
  return imageTypeFromBytes(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
}

/** `type`: tipo verificato con `sniffImageType` (mai quello dichiarato dal client). */
export async function storeBusinessImage(businessId: string, file: File, type: ImageType) {
  const { client, bucketName } = bucket();
  const key = `${businessMediaPrefix(businessId)}${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "-").slice(-80)}`;
  await client.send(new PutObjectCommand({ Bucket: bucketName, Key: key, Body: Buffer.from(await file.arrayBuffer()), ContentType: type }));
  return key;
}
