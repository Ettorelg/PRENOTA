# Conversione del gestionale `/app` nell'app postazione Android

Principio (come AlphaMenu): **tutta l'operatività nell'app postazione**; online resta la dashboard del titolare.
Le funzioni di configurazione sono anche nell'app, riservate agli operatori "amministratore".

Stato con l'app 0.8.0 (API v6): ogni funzione della dashboard `/app` è disponibile nell'app, tranne quelle 🌐 che restano solo online.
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
| | Lista d'attesa (vista + rimozione) | ✅ sezione "Richieste" con contatore nel menu |
| | Stato promemoria per canale (inviato / non riuscito / esito incerto, ora, dettaglio) | ✅ scheda appuntamento (v4) |
| | Accesso STAFF: solo i propri appuntamenti | ✅ operatore collegato allo staff senza `agenda.all` |
| **Incassi e sospesi** `/app/sospesi` | Elenco residui, acconti/saldi con metodo | ✅ + scontrino Axon |
| **Clienti** `/app/customers` | Ricerca, elenco | ✅ |
| | Scheda: storico, speso, esiti, punti, ultimo servizio, premi riscattati | ✅ `GET /clienti/{id}` |
| | Unisci duplicati, riscatta premio Fidelity | ✅ |
| | Promemoria: cliente li ha disattivati / riattiva | ✅ interruttore nella scheda cliente `customer.reminders` (v4) |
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
| **Profilo attività** `/app/profile` | Dati pubblici (nome, indirizzo, città, CAP, telefono, email, descrizione, sito, Instagram) | ✅ admin "Profilo attività" `business.profile` (v5) |
| | Logo, copertina, galleria (foto da galleria o fotocamera, ridotte sul dispositivo, riordino ed eliminazione) | ✅ admin `POST /api/postazioni/media` + `business.profile` (v5) |
| | Link e QR della pagina pubblica, apri pagina | ✅ |
| **App staff** `/app/lavoro` | I miei appuntamenti, stati arrivato/completato/non presentato | ✅ (operatore collegato allo staff) |
| | Aggiungi nota all'appuntamento | ✅ "+ Nota" `appointment.note` (v4) |
| **Promemoria** `/app/settings/promemoria` | Attiva/disattiva, ore prima o giorno prima alle, secondo promemoria breve, canali | ✅ admin "Promemoria" `reminders.settings` (v4) |
| | Ultimi promemoria inviati | ✅ (degli appuntamenti in agenda: da ieri a +30 giorni) |
| **Configurazione** `/app/settings` | Tipo attività, moduli attivi | ✅ admin "Moduli" `business.modules` (v5) |
| | WhatsApp Business (OAuth, modelli, test), account | 🌐 |
| **Dispositivi** `/app/dispositivi` | Codici attivazione, revoca, operatori PIN e permessi, collegamento operatore↔staff | 🌐 |
| | Registratore telematico (modello, indirizzo, porta, reparto, verifica) | ✅ admin "Fiscale" `fiscal.settings` (v5), "Verifica" prova la configurazione prima di salvarla |
| | Ultimi scontrini | ✅ registro scontrini della postazione |
| Nuovo (da AlphaMenu) | Chiusura giornaliera, incassi per metodo, contatore Z DCR13 | ✅ solo app |
| **Clienti** (v6) | Avviso importante del cliente | ✅ "Modifica cliente" `customer.update.alert`; in dashboard nella scheda cliente |
| | Scheda tecnica (voci datate per tipo, storico, stampa/PDF) | ✅ "Scheda tecnica" `customer.tech.*`; dashboard: consultazione e stampa; tipi in dashboard › Pacchetti e gift card |
| **Pacchetti e gift card** `/app/pacchetti` (v6) | Modelli di pacchetto, scontrino alla vendita, elenco carte, saldi clienti | ✅ vendita/uso dall'app; modelli anche `package.template.save` (admin) |
| **Agenda** (v6) | Appuntamento con più servizi | ✅ "Nuovo appuntamento" con scelta multipla per categoria, `appointment.create.extras` |

### Perché alcune funzioni restano solo online (🌐)

- **Dispositivi e operatori PIN**: una postazione non può creare codici di attivazione né cambiare permessi o PIN, altrimenti
  un dispositivo rubato o un operatore potrebbe aumentarsi i privilegi. Restano al titolare autenticato.
- **WhatsApp Business (OAuth Meta), modelli messaggi**: richiedono il login Meta nel browser e chiavi del server.
- **Account staff (inviti email, profilo del titolare)**: riguardano gli account utente della dashboard, non la postazione.
