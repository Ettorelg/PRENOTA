import { describe, expect, it } from "vitest";
import { appScheme, assetLinks, CLIENT_APP_PACKAGE, slugFromLink, UPLOAD_CERT_SHA256 } from "./assetlinks";

describe("App Link dell'app clienti", () => {
  it("dichiara il package clienti con l'impronta del certificato di firma", () => {
    const [entry] = assetLinks("");
    expect(entry.relation).toEqual(["delegate_permission/common.handle_all_urls"]);
    expect(entry.target).toEqual({ namespace: "android_app", package_name: CLIENT_APP_PACKAGE, sha256_cert_fingerprints: [UPLOAD_CERT_SHA256] });
  });

  it("aggiunge l'impronta di Play App Signing e scarta valori non validi", () => {
    const play = "AA:".repeat(31) + "BB";
    const [entry] = assetLinks(` ${play.toLowerCase()}, non-valido, ${UPLOAD_CERT_SHA256}`);
    expect(entry.target.sha256_cert_fingerprints).toEqual([UPLOAD_CERT_SHA256, play]);
  });

  it("riconosce lo slug da link https, schema dell'app o slug nudo", () => {
    expect(slugFromLink("https://prenota.alphasystemsrl.it/s/nails-lab?install=1")).toBe("nails-lab");
    expect(slugFromLink("it.alphasystemsrl.prenota.clienti://s/barber-shop")).toBe("barber-shop");
    expect(slugFromLink("  studio-anna ")).toBe("studio-anna");
    expect(slugFromLink("https://evil.example.com/s/nails-lab")).toBeNull();
    expect(slugFromLink("http://prenota.alphasystemsrl.it/s/x")).toBeNull();
    expect(slugFromLink("https://prenota.alphasystemsrl.it/app")).toBeNull();
    expect(slugFromLink("javascript:alert(1)")).toBeNull();
  });

  it("schema di ritorno dal login per app", () => {
    expect(appScheme("clienti")).toBe("it.alphasystemsrl.prenota.clienti");
    expect(appScheme(null)).toBe("it.alphasystemsrl.prenota");
  });
});
