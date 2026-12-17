import webpush from "web-push";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { businessMemberships, customerRelations, staffMembers } from "@/db/schema";
import { fcmConfigured, sendFcm } from "@/lib/fcm";

export async function ensurePushSchema() {
  await db.execute(sql`create table if not exists push_subscriptions (endpoint text primary key, user_id uuid not null references users(id) on delete cascade, p256dh text not null, auth text not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now())`);
  await db.execute(sql`create index if not exists push_subscriptions_user_idx on push_subscriptions(user_id)`);
  await db.execute(sql`create table if not exists native_push_tokens (token text primary key, user_id uuid not null references users(id) on delete cascade, platform text not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now())`);
  await db.execute(sql`create index if not exists native_push_tokens_user_idx on native_push_tokens(user_id)`);
  // Quale app ha registrato il token: "staff" (gestionale) o "clienti" (app Alpha Prenota per i clienti).
  await db.execute(sql`alter table native_push_tokens add column if not exists app text not null default 'staff'`);
}

/** Destinatari: "team" → app Staff, "customer" → app Clienti; senza indicazione tutte le app native. */
export type PushAudience = "team" | "customer";
export const nativeAppFor = (audience?: PushAudience) => (audience === "team" ? "staff" : audience === "customer" ? "clienti" : null);

export function pushConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) || fcmConfigured();
}

/** Notifica titolari dell'attività e l'operatore assegnato (se ha un account). */
export async function notifyBusinessTeam(input: { businessId: string; staffId?: string | null; title: string; body: string; url?: string }) {
  if (!pushConfigured()) return false;
  const owners = await db.select({ userId: businessMemberships.userId }).from(businessMemberships).where(and(eq(businessMemberships.businessId, input.businessId), eq(businessMemberships.role, "OWNER")));
  const staff = input.staffId ? await db.select({ userId: staffMembers.userId }).from(staffMembers).where(and(eq(staffMembers.businessId, input.businessId), eq(staffMembers.id, input.staffId), isNotNull(staffMembers.userId))) : [];
  const userIds = [...new Set([...owners, ...staff].map(row => row.userId).filter((id): id is string => Boolean(id)))];
  const results = await Promise.all(userIds.map(userId => sendPushToUser({ userId, title: input.title, body: input.body, url: input.url, audience: "team" })));
  return results.some(Boolean);
}

export async function sendPushToCustomer(input: { businessId: string; email?: string | null; title: string; body: string; url?: string }) {
  if (!pushConfigured() || !input.email) return false;
  const [customer] = await db.select({ userId: customerRelations.userId }).from(customerRelations).where(and(eq(customerRelations.businessId, input.businessId), eq(customerRelations.email, input.email.toLowerCase()), isNotNull(customerRelations.userId))).limit(1);
  if (!customer?.userId) return false;
  return sendPushToUser({userId:customer.userId,title:input.title,body:input.body,url:input.url,audience:"customer"});
}

export async function sendPushToUser(input:{userId:string;title:string;body:string;url?:string;audience?:PushAudience}){
  if (!pushConfigured()) return false;
  await ensurePushSchema();
  let sent = false;
  if (fcmConfigured()) {
    const app = nativeAppFor(input.audience);
    const tokens = await db.execute(sql`select token from native_push_tokens where user_id = ${input.userId} ${app ? sql`and app = ${app}` : sql``}`);
    for (const { token } of tokens.rows as Array<{ token: string }>) {
      const result = await sendFcm(token, { ...input, url: input.url ?? (app === "clienti" ? "/clienti" : undefined) }).catch(error => { console.error("FCM error", error instanceof Error ? error.message : error); return "failed" as const; });
      if (result === "sent") sent = true;
      if (result === "invalid") await db.execute(sql`delete from native_push_tokens where token = ${token}`);
    }
  }
  if (!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return sent;
  const subscriptions = await db.execute(sql`select endpoint, p256dh, auth from push_subscriptions where user_id = ${input.userId}`);
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:privacy@alphasystemsrl.it", process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  for (const item of subscriptions.rows as Array<{endpoint:string;p256dh:string;auth:string}>) {
    try {
      await webpush.sendNotification({ endpoint: item.endpoint, keys: { p256dh: item.p256dh, auth: item.auth } }, JSON.stringify({ title: input.title, body: input.body, url: input.url ?? "/account", icon: "/pwa/icon-192.png" }));
      sent = true;
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      console.error("Push delivery failed",status ?? "unknown",error instanceof Error ? error.message : error);
      if (status === 404 || status === 410) await db.execute(sql`delete from push_subscriptions where endpoint = ${item.endpoint}`);
    }
  }
  return sent;
}
