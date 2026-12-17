/** Impronta SHA-256 del certificato di firma (keystore upload "alpha-prenota-upload.jks"). */
export const UPLOAD_CERT_SHA256 = "81:4F:DB:7E:21:D3:1E:30:91:A5:52:F6:4E:7C:48:CB:1F:D5:65:BD:E5:D9:F9:E3:40:C1:05:CD:0A:20:2D:70";
export const CLIENT_APP_PACKAGE = "it.alphasystemsrl.prenota.clienti";
export const CLIENT_APP_SCHEME = "it.alphasystemsrl.prenota.clienti";

export const STAFF_APP_SCHEME = "it.alphasystemsrl.prenota";
/** Schema del deep link di ritorno dal login nel browser: app clienti (?app=clienti) o app Staff. */
export const appScheme = (app: string | null) => (app === "clienti" ? CLIENT_APP_SCHEME : STAFF_APP_SCHEME);

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/**
 * Digital Asset Links per gli App Link https://…/s/* dell'app clienti.
 * Con Play App Signing Google rifirma l'app: aggiungere l'impronta della "chiave di firma dell'app"
 * (Play Console → Integrità app) in ANDROID_APP_SIGNING_SHA256 (più valori separati da virgola).
 */
export function assetLinks(extra = process.env.ANDROID_APP_SIGNING_SHA256 ?? "") {
  const fingerprints = [UPLOAD_CERT_SHA256, ...extra.split(",").map(v => v.trim().toUpperCase())].filter(v => FINGERPRINT.test(v));
  return [{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: CLIENT_APP_PACKAGE, sha256_cert_fingerprints: [...new Set(fingerprints)] },
  }];
}

/** Estrae lo slug di un salone da un QR/link: URL https del sito, schema dell'app o slug nudo. */
export function slugFromLink(raw: string, host = "prenota.alphasystemsrl.it"): string | null {
  const value = raw.trim();
  const slug = (s: string | undefined) => (s && /^[a-z0-9][a-z0-9-]{0,79}$/.test(s) ? s : null);
  if (/^[a-z0-9-]+$/.test(value)) return slug(value);
  try {
    const url = new URL(value);
    if (url.protocol === `${CLIENT_APP_SCHEME}:`) return slug((url.host === "s" ? url.pathname.split("/")[1] : url.pathname.split("/").filter(Boolean)[1]) ?? undefined);
    if (url.protocol !== "https:" || (url.hostname !== host && url.hostname !== "localhost")) return null;
    const match = /^\/s\/([^/?#]+)/.exec(url.pathname);
    return slug(match?.[1]);
  } catch { return null; }
}
