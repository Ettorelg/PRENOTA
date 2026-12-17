import { COMMON_BREEDS, PET_SIZES, SIZE_LABELS, SPECIES_LABELS, PET_SPECIES } from "@/lib/pets/domain";
import type { Pet } from "@/lib/pets/service";
import { savePetAction } from "./actions";

/** Modulo anagrafica animale (nuovo o modifica). La razza è libera con suggerimenti. */
export function PetForm({ pet, customers, customerId, defaultRecallWeeks }: { pet?: Pet | null; customers: { id: string; name: string; phone: string | null }[]; customerId?: string; defaultRecallWeeks?: number | null }) {
  const breeds = [...new Set(Object.values(COMMON_BREEDS).flat())];
  return <form action={savePetAction} className="compact-form stacked pet-form">
    {pet ? <input type="hidden" name="petId" value={pet.id}/> : null}
    <label>Proprietario<select name="customerId" required defaultValue={pet?.customerId ?? customerId ?? ""}><option value="" disabled>Scegli il proprietario</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ""}</option>)}</select></label>
    <div className="form-grid">
      <label>Nome<input name="name" required maxLength={60} defaultValue={pet?.name ?? ""}/></label>
      <label>Specie<select name="species" defaultValue={pet?.species ?? "DOG"}>{PET_SPECIES.map(s => <option key={s} value={s}>{SPECIES_LABELS[s]}</option>)}</select></label>
      <label>Razza<input name="breed" list="pet-breeds" maxLength={80} defaultValue={pet?.breed ?? ""}/></label>
      <label>Taglia<select name="size" defaultValue={pet?.size ?? "MEDIUM"}>{PET_SIZES.map(s => <option key={s} value={s}>{SIZE_LABELS[s]}</option>)}</select></label>
      <label>Peso (kg)<input name="weightKg" type="number" step="0.1" min="0.1" max="150" defaultValue={pet?.weightKg ?? ""}/></label>
      <label>Sesso<select name="sex" defaultValue={pet?.sex ?? ""}><option value="">—</option><option value="M">Maschio</option><option value="F">Femmina</option></select></label>
      <label>Data di nascita<input name="birthDate" type="date" defaultValue={pet?.birthDate ?? ""}/></label>
      <label>Tipo di manto<input name="coatType" maxLength={80} defaultValue={pet?.coatType ?? ""} placeholder="Es. riccio, raso, doppio"/></label>
      <label>Microchip<input name="microchip" maxLength={30} defaultValue={pet?.microchip ?? ""}/></label>
      <label>Ultima vaccinazione<input name="vaccinationDate" type="date" defaultValue={pet?.vaccinationDate ?? ""}/></label>
      <label>Ultimo antiparassitario<input name="antiparasiticDate" type="date" defaultValue={pet?.antiparasiticDate ?? ""}/></label>
      <label>Richiamo toelettatura (settimane)<input name="recallWeeks" type="number" min="1" max="104" defaultValue={pet ? pet.recallWeeks ?? "" : defaultRecallWeeks ?? ""} placeholder="Nessun richiamo"/></label>
    </div>
    <label>Avviso in evidenza<input name="alert" maxLength={120} defaultValue={pet?.alert ?? ""} placeholder="Es. morde, ansioso, non tollera il phon"/></label>
    <label>Note sul comportamento<textarea name="behaviourNotes" maxLength={1000} rows={3} defaultValue={pet?.behaviourNotes ?? ""}/></label>
    <label>Foto<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"/></label>
    <datalist id="pet-breeds">{breeds.map(b => <option key={b} value={b}/>)}</datalist>
    <button className="primary-button">{pet ? "Salva modifiche" : "Aggiungi animale"}</button>
  </form>;
}
