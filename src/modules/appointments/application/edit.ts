import { and, eq, sql } from "drizzle-orm";
import { appointmentAdditionalServices, appointmentEvents, appointmentProducts, appointments, inventoryMovements, inventoryProducts, services, staffServices } from "@/db/schema";
import { syncAppointmentPoints } from "@/modules/fidelity/application/points";
import { actorNote, assertStaffScope, DomainError, isActiveStatus, runUnit, type ActorContext, type Tx, type UnitOptions } from "@/modules/shared/application/actor";
import { servicePricingFor } from "../domain/pricing";
import { assertSlotAvailable, hasCompletedService, lockStaffSchedule } from "./booking";
import { lockAppointment } from "./status";

const OWN = "Puoi modificare solo i tuoi appuntamenti.";

/**
 * Controlli sulla nuova durata: lock per operatore, turno, assenze e sovrapposizioni (come lo spostamento).
 * `schedule: "overlap"` (solo postazione, su conferma esplicita dell'operatore) consente di sforare turno/assenze come un walk-in.
 */
export type ScheduleOption = { schedule?: "full" | "overlap" };

/** Cambio servizio principale (prezzo/durata ripetizione) con verifica della nuova durata. */
export async function changeAppointmentService(actor: ActorContext, input: { appointmentId: string; serviceId: string; durationMinutes?: number } & ScheduleOption, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const current = await lockAppointment(tx, actor.businessId, input.appointmentId);
    assertStaffScope(actor, current.staffId, OWN);
    if (!isActiveStatus(current.status)) throw new DomainError("Il servizio può essere cambiato solo su un appuntamento attivo.");
    const [service] = await tx.select({ id: services.id, name: services.name, durationMinutes: services.durationMinutes, price: services.price, repeatPrice: services.repeatPrice, repeatPriceEnabled: services.repeatPriceEnabled, repeatDurationMinutes: services.repeatDurationMinutes })
      .from(services).where(and(eq(services.id, input.serviceId), eq(services.businessId, actor.businessId), eq(services.active, true))).limit(1);
    if (!service) throw new DomainError("Servizio non disponibile.");
    const pricing = servicePricingFor(service, await hasCompletedService(tx, actor.businessId, current.customerRelationId, service.id, current.id), input.durationMinutes);
    const endsAt = new Date(current.startsAt.getTime() + pricing.durationMinutes * 60_000);
    if (endsAt > current.endsAt) {
      await lockStaffSchedule(tx, current.staffId);
      await assertSlotAvailable(tx, { businessId: actor.businessId, staffId: current.staffId, startsAt: current.startsAt, endsAt, timezone: current.timezone, excludeAppointmentId: current.id, schedule: input.schedule });
    }
    await tx.update(appointments).set({ serviceId: service.id, serviceName: service.name, durationMinutes: pricing.durationMinutes, price: pricing.price, endsAt, version: sql`${appointments.version} + 1`, updatedAt: new Date() }).where(eq(appointments.id, current.id));
    await tx.insert(appointmentEvents).values({ appointmentId: current.id, businessId: actor.businessId, type: "SERVICE_CHANGED", actorId: actor.actorUserId ?? null, note: actorNote(actor, `${current.serviceName} → ${service.name}${input.schedule === "overlap" ? " · fuori turno confermato" : ""}`) });
    return { price: pricing.price, durationMinutes: pricing.durationMinutes, endsAt: endsAt.toISOString() };
  });
}

/** Servizio aggiuntivo: allunga l'appuntamento di `durationMinutes` (0 = in parallelo) controllando l'appuntamento successivo. */
export async function addAdditionalService(actor: ActorContext, input: { appointmentId: string; serviceId: string; durationMinutes: number; price: number; extraId?: string } & ScheduleOption, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [current] = await tx.select().from(appointments).where(and(eq(appointments.id, input.appointmentId), eq(appointments.businessId, actor.businessId))).limit(1).for("update");
    if (!current || !isActiveStatus(current.status)) throw new DomainError("La prenotazione non può essere estesa.");
    assertStaffScope(actor, current.staffId, OWN);
    const [service] = await tx.select({ id: services.id, name: services.name }).from(services)
      .innerJoin(staffServices, and(eq(staffServices.serviceId, services.id), eq(staffServices.staffId, current.staffId), eq(staffServices.businessId, actor.businessId)))
      .where(and(eq(services.id, input.serviceId), eq(services.businessId, actor.businessId), eq(services.active, true))).limit(1);
    if (!service) throw new DomainError("Servizio non compatibile con questo operatore.");
    const newEnd = new Date(current.endsAt.getTime() + input.durationMinutes * 60_000);
    if (input.durationMinutes) {
      await lockStaffSchedule(tx, current.staffId);
      try {
        await assertSlotAvailable(tx, { businessId: actor.businessId, staffId: current.staffId, startsAt: current.startsAt, endsAt: newEnd, timezone: current.timezone, excludeAppointmentId: current.id, schedule: input.schedule });
      } catch (error) {
        if (error instanceof DomainError && (error.details as { code?: string } | undefined)?.code === "OVERLAP") throw new DomainError("Il tempo aggiunto si sovrappone all’appuntamento successivo.", error.details);
        throw error;
      }
    }
    const [extra] = await tx.insert(appointmentAdditionalServices).values({ ...(input.extraId ? { id: input.extraId } : {}), businessId: actor.businessId, appointmentId: current.id, serviceId: service.id, serviceName: service.name, durationMinutes: input.durationMinutes, price: input.price.toFixed(2) }).returning({ id: appointmentAdditionalServices.id });
    await tx.update(appointments).set({ endsAt: newEnd, durationMinutes: current.durationMinutes + input.durationMinutes, version: sql`${appointments.version} + 1`, updatedAt: new Date() }).where(eq(appointments.id, current.id));
    await tx.insert(appointmentEvents).values({ appointmentId: current.id, businessId: actor.businessId, type: "ADDITIONAL_SERVICE_ADDED", actorId: actor.actorUserId ?? null, note: actorNote(actor, `${service.name} · ${input.durationMinutes ? `${input.durationMinutes} min` : "in parallelo"} · € ${input.price.toFixed(2)}`) });
    return { extraId: extra.id };
  });
}

export async function removeAdditionalService(actor: ActorContext, input: { extraId: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [row] = await tx.select({ appointmentId: appointmentAdditionalServices.appointmentId, name: appointmentAdditionalServices.serviceName, duration: appointmentAdditionalServices.durationMinutes, staffId: appointments.staffId, startsAt: appointments.startsAt, endsAt: appointments.endsAt, appointmentDuration: appointments.durationMinutes, status: appointments.status })
      .from(appointmentAdditionalServices).innerJoin(appointments, eq(appointments.id, appointmentAdditionalServices.appointmentId))
      .where(and(eq(appointmentAdditionalServices.id, input.extraId), eq(appointmentAdditionalServices.businessId, actor.businessId), eq(appointments.businessId, actor.businessId))).limit(1);
    if (!row || !isActiveStatus(row.status)) throw new DomainError("Servizio aggiuntivo non modificabile.");
    assertStaffScope(actor, row.staffId, OWN);
    await tx.delete(appointmentAdditionalServices).where(eq(appointmentAdditionalServices.id, input.extraId));
    await tx.update(appointments).set({ endsAt: new Date(Math.max(row.startsAt.getTime(), row.endsAt.getTime() - row.duration * 60_000)), durationMinutes: Math.max(0, row.appointmentDuration - row.duration), version: sql`${appointments.version} + 1`, updatedAt: new Date() }).where(eq(appointments.id, row.appointmentId));
    await tx.insert(appointmentEvents).values({ appointmentId: row.appointmentId, businessId: actor.businessId, type: "ADDITIONAL_SERVICE_REMOVED", actorId: actor.actorUserId ?? null, note: actorNote(actor, row.name) });
  });
}

async function productTarget(tx: Tx, actor: ActorContext, appointmentId: string) {
  const [appointment] = await tx.select({ id: appointments.id, staffId: appointments.staffId, status: appointments.status }).from(appointments).where(and(eq(appointments.id, appointmentId), eq(appointments.businessId, actor.businessId))).limit(1).for("update");
  if (!appointment || ["CANCELLED", "NO_SHOW"].includes(appointment.status)) throw new DomainError("Prenotazione non disponibile.");
  assertStaffScope(actor, appointment.staffId, "Puoi gestire solo i tuoi appuntamenti.");
  return appointment;
}

/** Articolo di magazzino usato/venduto: scala la giacenza e registra il movimento. */
export async function addInventoryProductToAppointment(actor: ActorContext, input: { appointmentId: string; productId: string; quantity: number; lineId?: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const appointment = await productTarget(tx, actor, input.appointmentId);
    const [product] = await tx.select({ id: inventoryProducts.id, name: inventoryProducts.name, stock: inventoryProducts.stock, price: inventoryProducts.salePrice }).from(inventoryProducts).where(and(eq(inventoryProducts.id, input.productId), eq(inventoryProducts.businessId, actor.businessId))).limit(1).for("update");
    if (!product || product.stock < input.quantity) throw new DomainError("Articolo non disponibile o giacenza insufficiente.");
    const [line] = await tx.insert(appointmentProducts).values({ ...(input.lineId ? { id: input.lineId } : {}), businessId: actor.businessId, appointmentId: appointment.id, productId: product.id, description: product.name, quantity: input.quantity, unitPrice: product.price }).returning({ id: appointmentProducts.id });
    await tx.update(inventoryProducts).set({ stock: sql`${inventoryProducts.stock} - ${input.quantity}`, updatedAt: new Date() }).where(eq(inventoryProducts.id, product.id));
    await tx.insert(inventoryMovements).values({ businessId: actor.businessId, productId: product.id, quantity: -input.quantity, reason: "PRENOTAZIONE", note: `Prenotazione ${appointment.id}` });
    await tx.insert(appointmentEvents).values({ appointmentId: appointment.id, businessId: actor.businessId, type: "PRODUCT_ADDED", actorId: actor.actorUserId ?? null, note: actorNote(actor, `${product.name} × ${input.quantity}`) });
    await syncAppointmentPoints(tx, actor.businessId, appointment.id);
    return { lineId: line.id };
  });
}

/** Articolo libero (descrizione + prezzo), senza movimento di magazzino. */
export async function addCustomProductToAppointment(actor: ActorContext, input: { appointmentId: string; description: string; quantity: number; unitPrice: number; lineId?: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const appointment = await productTarget(tx, actor, input.appointmentId);
    const [line] = await tx.insert(appointmentProducts).values({ ...(input.lineId ? { id: input.lineId } : {}), businessId: actor.businessId, appointmentId: appointment.id, productId: null, description: input.description, quantity: input.quantity, unitPrice: input.unitPrice.toFixed(2) }).returning({ id: appointmentProducts.id });
    await tx.insert(appointmentEvents).values({ appointmentId: appointment.id, businessId: actor.businessId, type: "CUSTOM_PRODUCT_ADDED", actorId: actor.actorUserId ?? null, note: actorNote(actor, `${input.description} × ${input.quantity} · € ${input.unitPrice.toFixed(2)}`) });
    await syncAppointmentPoints(tx, actor.businessId, appointment.id);
    return { lineId: line.id };
  });
}

/** Rimozione articolo: se di magazzino, ricarica la giacenza (STORNO_PRENOTAZIONE). */
export async function removeProductFromAppointment(actor: ActorContext, input: { lineId: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [row] = await tx.select({ id: appointmentProducts.id, appointmentId: appointmentProducts.appointmentId, productId: appointmentProducts.productId, quantity: appointmentProducts.quantity, description: appointmentProducts.description, staffId: appointments.staffId, status: appointments.status })
      .from(appointmentProducts).innerJoin(appointments, eq(appointments.id, appointmentProducts.appointmentId))
      .where(and(eq(appointmentProducts.id, input.lineId), eq(appointmentProducts.businessId, actor.businessId), eq(appointments.businessId, actor.businessId))).limit(1);
    if (!row) throw new DomainError("Articolo non trovato.");
    if (!isActiveStatus(row.status)) throw new DomainError("Non puoi modificare gli articoli di una prenotazione conclusa.");
    assertStaffScope(actor, row.staffId, OWN);
    await tx.delete(appointmentProducts).where(eq(appointmentProducts.id, input.lineId));
    if (row.productId) {
      await tx.update(inventoryProducts).set({ stock: sql`${inventoryProducts.stock} + ${row.quantity}`, updatedAt: new Date() }).where(and(eq(inventoryProducts.id, row.productId), eq(inventoryProducts.businessId, actor.businessId)));
      await tx.insert(inventoryMovements).values({ businessId: actor.businessId, productId: row.productId, quantity: row.quantity, reason: "STORNO_PRENOTAZIONE", note: `Rimosso da prenotazione: ${row.description}` });
    }
    await tx.insert(appointmentEvents).values({ appointmentId: row.appointmentId, businessId: actor.businessId, type: "PRODUCT_REMOVED", actorId: actor.actorUserId ?? null, note: actorNote(actor, `${row.description} × ${row.quantity}`) });
  });
}

/** Modifica prezzo con controllo di versione (ottimistico) e adeguamento punti se già completato. */
export async function updateAppointmentPrice(actor: ActorContext, input: { appointmentId: string; price: number; expectedVersion?: number }, options?: UnitOptions) {
  const price = input.price.toFixed(2);
  return runUnit(options, async tx => {
    const [current] = await tx.select({ price: appointments.price, status: appointments.status, customerId: appointments.customerRelationId, version: appointments.version, staffId: appointments.staffId })
      .from(appointments).where(and(eq(appointments.id, input.appointmentId), eq(appointments.businessId, actor.businessId))).limit(1);
    if (!current) throw new DomainError("Appuntamento non disponibile.");
    assertStaffScope(actor, current.staffId, OWN);
    const updated = await tx.update(appointments).set({ price, version: sql`${appointments.version} + 1`, updatedAt: new Date() })
      .where(and(eq(appointments.id, input.appointmentId), eq(appointments.businessId, actor.businessId), eq(appointments.version, input.expectedVersion ?? current.version))).returning({ id: appointments.id });
    if (!updated.length) throw new DomainError("L’appuntamento è stato modificato. Aggiorna l’agenda e riprova.");
    await syncAppointmentPoints(tx, actor.businessId, input.appointmentId, { previous: Number(current.price), next: input.price });
    await tx.insert(appointmentEvents).values({ appointmentId: input.appointmentId, businessId: actor.businessId, type: "PRICE_CHANGED", actorId: actor.actorUserId ?? null, note: actorNote(actor, `${Number(current.price).toFixed(2)} → ${price}`) });
    return { price };
  });
}
