import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { db } from "@/db/client";
import { and, eq } from "drizzle-orm";
import { businessMemberships } from "@/db/schema";

/** Titolare con attività: configurazione guidata. Senza attività: area cliente (le attività sono create con la licenza). */
export default async function OnboardingPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const [owner] = await db.select({ id: businessMemberships.businessId }).from(businessMemberships).where(and(eq(businessMemberships.userId, session.user.id), eq(businessMemberships.role, "OWNER"))).limit(1);
  redirect(owner ? "/onboarding/configura" : "/account");
}
