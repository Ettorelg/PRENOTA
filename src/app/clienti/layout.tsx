import type { Metadata } from "next";

export const metadata: Metadata = { title: "Alpha Prenota · I miei saloni" };

export default function ClientiLayout({ children }: { children: React.ReactNode }) {
  return <main className="client-shell">{children}</main>;
}
