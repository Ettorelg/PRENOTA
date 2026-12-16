# Conversione del gestionale `/app` nell'app postazione Android

Principio (come AlphaMenu): **tutta l'operatività nell'app postazione**; online resta la dashboard del titolare.
Le funzioni di configurazione sono anche nell'app, riservate agli operatori "amministratore".

Stato con l'app 0.3.0 (API v3): ogni funzione della dashboard `/app` è disponibile nell'app, tranne quelle 🌐 che restano solo online.
La dashboard può quindi essere ridotta a quelle funzioni (più eventuali viste di consultazione).

Legenda: ✅ nell'app · 🌐 solo online

| Pagina `/app` | Funzione | App postazione |
|---|---|---|
| **Dashboard** `/app` | Appuntamenti di oggi, eseguiti, prossimi arrivi | ✅ "Oggi" |
| | Conteggi clienti / collaboratori / servizi attivi | ✅ "Oggi" |
| | Azioni rapide (nuova prenotazione, agenda, clienti, fidelity, statistiche) | ✅ "Oggi" + barra laterale |
| | Link prenotazione + QR, condividi | ✅ "Oggi" › Prenotazioni online (QR ZXing, condivisione Android, copia) |
| | Accedi come cliente | 🌐 (account cliente) |
| **Agenda** `/app/agenda` | Vista giorno a colonne per collaboratore | ✅ |
| | Vista settimana / mese | ✅ (elenco settimanale, griglia mensile; dati da ieri a +30 giorni) |
| | Nuovo appuntamento (cliente con ricerca/autocompilazione) | ✅ |
| | Stati: conferma, arrivato, completato, non presentato, annullato | ✅ |
| | Sposta: proposta al cliente via email | ✅ `appointment.reschedule.propose` |
| | Sposta direttamente (cliente presente/al telefono) | ✅ `appointment.reschedule` (solo app) |
| | Orari liberi | ✅ `GET /disponibilita` |
| | Cambia servizio, aggiungi/rimuovi servizio aggiuntivo | ✅ |
| | Prodotti usati/venduti (da magazzino o liberi) → scarico | ✅ |
| | Modifica prezzo | ✅ |
| | Sessioni a capienza (serie), annulla occorrenza | ✅ |
| | Richieste di spostamento dei clienti: approva/rifiuta | ✅ |
| | Lista d'attesa (vista + rimozione) | ✅ |
| | Accesso STAFF: solo i propri appuntamenti | ✅ operatore collegato allo staff senza `agenda.all` |
| **Incassi e sospesi** `/app/sospesi` | Elenco residui, acconti/saldi con metodo | ✅ + scontrino Axon |
| **Clienti** `/app/customers` | Ricerca, elenco | ✅ |
| | Scheda: storico, speso, esiti, punti, ultimo servizio, premi riscattati | ✅ `GET /clienti/{id}` |
| | Unisci duplicati, riscatta premio Fidelity | ✅ |
| **Staff** `/app/staff` | Assenze con avviso conflitti; "Le mie assenze" | ✅ (operatore collegato: solo le proprie) |
| | Anagrafica staff, servizi abilitati (anche per categoria), orari di lavoro | ✅ admin |
| | Invito staff via email, profilo staff del titolare (account) | 🌐 |
| **Servizi** `/app/services` | Categorie e servizi (durata, prezzo, ripetizione, online, capienza, lista d'attesa, aggiuntivi) | ✅ admin |
| | Lista d'attesa: rimozione | ✅ |
| **Magazzino** `/app/inventory` | Articoli, giacenze, carico/scarico/vendita/rettifica, nuovi articoli e categorie | ✅ |
| | Ultimi movimenti | ✅ |
| | Collegamenti articolo↔servizio, categoria↔servizio, categoria↔categoria servizi | ✅ `inventory.link.*` |
| **Fidelity** `/app/fidelity` | Assegnazione punti (modalità, soglia, validità, cumulo premi) | ✅ admin `fidelity.settings` |
| | Premi (obiettivi a punti): crea/elimina | ✅ admin `fidelity.rule.*` |
| | Promozioni a tempo: crea/elimina | ✅ admin `promotion.*` |
| | Invio promozione a tutti i clienti (email/WhatsApp) + esito | ✅ admin `promotion.send` |
| **Statistiche** `/app/statistics` | Incassi, esiti, clienti, per operatore/servizio/categoria/mese/giorno/fascia | ✅ Report (`GET /report`) |
| **Profilo attività** `/app/profile` | Dati pubblici, logo, copertina, galleria | 🌐 |
| **Configurazione** `/app/settings` | Tipo attività, moduli, WhatsApp (OAuth, modelli, test), account | 🌐 |
| **Dispositivi** `/app/dispositivi` | Codici attivazione, revoca, operatori PIN e permessi, collegamento operatore↔staff | 🌐 |
| | Registratore telematico (modello, indirizzo, verifica), ultimi scontrini | 🌐 (+ test registratore e registro scontrini in app) |
| Nuovo (da AlphaMenu) | Chiusura giornaliera, incassi per metodo, contatore Z DCR13 | ✅ solo app |
