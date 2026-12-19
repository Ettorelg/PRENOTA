# Postazione: esame UX e interventi (0.13.0)

## Flussi più usati (in ordine di frequenza stimata)
1. Vedere la giornata e **chi arriva adesso** (Oggi / Agenda).
2. **Cliente arrivato** → stato "Arrivato".
3. **Incassare** un appuntamento (anche prepagato/acconto online), scegliere il metodo, scontrino.
4. **Nuova prenotazione**: cliente (cerca o nuovo), servizi, collaboratore e ora.
5. Spostare / non presentato / dettagli (scheda appuntamento).
6. Cercare un cliente e il suo storico.
7. Chiusura Z a fine giornata.

## Problemi trovati (prima)
- **Oggi**: le cifre erano in alto, il prossimo cliente era una riga come le altre e per incassarlo o segnarlo arrivato servivano 2-3 tocchi (apri scheda → azione). "+ Appuntamento" era un pulsante medio fra due blocchi di tessere.
- **Cassa**: l'importo era l'unico dato grande; totale, già pagato online e residuo erano in una riga grigia piccola. Il metodo di pagamento era un gruppo di radio button piccoli (bersaglio ~24dp). Il pulsante finale diceva "Registra incasso" senza importo. Su telefono orizzontale (640-800dp) il pulsante finale era fuori schermo: bisognava scorrere.
- **Nuova prenotazione**: un unico modulo lungo con ordine poco naturale (collaboratore e ora prima del cliente), nessuna indicazione di avanzamento, pulsante "Salva" in fondo fuori schermo, risultati di ricerca cliente come testo semplice poco toccabile.
- **Colori di stato**: "Prenotato" giallo chiaro con testo bianco poco leggibile.
- Pulsanti standard alti 52dp; nessuna "azione principale" più grande delle altre.

## Cosa è cambiato (solo interfaccia, logica fiscale e API invariate)
- `Ui`: pulsanti standard 56dp; nuovo `big()` (64dp, 20sp grassetto) per l'azione principale; `choice()` per pulsanti a scelta; `step()` per intestazioni numerate; colori condivisi `OK` (verde incasso/completato), `INFO` (blu arrivato).
- `Labels.statusColor`: "Prenotato"/"In attesa" ambra scuro (contrasto leggibile con testo bianco).
- **Oggi** (`HomeScreen`): card **Prossimo cliente** in alto (ora grande, nome, servizio · collaboratore · "tra N min", avviso allergie, pagamento online) con **Arrivato** (blu), **Incassa X €** (verde) e Dettagli. "Arrivato" rispetta i permessi (`canEditFor`) e, se manca il consenso firmato, apre la scheda (che lo chiede) invece di cambiare stato. "Incassa" solo con `cassa.incassa`; se resta solo lo scontrino del prepagato mostra "Scontrino". Sotto: **+ Nuova prenotazione** grande, Agenda, Cerca cliente, Richieste/Attesa; poi le cifre del giorno e gli altri arrivi ("Dopo"). Stato vuoto esplicito.
- **Cassa** (`MainActivity.incassa`): riquadro riepilogo Totale / **Già pagato online** / **Da incassare** (grande); importo in grassetto 28sp; metodo con 4 pulsanti grandi (60dp) a griglia; pulsante verde **"Incassa X €"** che segue l'importo digitato ("Emetti scontrino" se 0 € con prepagato); Annulla/Incassa **sempre visibili in fondo** senza scorrere. Regole fiscali (scontrino solo contanti/carta, prepagato elettronico, conferma importo > residuo) invariate.
- **Nuova prenotazione**: passi numerati **1 Cliente → 2 Servizi → 3 Quando e con chi**, riga di avanzamento con spunte, risultati cliente come righe da 52dp, collaboratore e ora affiancati su tablet, **Salva appuntamento** fisso in fondo (64dp).
- Versione 0.13.0 (versionCode 19).

## Seconda passata 0.13.0: prenotazione, prodotti, vendita al banco, magazzino
Richiesta: prenotazione più rapida e prodotti aggiunti spesso durante il servizio o al pagamento.

- **Nuova prenotazione** (`BookingScreen`): una sola finestra con i 3 passi e **riepilogo + "Salva appuntamento" fissi in fondo** (cliente · servizi · durata · prezzo · giorno, ora e collaboratore).
  1. *Cliente*: senza digitare mostra i clienti **di oggi e recenti**; ricerca mentre scrivi (nome/telefono/email); se non trova nulla "**+ Nuovo cliente «testo»**" con il nome (o telefono) già scritto; nuovo cliente solo **nome e telefono**. Cliente scelto in un riquadro verde con "Cambia"; avvisi/allergie in evidenza; animale (toelettatura) come prima.
  2. *Servizi*: **tessere grandi** per categoria (nome, durata, prezzo), selezione multipla con ✓ e colore pieno; totale minuti/prezzo in tempo reale (taglia dell'animale inclusa).
  3. *Quando*: giorno con **Oggi / Domani / Altro giorno…**; collaboratore o **"Primo libero"**; **griglia degli orari liberi** calcolata in locale (`Slots`: turni, assenze, appuntamenti attivi, passo 15 min, orari passati esclusi; senza turni configurati = 9-19). Con "Primo libero" ogni orario mostra chi è libero (prima chi è abilitato al servizio). "**Altro orario (fuori turno / walk-in)…**" per gli orari fuori griglia (il server controlla solo le sovrapposizioni, come prima).
  - Bug screenshot "servizi spuntati che sembrano non spuntati": era il disegno del CheckBox di sistema negli screenshot Robolectric (la selezione funzionava). Ora le tessere mostrano lo stato con colore e ✓ nel testo, quindi è visibile ovunque.
- **Prodotti durante il servizio e alla cassa** (`ProductPicker`): dalla scheda appuntamento ("**+ Prodotto**", ora sotto le righe del conto) e dalla **Cassa** ("Prodotti nel conto" con ✕ per togliere e "+ Prodotto"; la cassa si riapre col totale aggiornato). Selettore: campo **cerca/scanner** sempre a fuoco (lo scanner USB/Bluetooth scrive il codice EAN/SKU e Invio → +1), filtri **★ Consigliati** (articoli collegati al servizio/categoria, dati `inventory.productServices`/`categoryServices`/`categoryServiceCategories`), **Frequenti**, Tutti, categorie; righe con prezzo, giacenza, "scorta bassa" (arancione) ed "Esaurito" (non selezionabile); quantità − / +; "Riga libera" (descrizione + prezzo). Gli articoli vanno sull'appuntamento (`appointment.product.add`), quindi nel totale e nello scontrino; si tolgono prima del pagamento finché l'appuntamento è attivo.
- **Vendita al banco** (`QuickSale`, nuova operazione server **`sale.quick`**, apiVersion 10, permesso `cassa.incassa`): da Cassa ("Vendita al banco (prodotti)"), Oggi ("Vendi prodotti") e Magazzino ("Vendi"). Prodotti → conto con righe modificabili → metodo → "Incassa X €" → scontrino (riga singola "Vendita prodotti", reparto IVA configurato, come gli appuntamenti). Nascosta con server < v10. Voce di menu "Sospesi" rinominata **Cassa**.
- **Magazzino** (`InventoryScreen`): filtri Tutti / **⚠ Sotto scorta (N)** / categorie; schede con giacenza grande (rosso esaurito, arancione sotto scorta); a un tocco **+ Carico** (pezzi arrivati, tasti +1/+6/+12/+24, anteprima "Dopo il movimento: N pezzi"), **Rettifica** (pezzi contati, **motivo obbligatorio**) e "Altro…" (scarico/vendita manuale). Scanner nel campo ricerca: codice + Invio apre il carico di quell'articolo. Operazioni esistenti (`stock.move`).
- **Giacenza**: scende quando l'articolo viene **aggiunto** all'appuntamento (non all'incasso) e alla vendita al banco; mai negativa (regola server invariata). Vedi `docs/API_POSTAZIONE.md` › apiVersion 10.
- Screenshot: `screenshots-postazione/v2-*-portrait.png` e `v2-*-tablet.png`.

## Non fatto / da valutare
- Vendita al banco: niente storno dedicato (reso = documento sul registratore + carico manuale) e niente cliente associato dall'app (il server accetta `customerId`). Scontrino a riga singola: le righe per prodotto e un'IVA per articolo richiederebbero aliquote sugli articoli e un protocollo scontrino multi-riga (oggi non esistono).
- Prezzo locale vs server: l'app calcola il totale della vendita con i prezzi in cache; il server usa i prezzi attuali (il registro cassa locale si allinea all'esito). Se il prezzo è cambiato tra due sync lo scontrino può differire dal registrato.
- Agenda, scheda appuntamento, clienti e chiusura Z: già con azione principale chiara (es. "Incassa" verde in cima alla scheda); toccati solo indirettamente (pulsanti 56dp, colori di stato).
- Non verificato su dispositivo reale né con registratore Axon reale: solo Robolectric (telefono verticale, 640/780/800dp orizzontale, tablet 1280x800).

Screenshot prima/dopo: `screenshots-postazione/before-*.png`, `screenshots-postazione/after-*.png`.

## 0.13.1 review (versionCode 20)

Riletta l'app come la usa la reception tutto il giorno su tablet orizzontale.

**Bug trovati e corretti**
- **Alta – vendita al banco: totale scontrino ≠ totale registrato.** L'app calcolava il totale (e batteva lo scontrino) con i prezzi della cache locale, il server registrava con il prezzo di listino del momento della sync: se il prezzo era cambiato (o la postazione era offline) incasso, report e chiusura non tornavano con lo scontrino. Ora ogni riga articolo di `sale.quick` porta `unitPrice` = prezzo mostrato in cassa e il server lo usa (retrocompatibile: senza `unitPrice` vale il listino). Test DB `counter-sale.db.test.ts` + `UiSmokeTest.quickSaleWithoutAppointment`.
- **Media – doppio tocco su "Incassa" della vendita al banco** poteva accodare due vendite (doppio scarico giacenza). Pulsante disattivato al primo tocco e controllo all'inizio del gestore. Test nello stesso caso.
- **Media – orari liberi sbagliati di un'ora nei giorni del cambio ora** (`Slots.free` usava "mezzanotte + minuti"): ora converte l'ora locale con il fuso. Test `SlotsTest.dstDayUsesLocalClock` (fallisce senza la correzione).

**Migliorie**
- Clienti: pulsante **Prenota** su ogni riga (apre la prenotazione con il cliente già scelto), avviso ⚠ (allergie ecc.) visibile in lista, righe da 64dp, stato vuoto con azione "Nuova prenotazione con nuovo cliente".
- Scheda cliente: azione principale **"+ Prenota per <nome>"** (64dp, colore principale) sopra le azioni secondarie.
- Agenda su tablet: barra a 52dp e testo 16 (telefono invariato, compatta); "Richieste" mostra i numeri solo se ci sono ed è evidenziata quando ci sono richieste in attesa.
- Scheda appuntamento: aggiuntivi e articoli come righe a card da 52dp con pulsante **Rimuovi** vero (48dp) invece del link di testo.

**Non fatto (valutato)**
- Annulla "Arrivato": il server non consente ARRIVED → CONFIRMED (macchina a stati condivisa con la dashboard); richiede una modifica di dominio, rinviata.
- Storno vendita al banco: resta manuale come da API v10 (documento sul registratore + `stock.move` CARICO).
- Cliente sulla vendita al banco: il server lo accetta già (`customerId`), manca l'interfaccia.

Screenshot: `screenshots-postazione/v3-*-tablet.png` e `v3-*-portrait.png` (agenda, sheet-appointment, clienti, sheet-customer, home).

## 0.14.0 (versionCode 21, apiVersion 11)

Richiesta: "Procedi con le implementazioni, prendi le informazioni necessarie da AlphaMenu e riportale qua".

**Cosa è stato preso da AlphaMenu (adattato, niente di specifico della ristorazione)**
- *Annullo fiscale con riferimento* (`native-app/core/.../AxonReferencedVoid.java`, `ReceiptCancellation.java`, `AxonDigitalReceipt.documentDate`): stesso pacchetto G100 `+/1/ddMMyyyy/Z/N////`, stessi controlli prima dell'invio (stato libero, matricola, data del registratore, contatori, originale non successivo, originale leggibile `0/4/Z/N/`, contatori stabili), intento durevole prima dell'unico comando, nessun reinvio, "annullo lasciato aperto" (stato 5) e numero non incrementato = esito incerto. Portato in `AxonProtocol.voidReceipt` per il **Dado** (rete). **Non portato**: la verifica degli importi dell'originale (`AxonSettlement`, scontrini multi-riga/multi-pagamento di AlphaMenu) e l'annullo DCR13 (`Dcr13Void` richiede la lettura verificata del giornale fiscale DCR13): su DCR13 l'annullo resta manuale con istruzioni.
- *Annullo ordine solo dopo l'annullo fiscale / fatti separati* (`native_order_cancellation.py`, `receipt_history.py`): vendita, incasso, scontrino e annullo restano **fatti distinti** nello storico; la vendita stornata non sparisce, mai un secondo annullo dello stesso documento (`FiscalJournal.voidOf`), riferimento dell'originale (Z, numero, data, matricola) salvato all'emissione.
- *Storico ricevute* (`receipt_history.py`, `ReceiptHistory.java`): nuova sezione **Scontrini** (oggi): riepilogo in alto (scontrini, totale emesso, annulli, da verificare), una riga per vendita al banco con stato vendita + stato scontrino + stato annullo, righe degli scontrini degli appuntamenti.
- *Riepilogo cassa per metodo* (`cash_details.py`, `cash_statistics.py`): Chiusura Z con totale grande e tessere per metodo, storni sottratti, scontrini **al netto degli annulli**.
- *Accesso operatore* (`native_staff_access.py`, `OperatorAccess.java`, `operator_permissions.py`): login a tessere con iniziali e ruolo leggibile, ultimo operatore per primo; "Cambia operatore" nel menu (un tocco, poi PIN). Il limite tentativi e l'intersezione permessi licenza/operatore esistevano già (`PinGuard`, `Engine.can`).
- Non c'è una "stampa di prova" Axon in AlphaMenu (solo test di connessione): resta "Test connessione", ora anche per chi ha `cassa.fiscale` e in cima alla pagina.

**Nuove funzioni**
- **Annulla "Arrivato"**: subito dopo il tocco compare in basso la barra "<cliente> · Arrivato — **Annulla**" (8 s, sopravvive ai ridisegni); nella scheda appuntamento "Annulla arrivo". Regola server condivisa con la dashboard: `ARRIVED → CONFIRMED` solo se non c'è nessun incasso; evento con nota "Arrivo annullato". Nascosto con server < v11.
- **Storno vendita al banco** (`sale.void`, `cassa.storno`, solo online): motivo obbligatorio, giacenza ricaricata, punti tolti, storno nel report e nel registro cassa locale (STORNO negativo). Se lo scontrino è stato emesso: con Dado e riferimento noto l'app propone subito "Emetti annullo"; altrimenti indica numero e data dello scontrino da annullare sul registratore. "Annullo sul registratore" anche sugli scontrini degli appuntamenti (con avviso: l'incasso si storna a parte).
- **Cliente sulla vendita al banco**: "Scegli cliente" (cerca nome/telefono/email, suggeriti quelli di oggi), punti Fidelity stimati se il programma è "a spesa".
- Scontrino della vendita non emesso: "Emetti scontrino" dallo storico (prima non c'era modo di riprovarlo, il pulsante in Fiscale funzionava solo per gli appuntamenti).

**Schermate riviste (stile 0.13)**
- *Chiusura Z*: 1) incassato con tessere per metodo; 2) riquadro **"Prima della chiusura"** (operazioni in coda, incassi non confermati, scontrini incerti/non emessi, chiusura precedente incerta) o "✓ Tutto pronto"; 3) scontrini (emessi, annulli, netto); 4) pulsante Z rosso da 72dp con conferma e riepilogo; 5) totale del server.
- *Richieste*: tessere (da approvare / attesa cliente / lista d'attesa), richieste dei clienti in alto con bordo arancione e "Approva spostamento" verde; lista d'attesa con **Prenota** (apre la prenotazione col cliente); sessioni solo future (max 30).
- *Registratore* (ex "Fiscale"): stato in un colpo d'occhio (✓ pronto / ⚠ esito da verificare / ✕ motivo / nessun registratore) con "Test connessione" e "Scontrini di oggi".
- *Menu laterale*: gruppi **Lavoro / Cassa / Gestione**, Cassa-Scontrini-Chiusura Z-Report vicini, operatore attuale e "Cambia operatore" in fondo.
- *Login*: tessere con iniziali (colore titolare/operatore), ruolo (Titolare, Agenda · Cassa, …), ultimo operatore evidenziato e per primo, larghezza fissa.

**Revisione di correttezza (ProductPicker, InventoryScreen, Engine, LocalApply, Db, CashLog)**
- **Media – doppio tocco su "Registra" del magazzino**: poteva accodare due movimenti (carico doppio = giacenza falsata). Corretto, test `UiSmokeTest.doubleTapRegistersOnce`.
- **Media – doppio tocco su "Aggiungi" nel selettore prodotti**: poteva aggiungere due volte gli articoli all'appuntamento (doppio scarico). Corretto, stesso test.
- **Bassa – barra "Annulla" persa al ridisegno completo** (rotazione): ora viene riagganciata (tolta al cambio operatore).
- Verificati senza difetti: replay dell'outbox su istantanea nuova (vendita, articoli, storno idempotenti per id), registro cassa PENDING→OK/eliminato, Db v6 (migrazione additiva del registro fiscale), rotazione (l'Activity non viene ricreata: `configChanges`).
- Scontrini Dado: ora il numero documento include la Z ("ZZZZ-NNNN", letta in sola lettura dopo la conferma); se la lettura fallisce resta il solo numero e l'annullo diventa manuale.

**Non fatto / non verificato**
- **Mai provato con un registratore Axon reale**: annullo e lettura del riferimento sono testati solo con un Dado simulato (Robolectric/JUnit). In particolare da verificare sul campo: formato di `rtc.date`, che `ej.lastdoc.zno` sia la Z del documento appena emesso, risposta di `0/4/Z/N/` per un documento esistente.
- Ristampa della copia dello scontrino: non disponibile (il protocollo portato non ha la ristampa; si fa dal registratore).
- Annullo DCR13 automatico, annullo di scontrini emessi prima della 0.14 (senza Z/data/matricola salvati): manuale.
- Test di integrazione con server reale (`ServerIntegrationTest`) non eseguito (richiede attivazione della postazione).

Screenshot: `screenshots-postazione/v4-*-tablet.png` e `v4-*-portrait.png` (scontrini, storno-vendita, chiusura, chiusura-avvisi, richieste, registratore, menu, login, annulla-arrivo, vendita-scegli-cliente, vendita-con-cliente).

## 0.14.1 (versionCode 22, apiVersion 12)

Decisione del commercialista (2026-12-19) sul trattamento fiscale dei pagamenti online: acconto documentato alla prima occasione (dettagli in `docs/PAGAMENTI_ONLINE.md`).

- **Emissione automatica** dello scontrino acconto dopo ogni sincronizzazione (operatore con `cassa.fiscale`, registratore pronto): presa in carico sul server prima dell'invio, registro locale durevole, esito incerto mai ripetuto, offline/registratore spento → alla prossima occasione.
- **Scontrini**: riquadro arancione "Acconti da scontrinare · N" (cliente, descrizione, importo, data del pagamento, stato dell'appuntamento) con "Emetti ora" e "Emetti tutti"; se in carico a un'altra postazione lo dice, e l'admin può "Rilascia (solo se NON emesso)". Riquadro rosso "Annulli da fare · N": "Emetti annullo sul registratore" (Dado con riferimento) oppure istruzioni + "Annullo fatto sul registratore". Le righe degli scontrini acconto mostrano "Acconto online" e "pagamento elettronico (online)"; il loro annullo si fa solo dal riquadro (non dalla riga, per non perdere il collegamento col rimborso).
- **Oggi**: avviso "⚠ N acconti online da scontrinare · M annulli da fare" che apre Scontrini.
- **Cassa**: con l'acconto già scontrinato "✓ Acconto online 15,00 € già scontrinato (n. …): lo scontrino di oggi copre solo il resto"; senza acconto scontrinato resta il ripiego (scontrino unico con la parte online elettronica), con presa in carico sul server.
- **Chiusura Z**: totale scontrini = incassato + parte online; riga "di cui acconti online (pagamento elettronico)"; avvisi per acconti da scontrinare e annulli da fare.

**Non verificato**: mai provato con un registratore Axon reale (Dado simulato); in particolare uno scontrino con solo pagamento elettronico (nessun incasso in contanti) e la riga breve "Acconto gg/mm/aa servizio" sulla larghezza reale del Dado/DCR13.

Screenshot: `screenshots-postazione/v5-*-tablet.png` e `v5-*-portrait.png` (acconti-da-scontrinare, cassa-acconto-scontrinato, annullo-da-fare, home-badge).
