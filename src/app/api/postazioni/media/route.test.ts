import { beforeEach, describe, expect, it, vi } from "vitest";

const device = { id: "d", businessId: "44444444-4444-4444-4444-444444444444", name: "Cassa" };
const operator = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const stored: string[] = [];
let admin = true, authorized = true, configured = true;

vi.mock("@/lib/stations/auth", async () => {
  const { NextResponse } = await import("next/server");
  return { authenticateStation: async () => (authorized ? device : NextResponse.json({ error: "unauthorized" }, { status: 401 })) };
});
vi.mock("@/lib/stations/operations", () => {
  class OperationError extends Error {}
  return { ADMIN_PERMISSION: "admin", OperationError, operatorAllowed: async () => { if (!admin) throw new OperationError("Operazione riservata agli operatori amministratori."); return { name: "Admin" }; } };
});
vi.mock("@/lib/bucket", () => ({ bucketConfigured: () => configured, bucket: () => ({ bucketName: "b", client: {} }) }));
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl: async (_c: unknown, cmd: { input: { Key: string } }) => `https://s3.example/${cmd.input.Key}?sig=1` }));
vi.mock("@/lib/media-upload", async () => {
  const real = await vi.importActual<typeof import("@/lib/media-upload")>("@/lib/media-upload");
  return { ...real, storeBusinessImage: async (businessId: string, file: File) => { const key = `businesses/${businessId}/x-${file.name}`; stored.push(key); return key; } };
});

const { GET, POST } = await import("./route");

function upload(file: File | null, headers: Record<string, string> = { "x-operator-id": operator }) {
  const form = new FormData();
  if (file) form.set("file", file);
  return POST(new Request("http://localhost/api/postazioni/media", { method: "POST", body: form, headers: { authorization: "Bearer x", ...headers } }));
}
const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const image = (bytes: number, type = "image/jpeg", name = "foto.jpg", magic: number[] = JPEG) => { const data = new Uint8Array(bytes); data.set(magic.slice(0, bytes)); return new File([data], name, { type }); };

describe("POST /api/postazioni/media", () => {
  beforeEach(() => { admin = true; authorized = true; configured = true; stored.length = 0; });
  it("carica un'immagine valida di un operatore admin nel prefisso dell'attività", async () => {
    const res = await upload(image(1000));
    expect(res.status).toBe(200);
    expect((await res.json()).key).toBe(`businesses/${device.businessId}/x-foto.jpg`);
    expect(stored).toHaveLength(1);
  });
  it("rifiuta postazione non autenticata, operatore mancante o non admin", async () => {
    authorized = false; expect((await upload(image(10))).status).toBe(401); authorized = true;
    expect((await upload(image(10), {})).status).toBe(403);
    admin = false;
    const res = await upload(image(10));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/amministratori/);
    expect(stored).toHaveLength(0);
  });
  it("rifiuta formati non ammessi, file vuoti e oltre 5 MB", async () => {
    expect((await upload(image(10, "image/gif", "a.gif"))).status).toBe(400);
    expect((await upload(image(10, "application/pdf", "a.pdf"))).status).toBe(400);
    expect((await upload(image(0))).status).toBe(400);
    // Tipo dichiarato ammesso ma contenuto diverso (HTML/SVG/eseguibile rinominato): rifiutato.
    expect((await upload(image(100, "image/jpeg", "a.jpg", [0x3c, 0x73, 0x76, 0x67]))).status).toBe(400);
    expect((await upload(image(100, "image/png", "a.png", JPEG.map(() => 0)))).status).toBe(400);
    expect((await upload(null)).status).toBe(400);
    expect((await upload(image(5 * 1024 * 1024 + 1))).status).toBeGreaterThanOrEqual(400);
    expect(stored).toHaveLength(0);
  });
  it("503 se l'archivio immagini non è configurato", async () => {
    configured = false;
    expect((await upload(image(10))).status).toBe(503);
  });
});

describe("GET /api/postazioni/media", () => {
  beforeEach(() => { authorized = true; configured = true; });
  const get = (key: string) => GET(new Request(`http://localhost/api/postazioni/media?key=${encodeURIComponent(key)}`, { headers: { authorization: "Bearer x" } }));
  it("firma solo chiavi dell'attività della postazione", async () => {
    const ok = await get(`businesses/${device.businessId}/a.jpg`);
    expect(ok.status).toBe(200);
    expect((await ok.json()).url).toContain("sig=1");
    expect((await get("businesses/99999999-9999-9999-9999-999999999999/a.jpg")).status).toBe(404);
    expect((await get(`businesses/${device.businessId}/../x/a.jpg`)).status).toBe(404);
  });
});
