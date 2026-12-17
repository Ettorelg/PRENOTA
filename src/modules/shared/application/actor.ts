import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { staffMembers } from "@/db/schema";
import { canActOnAppointment } from "@/modules/staff/domain/permissions";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type DeferredTask = () => Promise<unknown>;

/**
 * Chi esegue un'operazione di dominio. Dashboard: `actorUserId` = utente loggato.
 * Postazione: `actorUserId` = null e `actorLabel` = "Postazione: <dispositivo> · <operatore>".
 * `staffRestrictionId`: se presente, l'attore può agire solo sugli appuntamenti di quell'operatore (ruolo STAFF).
 */
export type ActorContext = { businessId: string; actorUserId?: string | null; actorLabel: string; staffRestrictionId?: string };

/** Esecuzione: dentro una transazione esistente (`tx`) con effetti post-commit raccolti da `defer`, oppure in una propria transazione. */
export type UnitOptions = { tx?: Tx; defer?: (task: DeferredTask) => void };

/** Errore di dominio con messaggio mostrabile all'utente (non ripetibile). */
export class DomainError extends Error { constructor(message: string, public details?: unknown) { super(message); } }

/**
 * Esegue `fn` nella transazione indicata o in una nuova. Gli effetti differiti (notifiche, lista d'attesa)
 * vengono eseguiti dopo il commit se la transazione è propria, altrimenti passati a `options.defer`.
 */
export async function runUnit<T>(options: UnitOptions | undefined, fn: (tx: Tx, defer: (task: DeferredTask) => void) => Promise<T>): Promise<T> {
  if (options?.tx) {
    const defer = options.defer ?? (() => { throw new Error("runUnit: defer richiesto quando si passa una transazione esterna."); });
    return fn(options.tx, defer);
  }
  const tasks: DeferredTask[] = [];
  const result = await db.transaction(tx => fn(tx, task => tasks.push(task)));
  for (const task of tasks) await task();
  return result;
}

/** Nota evento: gli eventi senza utente (postazione) riportano l'etichetta dell'attore. */
export function actorNote(actor: ActorContext, note?: string | null): string | undefined {
  if (actor.actorUserId) return note ?? undefined;
  return [note, actor.actorLabel].filter(Boolean).join(" · ");
}

export function assertStaffScope(actor: ActorContext, staffId: string, message: string) {
  if (!canActOnAppointment(actor, staffId)) throw new DomainError(message);
}

export async function staffIdForUser(businessId: string, userId: string) {
  const [member] = await db.select({ id: staffMembers.id }).from(staffMembers)
    .where(and(eq(staffMembers.businessId, businessId), eq(staffMembers.userId, userId), eq(staffMembers.active, true))).limit(1);
  return member?.id;
}

export const ACTIVE_APPOINTMENT_STATUSES = ["BOOKED", "CONFIRMED", "ARRIVED"] as const;
export const isActiveStatus = (status: string) => (ACTIVE_APPOINTMENT_STATUSES as readonly string[]).includes(status);
