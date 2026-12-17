import { describe, expect, it } from "vitest";
import type { ActorContext, Tx } from "@/modules/shared/application/actor";
import { addAppointmentNote, setStatusFromStaffApp } from "./staff-app";

const mine = "11111111-1111-1111-1111-111111111111", other = "22222222-2222-2222-2222-222222222222";
const appointmentId = "33333333-3333-3333-3333-333333333333", businessId = "44444444-4444-4444-4444-444444444444";

/** Transazione finta: ogni catena drizzle risolve alla riga di appuntamento; registra le scritture. */
function fakeTx(row: Record<string, unknown>) {
  const writes: string[] = [];
  const chain = (kind: string): unknown => new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === "then") return (resolve: (value: unknown) => void) => resolve(kind === "select" ? [row] : []);
      return () => chain(kind);
    },
  });
  const tx = {
    select: () => chain("select"),
    update: () => { writes.push("update"); return chain("update"); },
    insert: () => { writes.push("insert"); return chain("insert"); },
  } as unknown as Tx;
  return { tx, writes };
}
const appointment = (staffId: string, status = "BOOKED") => ({ id: appointmentId, businessId, staffId, status, notes: null, paymentStatus: "NOT_DUE", paidAt: null, price: "30", customerRelationId: "c", serviceId: "s", startsAt: new Date() });
const staffActor: ActorContext = { businessId, actorUserId: "u", actorLabel: "Operatore", staffRestrictionId: mine };
const ownerActor: ActorContext = { businessId, actorUserId: "o", actorLabel: "Titolare" };
const options = (tx: Tx) => ({ tx, defer: () => undefined });

describe("app Staff: applicazione lato server dei permessi", () => {
  it("l'operatore non può cambiare stato a un appuntamento di un collega", async () => {
    const { tx, writes } = fakeTx(appointment(other));
    await expect(setStatusFromStaffApp(staffActor, { appointmentId, status: "ARRIVED" }, options(tx))).rejects.toThrow("solo i tuoi appuntamenti");
    expect(writes).toEqual([]);
  });
  it("l'operatore non può aggiungere note a un appuntamento di un collega", async () => {
    const { tx, writes } = fakeTx(appointment(other));
    await expect(addAppointmentNote(staffActor, { appointmentId, note: "ciao" }, options(tx))).rejects.toThrow("solo i tuoi appuntamenti");
    expect(writes).toEqual([]);
  });
  it("l'operatore segna arrivato un proprio appuntamento", async () => {
    const { tx, writes } = fakeTx(appointment(mine));
    await expect(setStatusFromStaffApp(staffActor, { appointmentId, status: "ARRIVED" }, options(tx))).resolves.toEqual({ changed: true });
    expect(writes).toEqual(["update", "insert"]);
  });
  it("il titolare agisce su qualunque appuntamento", async () => {
    const { tx } = fakeTx(appointment(other));
    await expect(addAppointmentNote(ownerActor, { appointmentId, note: "Allergia" }, options(tx))).resolves.toEqual({ notes: "Allergia" });
  });
  it("stati finali non modificabili dall'app", async () => {
    const { tx, writes } = fakeTx(appointment(mine, "COMPLETED"));
    await expect(setStatusFromStaffApp(staffActor, { appointmentId, status: "NO_SHOW" }, options(tx))).rejects.toThrow("non è consentito");
    expect(writes).toEqual([]);
  });
});
