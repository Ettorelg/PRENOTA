import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getEntry, openApk, toPublic, validateEntry } from "./manifest";

const apk = Buffer.from("PK\u0003\u0004fake-apk-content");
const sha = createHash("sha256").update(apk).digest("hex");
let dir = "";

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "app-updates-"));
  mkdirSync(path.join(dir, "postazione"));
  writeFileSync(path.join(dir, "postazione", "p-0.6.0.apk"), apk);
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({
    postazione: { packageName: "it.alphasystemsrl.prenota.postazione", versionCode: 8, versionName: "0.6.0", file: "p-0.6.0.apk", sha256: sha, size: apk.length, notes: "Novità" },
    staff: { packageName: "x.y", versionCode: 5, versionName: "1.4.0", file: "../etc/passwd", sha256: sha, size: 1 },
  }));
  process.env.APP_UPDATES_DIR = dir;
});
afterAll(() => { delete process.env.APP_UPDATES_DIR; });

describe("manifest aggiornamenti app", () => {
  it("espone versione, hash e URL relativo", async () => {
    const e = await getEntry("postazione", dir);
    expect(e).not.toBeNull();
    const pub = toPublic("postazione", e!);
    expect(pub).toMatchObject({ versionCode: 8, versionName: "0.6.0", sha256: sha, size: apk.length, apkUrl: "/api/app-updates/postazione/p-0.6.0.apk", minSupportedVersionCode: 0 });
  });

  it("scarta voci con nomi file pericolosi o hash non validi", async () => {
    expect(await getEntry("staff", dir)).toBeNull();
    expect(validateEntry({ packageName: "a.b", versionCode: 1, versionName: "1", file: "a.apk", sha256: "xyz", size: 1 })).toBeNull();
    expect(validateEntry(null)).toBeNull();
  });

  it("serve solo l'APK del manifest", async () => {
    expect(await openApk("postazione", "altro.apk", dir)).toBeNull();
    const ok = await openApk("postazione", "p-0.6.0.apk", dir);
    expect(ok?.size).toBe(apk.length);
    const body = Buffer.from(await new Response(ok!.stream()).arrayBuffer());
    expect(createHash("sha256").update(body).digest("hex")).toBe(sha);
  });

  it("route manifest e download", async () => {
    const manifestRoute = await import("@/app/api/app-updates/[app]/route");
    const res = await manifestRoute.GET(new Request("http://x/api/app-updates/postazione"), { params: Promise.resolve({ app: "postazione" }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await res.json()).versionCode).toBe(8);
    const missing = await manifestRoute.GET(new Request("http://x"), { params: Promise.resolve({ app: "boh" }) });
    expect(missing.status).toBe(404);
    const fileRoute = await import("@/app/api/app-updates/[app]/[file]/route");
    const dl = await fileRoute.GET(new Request("http://x"), { params: Promise.resolve({ app: "postazione", file: "p-0.6.0.apk" }) });
    expect(dl.status).toBe(200);
    expect(dl.headers.get("content-type")).toBe("application/vnd.android.package-archive");
    expect(createHash("sha256").update(Buffer.from(await dl.arrayBuffer())).digest("hex")).toBe(sha);
  });
});

describe("app clienti negli aggiornamenti in-app", () => {
  it("'clienti' è un'app aggiornabile", async () => {
    const { isUpdateApp } = await import("./manifest");
    expect(isUpdateApp("clienti")).toBe(true);
    expect(isUpdateApp("altro")).toBe(false);
  });
});
