import Link from "next/link";
import { STATUS_LABEL, timeIn } from "@/lib/staff-app";

export type WorkRow = { id: string; startsAt: Date; status: string; serviceName: string; staffName: string; customerName: string };

export function WorkList({ rows, timezone, showStaff }: { rows: WorkRow[]; timezone: string; showStaff: boolean }) {
  return <ul className="work-list">{rows.map(row => <li key={row.id}>
    <Link className={`work-card${["COMPLETED", "CANCELLED", "NO_SHOW"].includes(row.status) ? " is-done" : ""}`} href={`/app/lavoro/appuntamenti/${row.id}`}>
      <time>{timeIn(row.startsAt, timezone)}</time>
      <div><strong>{row.customerName}</strong><p>{row.serviceName}{showStaff ? ` · ${row.staffName}` : ""}</p></div>
      <span className={`work-status s-${row.status}`}>{STATUS_LABEL[row.status] ?? row.status}</span>
    </Link>
  </li>)}</ul>;
}
