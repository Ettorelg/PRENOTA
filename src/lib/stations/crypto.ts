import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, pbkdf2Sync, randomBytes, sign, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { ensureStationSchema } from "./schema";

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
/** PBKDF2-SHA256 per i PIN operatore (OWASP 2023: 600k). I PIN già salvati restano validi con le proprie iterazioni (la postazione accetta 100k-1M). */
export const PIN_ITERATIONS = 600_000;

export function hashPin(pin: string) {
  const salt = randomBytes(16);
  return { salt: salt.toString("base64"), hash: pbkdf2Sync(pin, salt, PIN_ITERATIONS, 32, "sha256").toString("base64"), iterations: PIN_ITERATIONS };
}

export function safeEqualHex(a: string, b: string) {
  const x = Buffer.from(a, "hex"), y = Buffer.from(b, "hex");
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Codice attivazione leggibile: XXXX-XXXX senza caratteri ambigui. */
export function activationCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(8);
  const chars = [...bytes].map(b => alphabet[b % alphabet.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}
export const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

let keyCache: { privateKey: ReturnType<typeof createPrivateKey>; publicRaw: string } | undefined;

/** Chiave Ed25519 per firmare i lease: da env STATION_LEASE_PRIVATE_KEY (PKCS8 PEM/base64) o generata e salvata nel database. */
async function leaseKey() {
  if (keyCache) return keyCache;
  let pem = process.env.STATION_LEASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (pem && !pem.includes("BEGIN")) pem = `-----BEGIN PRIVATE KEY-----\n${pem}\n-----END PRIVATE KEY-----`;
  if (!pem) {
    await ensureStationSchema();
    const rows = await db.execute(sql`select private_key from station_keys where id='lease'`);
    pem = (rows.rows[0] as { private_key?: string } | undefined)?.private_key;
    if (!pem) {
      const generated = generateKeyPairSync("ed25519");
      const candidate = generated.privateKey.export({ format: "pem", type: "pkcs8" }).toString();
      const publicPem = generated.publicKey.export({ format: "pem", type: "spki" }).toString();
      await db.execute(sql`insert into station_keys(id,private_key,public_key) values('lease',${candidate},${publicPem}) on conflict(id) do nothing`);
      pem = ((await db.execute(sql`select private_key from station_keys where id='lease'`)).rows[0] as { private_key: string }).private_key;
    }
  }
  const privateKey = createPrivateKey(pem);
  const spki = createPublicKey(privateKey).export({ format: "der", type: "spki" });
  keyCache = { privateKey, publicRaw: Buffer.from(spki.subarray(spki.length - 32)).toString("base64url") };
  return keyCache;
}

export const LEASE_HOURS = 72;

export async function signLease(input: { deviceId: string; businessId: string; permissions: string[] }) {
  const key = await leaseKey();
  const now = new Date();
  const json = Buffer.from(JSON.stringify({ deviceId: input.deviceId, businessId: input.businessId, issuedAt: now.toISOString(), expiresAt: new Date(now.getTime() + LEASE_HOURS * 3600_000).toISOString(), permissions: input.permissions }), "utf8");
  // La firma copre i byte UTF-8 del JSON (non la stringa base64url).
  return { lease: { payload: json.toString("base64url"), signature: sign(null, json, key.privateKey).toString("base64url") }, leasePublicKey: key.publicRaw };
}
