#!/usr/bin/env node
// Pubblica un APK firmato per l'aggiornamento in-app.
// Uso: node scripts/publish-apk.mjs <postazione|staff|clienti> <file.apk> [--notes "testo"] [--min-supported <versionCode>]
// Copia l'APK in app-updates/<app>/ (rimuovendo le versioni precedenti), calcola sha256 e
// aggiorna app-updates/manifest.json leggendo package/versionCode/versionName con aapt.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const APPS = {
  postazione: { packageName: "it.alphasystemsrl.prenota.postazione", prefix: "alpha-prenota-postazione" },
  staff: { packageName: "it.alphasystemsrl.prenota", prefix: "alpha-prenota-staff" },
  clienti: { packageName: "it.alphasystemsrl.prenota.clienti", prefix: "alpha-prenota-clienti" },
};

const args = process.argv.slice(2);
const [app, apkPath] = args;
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
if (!APPS[app] || !apkPath || !existsSync(apkPath)) {
  console.error("Uso: node scripts/publish-apk.mjs <postazione|staff|clienti> <file.apk> [--notes \"...\"] [--min-supported N]");
  process.exit(1);
}

function findAapt() {
  if (process.env.AAPT) return process.env.AAPT;
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? "/opt/android-sdk";
  const bt = path.join(sdk, "build-tools");
  const versions = existsSync(bt) ? readdirSync(bt).sort().reverse() : [];
  for (const v of versions) for (const tool of ["aapt2", "aapt"]) {
    const p = path.join(bt, v, tool);
    if (existsSync(p)) return p;
  }
  return "aapt2";
}

const badging = execFileSync(findAapt(), ["dump", "badging", apkPath], { encoding: "utf8", maxBuffer: 64 << 20 });
const pkg = /package: name='([^']+)' versionCode='(\d+)' versionName='([^']*)'/.exec(badging);
if (!pkg) throw new Error("Impossibile leggere package/versione dall'APK");
const [, packageName, versionCodeRaw, versionName] = pkg;
if (packageName !== APPS[app].packageName) throw new Error(`Package ${packageName} non corrisponde a ${APPS[app].packageName}`);
const versionCode = Number(versionCodeRaw);

const root = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "app-updates");
const manifestPath = path.join(root, "manifest.json");
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : {};
const previous = manifest[app];
if (previous && previous.versionCode > versionCode) throw new Error(`versionCode ${versionCode} inferiore a quello pubblicato (${previous.versionCode})`);

const data = readFileSync(apkPath);
const sha256 = createHash("sha256").update(data).digest("hex");
const file = `${APPS[app].prefix}-${versionName}.apk`;
const dir = path.join(root, app);
mkdirSync(dir, { recursive: true });
for (const f of readdirSync(dir)) if (f !== file) rmSync(path.join(dir, f)); // solo l'ultima versione in git
copyFileSync(apkPath, path.join(dir, file));

manifest[app] = {
  packageName,
  versionCode,
  versionName,
  file,
  sha256,
  size: statSync(apkPath).size,
  notes: opt("--notes") ?? previous?.notes ?? "",
  minSupportedVersionCode: Number(opt("--min-supported") ?? previous?.minSupportedVersionCode ?? 0),
  publishedAt: new Date().toISOString(),
};
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
console.log(`Pubblicato ${app} ${versionName} (${versionCode}) sha256=${sha256}`);
