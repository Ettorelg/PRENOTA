import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { PET_SIZES, SIZE_LABELS } from "@/lib/pets/domain";
import { sizePrices } from "@/lib/pets/service";
import { serviceSizesAction } from "../animali/actions";
import "../animali/pets.css";

/** Matrice taglie (durata/prezzo) per i servizi delle categorie animali. Taglia vuota = usa la taglia configurata più vicina. */
export async function SizeMatrixPanel({ businessId, saved }: { businessId: string; saved?: boolean }) {
  const [matrix, services] = await Promise.all([sizePrices(businessId), db.execute(sql`select id, name, duration_minutes, price from services where business_id=${businessId} and active order by name`).then(r => r.rows as { id: string; name: string; duration_minutes: number; price: string }[])]);
  return <details className="panel action-disclosure" id="taglie" open={saved}><summary><h2>Prezzi e durate per taglia</h2><span>{Object.keys(matrix).length} trattamenti con varianti</span></summary>
    <p className="muted">La prenotazione usa la taglia dell’animale. Lascia vuote tutte le taglie per usare durata e prezzo base del trattamento.</p>
    {saved ? <p className="success-message">Taglie salvate.</p> : null}
    {services.map(s => { const v = matrix[s.id] ?? []; return <form key={s.id} action={serviceSizesAction} className="panel"><input type="hidden" name="serviceId" value={s.id}/>
      <strong>{s.name}</strong> <span className="muted">base {s.duration_minutes} min · € {Number(s.price).toFixed(2)}</span>
      <table className="size-matrix"><thead><tr><th></th>{PET_SIZES.map(size => <th key={size}>{SIZE_LABELS[size]}</th>)}</tr></thead><tbody>
        <tr><th>Minuti</th>{PET_SIZES.map(size => <td key={size}><input name={`d_${size}`} type="number" min={5} max={480} defaultValue={v.find(x => x.size === size)?.durationMinutes ?? ""} aria-label={`${s.name} durata ${SIZE_LABELS[size]}`}/></td>)}</tr>
        <tr><th>€</th>{PET_SIZES.map(size => <td key={size}><input name={`p_${size}`} inputMode="decimal" defaultValue={v.find(x => x.size === size)?.price.toFixed(2) ?? ""} aria-label={`${s.name} prezzo ${SIZE_LABELS[size]}`}/></td>)}</tr>
      </tbody></table><button className="ghost-button">Salva taglie</button></form>; })}
  </details>;
}
