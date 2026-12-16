import { PasswordlessLogin } from "../passwordless-login";

export default async function Page({ searchParams }: { searchParams: Promise<{ email?: string; code?: string; next?: string }> }) {
  const q = await searchParams;
  const next = q.next?.startsWith("/") && !q.next.startsWith("//") ? q.next : "/account";
  return <main className="auth-shell auth-customer"><section className="auth-card">
    <PasswordlessLogin redirectTo={next} initialEmail={q.email ?? ""} initialCode={/^\d{6}$/.test(q.code ?? "") ? q.code : ""} title="Accesso in corso" />
  </section></main>;
}
