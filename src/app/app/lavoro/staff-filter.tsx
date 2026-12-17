import Link from "next/link";

/** Filtro operatore (solo titolare). */
export function StaffFilter({ staff, current, base }: { staff: { id: string; name: string }[]; current?: string; base: string }) {
  const href = (id?: string) => { const [path, query] = base.split("?"); const params = new URLSearchParams(query); if (id) params.set("staff", id); else params.delete("staff"); const qs = params.toString(); return qs ? `${path}?${qs}` : path; };
  return <nav className="work-filter" aria-label="Filtra per operatore">
    <Link href={href()} aria-current={!current ? "true" : undefined}>Tutti</Link>
    {staff.map(member => <Link key={member.id} href={href(member.id)} aria-current={current === member.id ? "true" : undefined}>{member.name}</Link>)}
  </nav>;
}
