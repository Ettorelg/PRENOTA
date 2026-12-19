import { sql } from "drizzle-orm";
import { ensureCounterSaleSchema } from "@/lib/ensure-counter-sale-schema";
import { DomainError, runUnit, type ActorContext, type UnitOptions } from "@/modules/shared/application/actor";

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
    return { saleId: input.saleId, total, method: input.method, lines: lines.map(l => ({ lineId: l.id, productId: l.productId, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice.toFixed(2) })) };
  });
}
