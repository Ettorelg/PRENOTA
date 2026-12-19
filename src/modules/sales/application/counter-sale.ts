import { sql } from "drizzle-orm";
import { ensureCounterSaleSchema } from "@/lib/ensure-counter-sale-schema";
import { DomainError, runUnit, type ActorContext, type Tx, type UnitOptions } from "@/modules/shared/application/actor";
import { creditPoints } from "@/modules/fidelity/application/points";
import { calculateEarnedPoints, type FidelityAwardMode } from "@/modules/fidelity/domain/rewards";

export type CounterSaleLine = { lineId?: string; productId?: string | null; description?: string | null; quantity: number; unitPrice?: number | null };
export type CounterSaleInput = { saleId: string; method: "CASH" | "CARD" | "TRANSFER" | "OTHER"; customerId?: string | null; lines: CounterSaleLine[]; inventoryEnabled: boolean };

const cents = (value: number) => Math.round(value * 100);

/**
 * Vendita al banco (senza appuntamento): articoli di magazzino al prezzo di vendita (scarico giacenza, movimento VENDITA,
 * rifiuto se insufficiente: stessa regola di appointment.product.add) e/o righe libere (descrizione + prezzo, nessun movimento).
 * Se la riga articolo porta `unitPrice` (prezzo mostrato in cassa e battuto sullo scontrino, anche offline) vale quello,
 * così totale registrato e scontrino coincidono anche se il prezzo di listino è cambiato nel frattempo.
 * Incasso ricevuto subito con `method`; compare nel report incassi come COUNTER_SALE.
 */
export async function sellAtCounter(actor: ActorContext, input: CounterSaleInput, options?: UnitOptions) {
  await ensureCounterSaleSchema();
  return runUnit(options, async tx => {
    if (!input.lines.length) throw new DomainError("Aggiungi almeno un articolo.");
    if (input.customerId) {
      const [customer] = (await tx.execute(sql`select id from customer_relations where id=${input.customerId} and business_id=${actor.businessId}`)).rows;
      if (!customer) throw new DomainError("Cliente non trovato.");
    }
    const lines: { id: string; productId: string | null; description: string; quantity: number; unitPrice: number }[] = [];
    for (const line of input.lines) {
      if (line.productId) {
        if (!input.inventoryEnabled) throw new DomainError("Modulo magazzino non attivo.");
        const [product] = (await tx.execute(sql`select id, name, stock, sale_price from inventory_products where id=${line.productId} and business_id=${actor.businessId} for update`)).rows as { id: string; name: string; stock: number; sale_price: string }[];
        if (!product) throw new DomainError("Articolo non trovato.");
        if (Number(product.stock) < line.quantity) throw new DomainError(`${product.name}: giacenza insufficiente (${product.stock}).`);
        await tx.execute(sql`update inventory_products set stock=stock-${line.quantity}, updated_at=now() where id=${product.id}`);
        await tx.execute(sql`insert into inventory_movements(business_id,product_id,quantity,reason,note) values(${actor.businessId},${product.id},${-line.quantity},'VENDITA',${`Vendita al banco ${input.saleId}`})`);
        lines.push({ id: line.lineId ?? crypto.randomUUID(), productId: product.id, description: product.name, quantity: line.quantity, unitPrice: line.unitPrice ?? Number(product.sale_price) });
      } else {
        if (!line.description || line.unitPrice == null) throw new DomainError("Indica un articolo di magazzino oppure descrizione e prezzo.");
        lines.push({ id: line.lineId ?? crypto.randomUUID(), productId: null, description: line.description, quantity: line.quantity, unitPrice: line.unitPrice });
      }
    }
    const totalCents = lines.reduce((sum, l) => sum + cents(l.unitPrice) * l.quantity, 0);
    if (totalCents <= 0) throw new DomainError("Totale della vendita non valido.");
    const total = (totalCents / 100).toFixed(2);
    await tx.execute(sql`insert into counter_sales(id,business_id,customer_relation_id,total,method,sold_by) values(${input.saleId},${actor.businessId},${input.customerId ?? null},${total},${input.method},${actor.actorLabel})`);
    for (const l of lines) await tx.execute(sql`insert into counter_sale_lines(id,sale_id,product_id,description,quantity,unit_price) values(${l.id},${input.saleId},${l.productId},${l.description},${l.quantity},${l.unitPrice.toFixed(2)})`);
    const fidelityPoints = input.customerId ? await creditSalePoints(tx, actor.businessId, input.customerId, totalCents / 100) : 0;
    if (fidelityPoints) await tx.execute(sql`update counter_sales set fidelity_points=${fidelityPoints} where id=${input.saleId}`);
    return { saleId: input.saleId, total, method: input.method, customerId: input.customerId ?? null, fidelityPoints, lines: lines.map(l => ({ lineId: l.id, productId: l.productId, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice.toFixed(2) })) };
  });
}

/** Punti Fidelity sulla vendita al banco: solo in modalità BY_SPEND (le modalità per servizio/prenotazione non si applicano agli articoli). */
async function creditSalePoints(tx: Tx, businessId: string, customerId: string, amount: number) {
  const [settings] = (await tx.execute(sql`select award_mode, spend_cents, points_award, points_validity_months from fidelity_settings where business_id=${businessId}`)).rows as { award_mode: string; spend_cents: number; points_award: number; points_validity_months: number }[];
  if (!settings || settings.award_mode !== "BY_SPEND") return 0;
  const points = calculateEarnedPoints(amount, Number(settings.spend_cents), Number(settings.points_award), settings.award_mode as FidelityAwardMode);
  if (points > 0) await creditPoints(tx, businessId, customerId, points, Number(settings.points_validity_months));
  return points;
}

export type CounterSaleVoidInput = { saleId: string; reason: string };

/**
 * Storno di una vendita al banco (v11, permesso cassa.storno), come l'annullo ordine di AlphaMenu: un fatto nuovo, mai una cancellazione.
 * La vendita resta nello storico marcata stornata (data, motivo, operatore); gli articoli tornano in giacenza (movimento CARICO
 * "Storno vendita al banco"); i punti Fidelity accreditati vengono tolti; nel report incassi l'importo diventa uno storno alla data
 * dello storno. Idempotente per vendita: un secondo storno è rifiutato. Il documento fiscale (annullo) è gestito dalla postazione.
 */
export async function voidCounterSale(actor: ActorContext, input: CounterSaleVoidInput, options?: UnitOptions) {
  await ensureCounterSaleSchema();
  return runUnit(options, async tx => {
    const [sale] = (await tx.execute(sql`select id, total, method, customer_relation_id, voided_at, fidelity_points from counter_sales where id=${input.saleId} and business_id=${actor.businessId} for update`)).rows as { id: string; total: string; method: string; customer_relation_id: string | null; voided_at: Date | null; fidelity_points: number | null }[];
    if (!sale) throw new DomainError("Vendita non trovata.");
    if (sale.voided_at) throw new DomainError("Vendita già stornata.");
    const lines = (await tx.execute(sql`select product_id, quantity from counter_sale_lines where sale_id=${sale.id} and product_id is not null`)).rows as { product_id: string; quantity: number }[];
    let restocked = 0;
    for (const line of lines) {
      const updated = await tx.execute(sql`update inventory_products set stock=stock+${line.quantity}, updated_at=now() where id=${line.product_id} and business_id=${actor.businessId} returning id`);
      if (!updated.rows.length) continue; // articolo eliminato nel frattempo: nessun carico
      await tx.execute(sql`insert into inventory_movements(business_id,product_id,quantity,reason,note) values(${actor.businessId},${line.product_id},${line.quantity},'CARICO',${`Storno vendita al banco ${sale.id}`})`);
      restocked += Number(line.quantity);
    }
    const points = Number(sale.fidelity_points ?? 0);
    if (points > 0 && sale.customer_relation_id) await creditPoints(tx, actor.businessId, sale.customer_relation_id, -points, 0);
    await tx.execute(sql`update counter_sales set voided_at=now(), void_reason=${input.reason}, voided_by=${actor.actorLabel} where id=${sale.id}`);
    return { saleId: sale.id, refundToCustomer: Number(sale.total).toFixed(2), method: sale.method, restocked, pointsRemoved: points };
  });
}
