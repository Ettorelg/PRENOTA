import { PutObjectCommand } from "@aws-sdk/client-s3";
import { bucket } from "@/lib/bucket";
import { businessMediaPrefix } from "@/lib/business-profile";

export const MEDIA_MAX_BYTES = 5 * 1024 * 1024;
export const MEDIA_TYPES = /^image\/(jpeg|png|webp)$/;
export const MEDIA_ERROR = "Carica un’immagine JPG, PNG o WebP fino a 5 MB.";

/** Stessa validazione di /api/media/upload (dashboard) e /api/postazioni/media. */
export function validImage(file: unknown): file is File {
  return file instanceof File && MEDIA_TYPES.test(file.type) && file.size > 0 && file.size <= MEDIA_MAX_BYTES;
}

export async function storeBusinessImage(businessId: string, file: File) {
  const { client, bucketName } = bucket();
  const key = `${businessMediaPrefix(businessId)}${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "-").slice(-80)}`;
  await client.send(new PutObjectCommand({ Bucket: bucketName, Key: key, Body: Buffer.from(await file.arrayBuffer()), ContentType: file.type }));
  return key;
}
