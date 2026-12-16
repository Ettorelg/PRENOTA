import { createSign } from "node:crypto";

type ServiceAccount = { client_email: string; private_key: string; project_id: string };
let cached: { token: string; expiresAt: number } | undefined;

function serviceAccount(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    const json = JSON.parse(raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8")) as ServiceAccount;
    return json.client_email && json.private_key && json.project_id ? json : null;
  } catch {
    console.error("FIREBASE_SERVICE_ACCOUNT non valido");
    return null;
  }
}

export function fcmConfigured() {
  return serviceAccount() !== null;
}

async function accessToken(account: ServiceAccount) {
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: account.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(account.private_key.replace(/\\n/g, "\n"), "base64url");
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }) });
  if (!response.ok) throw new Error(`OAuth Google ${response.status}`);
  const data = await response.json() as { access_token: string; expires_in: number };
  cached = { token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  return data.access_token;
}

/** Invia una notifica FCM. Restituisce "invalid" se il token va eliminato. */
export async function sendFcm(token: string, message: { title: string; body: string; url?: string }): Promise<"sent" | "invalid" | "failed"> {
  const account = serviceAccount();
  if (!account) return "failed";
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken(account)}`, "Content-Type": "application/json" },
    body: JSON.stringify({ message: { token, notification: { title: message.title, body: message.body }, data: { url: message.url ?? "/app" }, android: { priority: "high", notification: { channel_id: "default", default_sound: true } } } }),
  });
  if (response.ok) return "sent";
  const text = await response.text();
  if (response.status === 404 || text.includes("UNREGISTERED") || text.includes("INVALID_ARGUMENT")) return "invalid";
  console.error("FCM delivery failed", response.status, text.slice(0, 300));
  return "failed";
}
