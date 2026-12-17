# Categorie di attività (profili)

Gruppo A (attività con registratore di cassa): parrucchieri (`HAIR`), barbieri (`BARBER`), estetiste (`AESTHETICS`), centri unghie (`NAILS`), ciglia e sopracciglia (`LASHES`), centri massaggi e SPA (`MASSAGE_SPA`), tatuatori e piercing (`TATTOO`).

Il catalogo è in `src/lib/categories/catalogue.ts`. Ogni profilo contiene:
- **vocabolario** (es. tatuatore: Lavoro/Lavori, Artista/Artisti, Seduta/Sedute) — `src/lib/categories/vocabulary.ts`, con ripiego sui predefiniti (Cliente, Servizio, Operatore, Staff, Appuntamento…) e sul vecchio tipo di attività;
- **servizi suggeriti** con categoria, durata e prezzo indicativi (il titolare sceglie quali importare);
- **voci della scheda tecnica** (capelli: colore/tecnica/struttura; unghie: forma/colore/prodotti; ciglia: curvatura/spessore/lunghezza/colla/allergie; massaggi: zone/pressione/controindicazioni; tatuaggi: zona/dimensione/stile/inchiostri/sessioni/cura);
- **funzioni** da attivare (limitate dal piano), **promemoria consigliato** (mostrato, non applicato automaticamente), testi della pagina di prenotazione, colore ed emoji;
- **tipi di consenso** (solo tatuatori/piercing).

## Applicazione
`applyCategoryProfile` (`src/lib/categories/apply.ts`) aggiunge solo gli elementi mancanti (confronto sul nome senza maiuscole): non elimina e non modifica nulla; riapplicarlo non crea duplicati. I nuovi servizi sono assegnati a tutto lo staff attivo. Le colonne `businesses.business_category` e `vocabulary_overrides` sono create da `ensureBusinessSettingsSchema`.

Dove si usa:
- **Configurazione guidata** `/onboarding/configura`: categoria → servizi/scheda/funzioni → orari → staff → link di prenotazione → attiva la postazione. Il titolare senza categoria vede in Home il pulsante "Inizia la configurazione guidata".
- **Dashboard › Categoria e profilo** (`/app/settings/profilo`): cambia/riapplica il profilo.
- **Postazione**: operazione `business.category` (v7).

## Vocabolario
Dashboard (menu), pagina di prenotazione `/s/[slug]` (titolo della scelta del servizio e introduzione della categoria) e postazione (voci di menu e titoli Servizi/Staff/Clienti, "Scheda tecnica") tramite `labels` nella sync.

## Consensi informati (tatuaggi e piercing)
Vedi docs/API_POSTAZIONE.md (apiVersion 7). Dashboard: `/app/consensi` (firme raccolte, servizi che richiedono il consenso, modelli versionati) e `/app/consensi/{id}` (documento stampabile/PDF). I modelli predefiniti sono in `src/lib/consents/templates.ts` e vanno fatti verificare dal titolare: non sostituiscono una consulenza legale.

## Toelettatura e pensione per animali

- **GROOMING** (Toelettatura): vocabolario Proprietario / Trattamento / Toelettatore / Scheda animale; trattamenti con prezzo e durata per taglia (Toy, Piccola, Media, Grande, Gigante); voci scheda tecnica Manto, Comportamento, Allergie e dermatiti, Prodotti usati, Note tosatura; consenso "Toelettatura"; richiamo predefinito ogni 6 settimane. L'animale è obbligatorio sulla prenotazione.
- **PET_BOARDING** (Pensione): soggiorni con capienza giornaliera, prezzo a notte, richieste online dalla pagina pubblica, conferma dalla dashboard (/app/pensione) o dalla postazione (sezione Pensione).
- Anagrafica animali (/app/animali): proprietario, specie, razza, taglia, peso, sesso, nascita, manto, microchip, avviso comportamento, foto privata, vaccinazione/antiparassitario, archiviazione.
- Richiami (/app/animali/richiami): dopo N settimane dall'ultima visita viene inviato un richiamo per email/push (rispetta opt-out e impostazioni promemoria; WhatsApp non usato perché richiede un template dedicato), una sola volta per scadenza, non se c'è già un appuntamento futuro.

## Non incluso
- **Cabine/risorse per massaggi e SPA**: non implementate (richiedono la disponibilità per risorsa nel motore delle disponibilità); arriveranno con il gruppo D.
- Personalizzazione del vocabolario da interfaccia: la colonna `vocabulary_overrides` (JSON) è letta ma non c'è ancora un editor.
