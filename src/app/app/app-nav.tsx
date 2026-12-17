import Link from "next/link";
import { redirect } from "next/navigation";
import { AppNavLinks, type NavGroup } from "./app-nav-links";
import { requireBusinessContext } from "@/lib/business-context";
import { terminology } from "@/lib/business-settings";

const STAFF_TABS = [
  { href: "/app/lavoro", icon: "☀", label: "Oggi" },
  { href: "/app/lavoro/agenda", icon: "▤", label: "Agenda" },
  { href: "/app/lavoro/clienti", icon: "●", label: "Clienti" },
  { href: "/app/staff", icon: "◷", label: "Assenze" },
  { href: "/app/lavoro/profilo", icon: "☺", label: "Profilo" },
];

export async function AppNav({ businessName, role, agendaAccess = false, staffAccess = false }: { businessName: string; role: string; agendaAccess?: boolean; staffAccess?: boolean }) {
  const staffOnly = role === "STAFF";
  if (staffOnly && !agendaAccess && !staffAccess) redirect("/app/lavoro");
  const context = await requireBusinessContext();
  const legacy = terminology(context.businessType), v = context.vocabulary;
  const words = { ...legacy, services: v.services, customers: legacy.customers === "Clienti" ? v.customers : legacy.customers, staff: v.staff };
  const has = (module: string) => context.modules.includes(module as never);

  const groups: NavGroup[] = staffOnly
    ? [{ title: "Il mio lavoro", items: [{ href: "/app/agenda", icon: "▦", label: "Agenda" }, { href: "/app/staff", icon: "◷", label: "Le mie assenze" }] }]
    : [
      { title: "Panoramica", items: [{ href: "/app", icon: "⌂", label: "Home" }] },
      { title: "Attività", items: [
        { href: "/app/profile", icon: "◈", label: `${words.profile} e orari` },
        ...(has("STAFF") ? [{ href: "/app/staff", icon: "♟", label: words.staff }] : []),
        { href: "/app/services", icon: "✦", label: words.services },
        { href: "/app/prenotazione-online", icon: "⌘", label: "Prenotazione online" },
      ] },
      { title: "Il lavoro di oggi", items: [
        { href: "/app/lavoro", icon: "☀", label: "Oggi" },
        { href: "/app/lavoro/agenda", icon: "▤", label: "Settimana" },
      ] },
      { title: "Clienti", items: [
        { href: "/app/customers", icon: "●", label: words.customers },
        ...(context.category === "GROOMING" || context.category === "PET_BOARDING" ? [{ href: "/app/animali", icon: "🐾", label: "Animali" }, { href: "/app/animali/richiami", icon: "↻", label: "Richiami in scadenza" }] : []),
        ...(context.category === "PET_BOARDING" ? [{ href: "/app/pensione", icon: "⌂", label: "Pensione" }] : []),
        ...(context.category === "TATTOO" || context.category === "GROOMING" || context.category === "PET_BOARDING" ? [{ href: "/app/consensi", icon: "✍", label: "Consensi informati" }] : []),
        { href: "/app/agenda", icon: "▦", label: "Agenda (consultazione)" },
        ...(has("FIDELITY") ? [{ href: "/app/fidelity", icon: "★", label: "Fidelity" }, { href: "/app/fidelity#promozioni", icon: "%", label: "Promozioni" }] : []),
      ] },
      { title: "Report", items: [
        ...(has("STATISTICS") ? [{ href: "/app/statistics", icon: "↗", label: "Statistiche" }] : []),
        { href: "/app/scontrini", icon: "▭", label: "Scontrini fiscali" },
        ...(has("PAYMENTS") ? [{ href: "/app/sospesi", icon: "€", label: "Incassi e sospesi" }] : []),
        { href: "/app/pacchetti", icon: "◫", label: "Pacchetti e gift card" },
        ...(has("INVENTORY") ? [{ href: "/app/inventory", icon: "▤", label: "Magazzino" }] : []),
      ] },
      { title: "Dispositivi", items: [
        { href: "/app/dispositivi", icon: "▣", label: "Postazioni" },
        { href: "/app/dispositivi#registratore", icon: "⎙", label: "Registratore fiscale" },
      ] },
      { title: "Account", items: [{ href: "/app/settings/promemoria", icon: "⏰", label: "Promemoria clienti" }, { href: "/app/settings/profilo", icon: "◎", label: "Categoria e profilo" }, { href: "/app/settings", icon: "⚙", label: "Account e funzioni" }, { href: "/app/abbonamento", icon: "€", label: "Abbonamento" }] },
    ];

  if (staffOnly) return <AppNavLinks groups={[]} businessName={businessName} roleLabel="App Staff" tabs={STAFF_TABS}/>;
  const licence = context.licence;
  const banner = role !== "OWNER" ? null
    : licence.active && licence.kind === "grace" ? <p className="error-message billing-banner" role="alert">Pagamento dell’abbonamento non riuscito: aggiornalo entro il {licence.graceEndsAt.toLocaleDateString("it-IT", { timeZone: "Europe/Rome" })} per evitare la sospensione. <Link href="/app/abbonamento">Vai ad Abbonamento</Link></p>
    : licence.active && licence.kind === "trial" && licence.daysLeft <= 3 ? <p className="muted billing-banner">La prova gratuita termina tra {licence.daysLeft} giorn{licence.daysLeft === 1 ? "o" : "i"}. <Link href="/app/abbonamento">Scegli un piano</Link></p>
    : null;
  return <><AppNavLinks groups={groups} businessName={businessName} roleLabel={role === "OWNER" ? "Titolare" : "Staff"}/>{banner}</>;
}
