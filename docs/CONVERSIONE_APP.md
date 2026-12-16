# Conversione del gestionale `/app` nell'app postazione Android

Principio (come AlphaMenu): **tutta l'operatività nell'app postazione**; online resta la dashboard del titolare.
Le funzioni di configurazione sono anche nell'app, riservate agli operatori "amministratore".

Legenda: ✅ v1 (in sviluppo) · 🔜 v2 (prossimo giro) · 🌐 solo online

| Pagina `/app` | Funzione | App postazione |
|---|---|---|
| **Dashboard** `/app` | Riepilogo giornata, azioni rapide, QR/link prenotazione | 🔜 Home "Oggi" (appuntamenti, incassato, da incassare, arrivi) |
| **Agenda** `/app/agenda` | Calendario giorno/colonne per operatore | ✅ |
| | Nuovo appuntamento (cliente con ricerca/autocompilazione) | ✅ |
| | Stati: conferma, arrivato, completato, non presentato, annullato | ✅ |
| | Sposta appuntamento (orario/operatore) | 🔜 `appointment.reschedule` |
| | Cambia servizio, aggiungi/rimuovi servizio aggiuntivo | 🔜 `appointment.service`, `appointment.extra.add/remove` |
| | Prodotti usati/venduti (da magazzino o liberi) → scarico | 🔜 `appointment.product.add/remove` |
| | Modifica prezzo | 🔜 `appointment.price` |
| | Ricorrenze (serie di appuntamenti), annulla occorrenza | 🔜 `appointment.series.create/cancel` |
| | Richieste di spostamento dei clienti: approva/rifiuta | 🔜 `reschedule.approve/reject` |
| | Lista d'attesa | 🔜 sola lettura + rimozione |
| **Incassi e sospesi** `/app/sospesi` | Elenco residui, acconti/saldi con metodo | ✅ + scontrino Axon |
| **Clienti** `/app/customers` | Ricerca, elenco | ✅ |
| | Scheda: storico, speso, punti, ultimo servizio | ✅ base · 🔜 storico completo `GET /clienti/{id}` |
| | Unisci duplicati, riscatta premio Fidelity | 🔜 `customer.merge`, `fidelity.redeem` |
| **Staff** `/app/staff` | Assenze (operatore: le proprie) | 🔜 `staff.absence.add` (+ avviso conflitti) |
| | Anagrafica staff, servizi assegnati, orari di lavoro | 🔜 admin: `staff.*`, `hours.*` |
| | Invito staff via email | 🌐 |
| **Servizi** `/app/services` | Categorie e servizi (durata, prezzo, ripetizione, online, capienza, lista d'attesa) | 🔜 admin: `service.*`, `category.*` |
| **Magazzino** `/app/inventory` | Articoli, giacenze, carico/scarico, ultimi movimenti | 🔜 `stock.move`, `product.create` |
| | Collegamenti articolo↔servizio/categoria | 🔜 admin |
| **Fidelity** `/app/fidelity` | Regole punti, premi, promozioni | 🔜 admin (sola lettura + riscatto in cassa) |
| | Invio promozione WhatsApp a tutti | 🌐 |
| **Statistiche** `/app/statistics` | Incassi, esiti, clienti, per operatore/servizio/giorno/fascia | 🔜 schermata report (dati dal server `GET /report`) |
| **Profilo attività** `/app/profile` | Dati pubblici, logo, copertina | 🌐 |
| **Configurazione** `/app/settings` | Tipo attività, moduli, WhatsApp, account | 🌐 |
| **Dispositivi** `/app/dispositivi` | Codici attivazione, operatori PIN, registratore | 🌐 (+ test registratore in app) |
| Nuovo (da AlphaMenu) | Chiusura giornaliera / Z, report incassi per metodo, ristampa | 🔜 `chiusure` |
