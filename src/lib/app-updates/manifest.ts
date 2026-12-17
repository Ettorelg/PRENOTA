import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

/** App Android distribuite fuori dal Play Store, aggiornabili dall'app stessa. */
export const UPDATE_APPS = ["postazione", "staff", "clienti"] as const;
export type UpdateApp = (typeof UPDATE_APPS)[number];

export type ManifestEntry = {
  packageName: string;
  versionCode: number;
  versionName: string;
  file: string;
  sha256: string;
  size: number;
  notes?: string;
  minSupportedVersionCode?: number;
  publishedAt?: string;
};

export type PublicManifest = {
  app: UpdateApp;
  packageName: string;
  versionCode: number;
  versionName: string;
  apkUrl: string;
  sha256: string;
  size: number;
  notes: string;
  minSupportedVersionCode: number;
  publishedAt: string | null;
};

const FILE_RE = /^[A-Za-z0-9._-]+\.apk$/;

export function updatesDir() {
  return process.env.APP_UPDATES_DIR ?? path.join(process.cwd(), "app-updates");
}

export function isUpdateApp(value: string): value is UpdateApp {
  return (UPDATE_APPS as readonly string[]).includes(value);
}

/** Valida una voce del manifest: ritorna null se incompleta o sospetta (es. path traversal). */
export function validateEntry(raw: unknown): ManifestEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  if (typeof e.packageName !== "string" || !/^[a-z][a-z0-9_.]+$/i.test(e.packageName)) return null;
  if (!Number.isInteger(e.versionCode) || (e.versionCode as number) < 1) return null;
  if (typeof e.versionName !== "string" || !e.versionName) return null;
  if (typeof e.file !== "string" || !FILE_RE.test(e.file)) return null;
  if (typeof e.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(e.sha256)) return null;
  if (!Number.isInteger(e.size) || (e.size as number) <= 0) return null;
  return {
    packageName: e.packageName,
    versionCode: e.versionCode as number,
    versionName: e.versionName,
    file: e.file,
    sha256: e.sha256,
    size: e.size as number,
    notes: typeof e.notes === "string" ? e.notes : undefined,
    minSupportedVersionCode: Number.isInteger(e.minSupportedVersionCode) ? (e.minSupportedVersionCode as number) : undefined,
    publishedAt: typeof e.publishedAt === "string" ? e.publishedAt : undefined,
  };
}

export async function readManifest(dir = updatesDir()): Promise<Record<string, unknown>> {
  try {
    return JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function getEntry(app: UpdateApp, dir = updatesDir()) {
  const manifest = await readManifest(dir);
  return validateEntry(manifest[app]);
}

/** apkUrl è relativo: i client lo risolvono rispetto all'URL del manifest (funziona dietro proxy e in locale). */
export function toPublic(app: UpdateApp, e: ManifestEntry): PublicManifest {
  return {
    app,
    packageName: e.packageName,
    versionCode: e.versionCode,
    versionName: e.versionName,
    apkUrl: `/api/app-updates/${app}/${encodeURIComponent(e.file)}`,
    sha256: e.sha256,
    size: e.size,
    notes: e.notes ?? "",
    minSupportedVersionCode: e.minSupportedVersionCode ?? 0,
    publishedAt: e.publishedAt ?? null,
  };
}

/** Apre l'APK solo se è esattamente quello indicato dal manifest. */
export async function openApk(app: UpdateApp, file: string, dir = updatesDir()) {
  const entry = await getEntry(app, dir);
  if (!entry || entry.file !== file || !FILE_RE.test(file)) return null;
  const full = path.join(dir, app, entry.file);
  try {
    const s = await stat(full);
    if (!s.isFile()) return null;
    return { entry, size: s.size, stream: () => Readable.toWeb(createReadStream(full)) as ReadableStream };
  } catch {
    return null;
  }
}
