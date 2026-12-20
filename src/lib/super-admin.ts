import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";

const superAdminEmail = "ettorelogreco@gmail.com";

/** Id dell'account superadmin (variabile Railway SUPERADMIN_USER_ID). Se impostato, l'email da sola non basta più. */
export function superAdminUserId(): string | null {
  return process.env.SUPERADMIN_USER_ID?.trim() || null;
}

export async function requireSuperAdmin() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  if (!isSuperAdmin(session.user)) notFound();
  return session.user;
}

export function isSuperAdmin(user: { id: string; email: string }) {
  if (!isSuperAdminEmail(user.email)) return false;
  const pinned = superAdminUserId();
  return pinned === null || user.id === pinned;
}

export function isSuperAdminEmail(email: string) {
  return email.toLowerCase() === superAdminEmail;
}
