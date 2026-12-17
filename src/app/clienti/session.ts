import { and, eq, isNull } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { customerRelations } from "@/db/schema";
import { auth } from "@/lib/auth";

/** Sessione del cliente per le schede dell'app; senza accesso porta al login e poi torna qui. */
export async function requireCustomer(next: string) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect(`/account/login?next=${encodeURIComponent(next)}`);
  if (session.user.emailVerified) await db.update(customerRelations).set({ userId: session.user.id, updatedAt: new Date() }).where(and(isNull(customerRelations.userId), eq(customerRelations.email, session.user.email.toLowerCase())));
  return session;
}

export const when = (iso: string, timezone: string) => new Date(iso).toLocaleString("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: timezone });
export const euro = (value: number) => value.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
export const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" }) : null);
