import { and, eq, isNull } from "drizzle-orm";
import { headers } from "next/headers";
import { db } from "@/db/client";
import { customerRelations } from "@/db/schema";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { customerSummary } from "@/lib/customer-app/summary";

export const dynamic = "force-dynamic";

/** Riepilogo del cliente collegato (appuntamenti, punti, gift card, pacchetti di tutti i saloni). Solo i propri dati. */
export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "Accedi per vedere le tue prenotazioni." }, { status: 401 });
  // Come /account: collega le schede cliente con la stessa email verificata.
  if (session.user.emailVerified) await db.update(customerRelations).set({ userId: session.user.id, updatedAt: new Date() }).where(and(isNull(customerRelations.userId), eq(customerRelations.email, session.user.email.toLowerCase())));
  return NextResponse.json(await customerSummary(session.user.id), { headers: { "Cache-Control": "no-store" } });
}
