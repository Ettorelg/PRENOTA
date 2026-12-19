# API postazione (v9)

v3 estende v2 (che estende v1) senza rompere nulla: tutti i campi e le operazioni precedenti restano validi. Le aggiunte sono marcate **(v2)** / **(v3)** / **(v4)** / **(v5)**. v5 (app 0.7.0) aggiunge profilo, moduli, configurazione del registratore e caricamento immagini; v6 (app 0.8.0) aggiunge appuntamento con più servizi in una transazione, avviso cliente, scheda tecnica, pacchetti a sedute, prepagate e gift card. Le app precedenti ignorano i campi nuovi.

Base URL: `https://prenota.alphasystemsrl.it`. JSON UTF-8. Orari ISO-8601 UTC. Importi stringhe decimali ("25.00").

## Attivazione

`POST /api/postazioni/attiva` (senza autenticazione)

```json
{ "code": "ABCD-1234", "deviceId": "<uuid generato dall'app>", "credential": "<base64url 32 byte casuali>", "name": "Cassa reception", "platform": "android" }
```

Il codice è generato dal titolare in dashboard (Dispositivi), monouso, valido 10 minuti. Ripetere la stessa richiesta (stesso deviceId+credential) è idempotente.

Risposta 200:
```json
{ "deviceId": "...", "businessId": "...", "businessName": "...", "lease": { "payload": "<base64url JSON>", "signature": "<base64url Ed25519>" }, "leasePublicKey": "<base64url raw 32 byte>" }
```
La firma Ed25519 copre i byte UTF-8 del JSON decodificato (non la stringa base64url). Payload del lease: `{ "deviceId", "businessId", "issuedAt", "expiresAt", "permissions": [...] }` (validità 72 h, rinnovato ad ogni `stato`). `permissions` del lease = tutti i permessi concedibili a un operatore sulla postazione (elenco sotto).
Errori: 400 `{error}` (codice non valido/scaduto/usato, limite postazioni).

## Autenticazione

Tutte le altre chiamate: `Authorization: Bearer <deviceId>.<credential>`. 401 = credenziale errata, 403 `{"error":"revoked"}` = dispositivo revocato (l'app deve tornare alla schermata di attivazione).

## Stato / rinnovo lease

`GET /api/postazioni/stato` → `{ "lease": {...}, "businessName": "...", "serverTime": "..." }`

## Sincronizzazione

`GET /api/postazioni/sync` → istantanea completa (l'app sostituisce la cache locale):
```json
{
  "serverTime": "...",
  "apiVersion": 5,                                                                                     // 4: promemoria, note; 5: profilo, moduli, configurazione
  "business": { "id", "name", "slug", "timezone", "address", "phone", "bookingUrl": "https://prenota.alphasystemsrl.it/s/<slug>" }, // bookingUrl v3
  "services": [{ "id", "name", "durationMinutes", "price", "category", "active",
                 "categoryId", "description", "repeatPrice": "15.00"|null, "repeatPriceEnabled", "repeatDurationMinutes": 45|null,
                 "onlineBookable", "capacity", "waitlistEnabled", "waitlistConfirmationMinutes", "addsDuration",
                 "additionalServiceMode": "ALL"|"NONE"|"SELECTED", "compatibleServiceIds": ["<serviceId>"] }],
  "serviceCategories": [{ "id", "name", "sortOrder", "active" }],                                   // v2
  "staff": [{ "id", "name", "title", "active" }],
  "staffServices": [{ "staffId", "serviceId" }],                                                    // v2 abilitazioni
  "workingHours": [{ "id", "staffId", "weekday": 0-6 (0 = domenica), "startMinutes", "endMinutes" }], // v2
  "absences": [{ "id", "staffId", "startsAt", "endsAt", "reason" }],                                // v2, da ieri a +60 giorni
  "serviceOccurrences": [{ "id", "serviceId", "staffId", "startsAt", "endsAt", "capacity" }],         // v2 sessioni attive, da ieri a +60 giorni
  "operators": [{ "id", "name", "pinSalt": "<base64>", "pinHash": "<base64>", "iterations": 210000, "permissions": ["agenda.view", ...], "admin": false,
                  "staffId": "<staffId>"|null }],                                                     // staffId v3: membro dello staff collegato
  "customers": [{ "id", "name", "phone", "email", "points", "notes", "remindersOptOut": false }],   // remindersOptOut v4
  "appointments": [{ "id", "staffId", "serviceId", "serviceName", "customerId", "customerName", "customerPhone", "startsAt", "endsAt", "status", "price", "total", "amountPaid", "paymentStatus", "notes", "source",
                     "version": 3, "updatedAt": "...", "durationMinutes": 45,
                     "extras": [{ "id", "serviceId", "serviceName", "durationMinutes", "price" }],
                     "products": [{ "id", "productId": "<uuid>"|null, "description", "quantity", "unitPrice" }],
                     "reminders": [{ "kind": "MAIN"|"SHORT", "channel": "EMAIL"|"PUSH"|"WHATSAPP"|"SMS", "status": "SENT"|"FAILED"|"ERROR"|"SENDING", "detail"|null, "at" }] }], // v4: promemoria per l'orario attuale
  "rescheduleRequests": [{ "id", "appointmentId", "proposedStaffId", "proposedStartsAt", "proposedEndsAt", "proposerType": "CUSTOMER"|"STAFF", "expiresAt", "createdAt" }], // v2 solo PENDING
  "waitlist": [{ "id", "serviceId", "staffId", "customerId", "customerName", "email", "phone", "startsAt", "requestedDay", "anyStaff", "status": "WAITING"|"OFFERED", "offerExpiresAt", "createdAt" }], // v2
  "inventory": { "enabled": true, "categories": [{ "id", "name" }], "products": [{ "id", "categoryId", "name", "sku", "salePrice", "stock", "minimumStock" }], // v2
                 "productServices": [{ "productId", "serviceId", "quantity" }],                     // v3 collegamenti articolo → servizio
                 "categoryServices": [{ "inventoryCategoryId", "serviceId" }],                       // v3
                 "categoryServiceCategories": [{ "inventoryCategoryId", "serviceCategoryId" }],      // v3
                 "movements": [{ "id", "productId", "quantity": -2, "reason", "note", "createdAt" }] }, // v3 ultimi 50 movimenti
  "fidelity": { "settings": { "awardMode", "spendCents", "pointsAward", "pointsValidityMonths", "allowRewardStacking" } | null,
                "rules": [{ "id", "points", "type", "value", "serviceId" }],
                "promotions": [{ "id", "serviceId", "discountPercent", "startsAt", "endsAt" }],            // v2 (attive o future)
                "broadcasts": [{ "id", "promotionId", "status": "SENDING"|"SENT"|"PARTIAL"|"FAILED", "recipients", "sent", "failed", "sentAt", "createdAt" }] }, // v3 ultimi 20 invii
  "reminders": { "settings": { "enabled": false, "mode": "HOURS_BEFORE"|"DAY_BEFORE_AT", "hoursBefore": 3-72, "dayBeforeTime": "HH:MM", "shortEnabled", "shortHoursBefore": 1-6,
                               "channels": { "EMAIL", "PUSH", "WHATSAPP", "SMS" } },                 // v4; nessuna riga salvata = spenti
                 "available": { "EMAIL": true, "PUSH": false, "WHATSAPP": false, "SMS": false } },     // v4 canali configurati sul server
  "fiscal": { "model": "AXON_DADO" | "AXON_DCR13" | null, "host": "192.168.1.50", "port": 80, "vatCode": "1", "verified": false,
              "closings": [{ "id", "deviceId", "outcome": "DONE"|"UNCERTAIN"|"FAILED", "zNumber"|null, "closingDate": "YYYY-MM-DD", "total", "receiptsCount", "createdAt" }] } // aggiunta compatibile: ultime 10 chiusure Z
}
```
Aggiunte v6 nella sync:
```json
"customers": [{ ..., "alert": "Allergica al PPD" | null }],
"techTypes": ["Allergie e sensibilità", "Colore", ...],
"wallet": { "settings": { "packageReceiptAtSale": true },
            "packageTemplates": [{ "id", "name", "serviceId", "sessions", "price", "validityDays", "active" }],
            "packages": [{ "id", "customerId", "templateId", "name", "serviceId", "sessionsTotal", "sessionsUsed", "price", "paymentMethod", "expiresAt", "createdAt" }], // con sedute residue, non scaduti da più di 30 giorni
            "giftCards": [{ "id", "kind": "GIFT"|"PREPAID", "code", "customerId"|null, "beneficiary"|null, "initialAmount", "balance", "paymentMethod", "expiresAt"|null, "active", "createdAt" }] } // attive con saldo > 0
```
Metodi di pagamento negli incassi: oltre a CASH/CARD/TRANSFER/OTHER possono comparire `PACKAGE`, `GIFT_CARD`, `PREPAID` (solo dalle operazioni v6).
Fiscale e regole: vedi `docs/PACCHETTI_BUONI.md`.

Aggiunte v5 nella sync:
```json
"profile": { "name", "address", "city", "postalCode", "phone", "email", "description", "website", "instagram",
             "logoKey"|null, "coverKey"|null, "galleryKeys": ["businesses/<businessId>/..."], "mediaUploads": true }, // mediaUploads = archivio immagini configurato
"modules": { "businessType": "BEAUTY"|"PET_CARE"|"CONSULTING"|"GENERAL", "enabled": ["STAFF", ...],
             "available": ["STAFF","PAYMENTS","FIDELITY","STATISTICS","INVENTORY"], "businessTypes": [...] }
```

Appuntamenti: da ieri a +30 giorni (tutti gli stati). `total` = prezzo + aggiuntivi + articoli. `version` aumenta ad ogni modifica (usarla come `expectedVersion`). Verifica PIN: PBKDF2-HMAC-SHA256(pin, salt, iterations, 32 byte) == pinHash.

Stati appuntamento: BOOKED, CONFIRMED, ARRIVED, COMPLETED, NO_SHOW, CANCELLED. Stato pagamento: NOT_DUE, UNPAID, PARTIALLY_PAID, PAID.

## Permessi operatore

`agenda.view`, `agenda.edit`, `agenda.all` (v3), `cassa.incassa`, `cassa.fiscale`, `cassa.storno` (app 0.9.0), `clienti.view`, `clienti.edit` (v2), `magazzino` (v2), `report.view` (v2), `chiusure`.

**Operatori collegati allo staff (v3).** In dashboard (Dispositivi) un operatore può essere collegato a un membro dello staff (`operators[].staffId`). Un operatore **non admin**, collegato e **senza `agenda.all`** ha le stesse limitazioni dell'accesso STAFF online sulle operazioni con permesso `agenda.edit`: crea/modifica/sposta/propone solo appuntamenti del proprio collaboratore, approva/rifiuta solo richieste sui propri appuntamenti, programma solo le proprie sessioni, registra solo le proprie assenze (errori es. "Appuntamento non disponibile.", "Puoi creare appuntamenti solo nella tua agenda.", "Puoi registrare solo le tue assenze."). Le operazioni di cassa (`cassa.incassa`: incasso, prezzo, riscatto) non sono limitate. `agenda.all` è selezionato di default per i nuovi operatori; gli operatori non collegati non hanno limitazioni (comportamento v2).
Un operatore con `admin: true` ha tutti i permessi ed è l'unico che può eseguire le operazioni **admin**. Il server verifica il permesso di ogni operazione. Letture: `GET clienti/{id}` e `GET report` richiedono l'header **`X-Operator-Id`** (operatore che ha sbloccato l'app) con permesso `clienti.view` / `report.view` (o admin), altrimenti 403 ("Operatore mancante.", "Permesso negato per questo operatore."); `sync` e `disponibilita` restano a livello di postazione (vedi *Modello di minaccia*).

## Operazioni (outbox)

`POST /api/postazioni/operazioni`
```json
{ "operations": [ { "id": "<uuid>", "type": "...", "operatorId": "<uuid operatore>", "at": "<ISO, facoltativo>", "data": { ... } } ] }
```
Risposta: `{ "results": [{ "id", "ok": true, "result"?: {...} } | { "id", "ok": false, "error": "...", "retry": false, "result"?: {...} }] }`.

- Applicate in ordine, ognuna in una propria transazione (tutto o niente). Effetti esterni (email/WhatsApp ai clienti, offerta lista d'attesa) partono dopo il commit; un loro fallimento non annulla l'operazione.
- Idempotenza: stesso `id` già processato **dalla stessa attività** → stessa risposta (`ok`, `error`, `result`) senza nuovi effetti, anche con due invii concorrenti dello stesso lotto (il secondo riceve l'esito registrato dal primo). Un `id` già usato da un'altra attività è rifiutato senza rivelarne l'esito. Dove indicato l'app può fornire uuid propri (`appointmentId`, `extraId`, `lineId`, `productId`, ...) per riferirsi all'oggetto in operazioni successive dello stesso lotto, anche offline.
- `retry: true` solo per errori temporanei del server: dopo il primo errore temporaneo il server non applica le operazioni seguenti del lotto (rispondono tutte `retry: true`). Lotti di massimo 50 operazioni lato app.
- `retry: false` = rifiuto definitivo (dati non validi → "Dati operazione non validi.", permesso negato, regola di business, id duplicato/riferimento inesistente → "Dati in conflitto con lo stato attuale ..."). L'app deve scartare l'operazione, mostrare `error` e risincronizzare.
- Errori operatore: "Operatore mancante.", "Operatore non valido o disattivato.", "Permesso negato per questo operatore.", "Operazione riservata agli operatori amministratori.".
- Importi: numeri o stringhe decimali (`25`, `"25.00"`). Istanti: ISO-8601 con offset. Campi `?` facoltativi (assenti o `null`).

### Agenda (`agenda.edit`)

| type | data | result | note |
|---|---|---|---|
| `appointment.status` (v1) | `{ appointmentId, status: CONFIRMED\|ARRIVED\|COMPLETED\|NO_SHOW\|CANCELLED }` | – | Macchina a stati: BOOKED→CONFIRMED/ARRIVED/COMPLETED/CANCELLED/NO_SHOW, CONFIRMED→ARRIVED/…, ARRIVED→COMPLETED/CANCELLED/NO_SHOW; stato uguale = nessun effetto; altrimenti "Passaggio di stato non consentito (A → B).". COMPLETED: **non** segna mai pagato (UNPAID, o PARTIALLY_PAID/PAID se già incassato) e accredita i punti Fidelity **una sola volta per appuntamento** sul totale speso (servizio + aggiuntivi + articoli, modalità BY_SPEND); modifiche successive di prezzo/articoli riallineano la differenza. CANCELLED: storna il premio Fidelity collegato e offre lo slot alla lista d'attesa. |
| `appointment.create` (v1, `extras` v6) | `{ appointmentId, staffId, serviceId, startsAt, durationMinutes?, customerId?, customer?: { name, phone?, email? }, notes?, extras?: [{ extraId?, serviceId, durationMinutes?, price? }] (max 10) }` | `{ appointmentId, customerId, extraIds }` | **v6**: `serviceId` è il servizio principale, `extras` i servizi aggiuntivi in sequenza, creati **nella stessa transazione** con le regole di `appointment.extra.add` (durata/prezzo predefiniti dal catalogo; `addsDuration=false` → 0 min, in parallelo). Se un aggiuntivo fallisce (non abilitato all'operatore, tempo sovrapposto all'appuntamento successivo, servizio inesistente) l'intera operazione è rifiutata con "<servizio>: <motivo> Nessun appuntamento creato." e nulla viene salvato. La disponibilità (`GET disponibilita?durationMinutes=`) va chiesta sulla durata totale. | Cliente: per `customerId`, altrimenti cerca per email o telefono (solo cifre) e se non trovato lo crea. Prezzo/durata "ripetizione" se il cliente ha già completato il servizio; `durationMinutes` (5–480) sovrascrive la durata. Non richiede abilitazione operatore↔servizio né orario futuro (walk-in). Rifiuto se sovrapposto: "Lo slot non è più disponibile per la durata prevista.". Email di conferma se il cliente ha un'email. |
| `appointment.reschedule` | `{ appointmentId, startsAt, staffId?, expectedVersion? }` | `{ startsAt, endsAt, staffId }` | Spostamento **diretto** (cliente presente/al telefono). Solo BOOKED/CONFIRMED; operatore abilitato al servizio; futuro; dentro il turno; non in assenza; non sovrapposto ("Fascia non disponibile."); non su slot riservato da un'altra richiesta. Le richieste di spostamento pendenti dell'appuntamento vengono superate. Promemoria re-inviato (se i promemoria sono attivi: il registro è per orario, il nuovo orario genera un nuovo promemoria). |
| `appointment.service` | `{ appointmentId, serviceId, durationMinutes?, force?: false }` | `{ price, durationMinutes, endsAt }` | Solo appuntamenti attivi. Ricalcola prezzo/durata (anche ripetizione). Se la nuova fine è più tarda: lock per operatore, turno, assenze e sovrapposizioni ("Orario fuori dal turno dell’operatore.", "Operatore assente nella fascia selezionata.", "La fascia si sovrappone...", `result: { code: OUTSIDE_WORKING_HOURS\|STAFF_ABSENT\|OVERLAP }`). `force: true` (conferma esplicita dell'operatore, come un walk-in) salta turno e assenze, mai le sovrapposizioni. |
| `appointment.extra.add` | `{ appointmentId, extraId?, serviceId, durationMinutes: 0-480, price, force?: false }` | `{ extraId }` | Servizio aggiuntivo abilitato all'operatore. `durationMinutes` 0 = in parallelo; altrimenti allunga la fine con gli stessi controlli di `appointment.service` (turno, assenze, sovrapposizioni; `force` come sopra). Gli aggiuntivi di `appointment.create` seguono la regola walk-in (solo sovrapposizioni). |
| `appointment.extra.remove` | `{ extraId }` | – | Solo appuntamenti attivi; accorcia la durata. |
| `appointment.product.add` | `{ appointmentId, lineId?, productId, quantity }` oppure `{ appointmentId, lineId?, description, quantity, unitPrice }` | `{ lineId }` | Modulo magazzino attivo. Non su CANCELLED/NO_SHOW. Da magazzino: prezzo di vendita, scarico giacenza (movimento PRENOTAZIONE), rifiuto se giacenza insufficiente. Libero: nessun movimento. |
| `appointment.product.remove` | `{ lineId }` | – | Solo appuntamenti attivi; se da magazzino ricarica la giacenza (STORNO_PRENOTAZIONE). |
| `appointment.series.create` | `{ serviceId, staffId, startsAt: "YYYY-MM-DDTHH:mm" (ora locale attività), capacity: 1-500, frequency: ONCE\|DAILY\|WEEKLY, occurrences?: 1-104, interval?: 1-12 }` | `{ occurrenceIds: [...] }` | Sessioni di servizi a capienza (corsi). Occorrenze già esistenti ignorate. |
| `appointment.series.cancel` | `{ occurrenceId }` | – | Rifiuto se la sessione ha iscritti attivi. |
| `appointment.reschedule.propose` (v3) | `{ appointmentId, startsAt, staffId? }` | `{ requestId, startsAt, endsAt, staffId, expiresAt }` | **Proposta** al cliente (come "Sposta" della dashboard): stessi controlli di `appointment.reschedule` (senza blocco per altre richieste), crea una richiesta `proposerType` STAFF valida 24 h e invia dopo il commit l'email con il link per accettare. L'appuntamento resta invariato finché il cliente non accetta. Rifiuto se il cliente non ha email. Sostituisce le richieste pendenti dell'appuntamento. |
| `reschedule.approve` | `{ requestId }` | `{ alreadyAccepted }` | Solo richieste del cliente (`proposerType` CUSTOMER) PENDING; già approvata = ok. Ricontrolla turno, assenze e conflitti; se scaduta viene riaperta per 5 minuti. |
| `reschedule.reject` | `{ requestId }` | – | Solo richieste CUSTOMER PENDING ("La richiesta è già stata gestita."). |
| `waitlist.remove` | `{ entryId }` | – | Stato REMOVED (id inesistente = nessun effetto). |
| `appointment.note` (v4) | `{ appointmentId, note: 1-500 caratteri }` | `{ notes }` | Aggiunge la nota in coda alle note esistenti (come "Aggiungi nota" di `/app/lavoro`), evento NOTE_ADDED. Operatore collegato allo staff: solo i propri appuntamenti. |
| `staff.absence.add` | `{ absenceId?, staffId, startsAt, endsAt, reason?, force?: false }` | `{ absenceId, conflicts: [...] }` | Con appuntamenti attivi sovrapposti e `force` false → rifiuto "Sono presenti appuntamenti sovrapposti..." con `result: { conflicts: [{ appointmentId, customerName, serviceName, startsAt, notified }] }`; con `force: true` registra l'assenza e avvisa via email i clienti coinvolti. |

### Cassa

| type | permesso | data | result | note |
|---|---|---|---|---|
| `payment.record` (v1) | `cassa.incassa` | `{ appointmentId, amount > 0, method: CASH\|CARD\|TRANSFER\|OTHER, note? }` | `{ paymentId, amountPaid, paymentStatus, total }` | Se l'appuntamento non è COMPLETED viene prima completato (stesse regole di `appointment.status`). Rifiuto oltre il residuo: "L’importo supera il residuo di € X.". PARTIALLY_PAID o PAID. |
| `appointment.price` | `cassa.incassa` | `{ appointmentId, price ≥ 0, expectedVersion? }` | `{ price }` | Con `expectedVersion` diversa dall'attuale → "L’appuntamento è stato modificato...". Se COMPLETED adegua i punti Fidelity. |
| `fidelity.redeem` | `cassa.incassa` | `{ customerId, ruleId, appointmentId? }` | `{ redemptionId, pointsSpent }` | Scala i punti della regola ("Punti insufficienti..."). Con `appointmentId` il riscatto è stornato se l'appuntamento viene annullato. |
| `package.sell` (v6) | `cassa.incassa` | `{ packageId?, customerId, templateId, method: CASH\|CARD\|TRANSFER\|OTHER }` | `{ packageId, name, price, sessions, expiresAt, receiptAtSale }` | Vende un pacchetto (modello attivo): incasso ricevuto subito. `receiptAtSale` (impostazione `wallet.settings`, predefinita true) dice all'app se emettere lo scontrino alla vendita (pacchetto = buono monouso). |
| `package.consume` (v6) | `cassa.incassa` | `{ appointmentId, packageId? }` | `{ packageId, sessionsUsed, sessionsTotal, covered, payment }` | Scala una seduta da un pacchetto del cliente dell'appuntamento per il suo **servizio principale** (senza `packageId`: il valido che scade prima) e registra un pagamento `PACKAGE` pari al prezzo del servizio principale (mai oltre il residuo). Aggiuntivi e articoli restano da incassare. Una sola seduta per appuntamento. Rifiuti: "Nessun pacchetto valido per questo servizio.", "Pacchetto scaduto.", "Sedute del pacchetto esaurite.", "Seduta di pacchetto già usata per questo appuntamento.". Nessuno scontrino. |
| `giftcard.sell` (v6) | `cassa.incassa` | `{ cardId?, kind: GIFT\|PREPAID, code?, customerId?, beneficiary?, amount > 0, method, validityDays? }` | `{ cardId, code, balance, expiresAt, fiscalReceipt: false }` | Gift card (anche senza cliente) o prepagata (cliente obbligatorio). Codice generato `GC-XXXX-XXXX-XXXX` (60 bit, CSPRNG) se assente (maiuscolo, univoco per attività). Buono multiuso: **nessuno scontrino alla vendita**. |
| `giftcard.pay` (v6) | `cassa.incassa` | `{ appointmentId, code\|cardId, amount }` | `{ cardId, code, balance, payment }` | Paga **l'intero conto** con la carta: rifiuto se il conto ha già incassi ("…già un acconto…") o se `amount` ≠ totale ("…non si può dividere il conto…"), carta scaduta/disattivata, saldo insufficiente; prepagata solo del cliente dell'appuntamento. Il saldo residuo resta sulla carta (riscatto parziale). Pagamento con metodo `GIFT_CARD`/`PREPAID`. Ricerca per `code`: dopo 10 codici inesistenti in 10 minuti dalla stessa postazione → "Troppi codici errati da questa postazione...". |
| `payment.reverse` (app 0.9.0) | `cassa.storno` (o admin) | `{ paymentId, reason: 3-300 caratteri }` | `{ reversalId, paymentId, amount, method, amountPaid, paymentStatus, refundToCustomer, fiscalAction, packageId?, sessionsUsed?, cardId?, balance? }` | **Storno** di un incasso: riga negativa collegata (`reversal_of`), originale marcato stornato, pagato/stato ricalcolati (il residuo torna incassabile). `PACKAGE`: la seduta torna al pacchetto; `GIFT_CARD`/`PREPAID`: il saldo torna sulla carta (movimento REFUND). Uno storno non si storna; secondo storno → "Incasso già stornato.". `refundToCustomer` = denaro da restituire (0 per i buoni). `fiscalAction: "ANNULLO_O_RESO_SUL_REGISTRATORE"` se per l'appuntamento risulta uno scontrino emesso/incerto: **il documento di annullo/reso va fatto sul registratore** (vedi *Storni e fiscale*). Traccia: evento PAYMENT_REVERSED con motivo e operatore. |
| `fiscal.receipt` (v1) | `cassa.fiscale` | `{ appointmentId?, amount, documentNumber?, documentDate?, outcome: EMITTED\|UNCERTAIN\|FAILED, model, detail?, prepaidOnline? (v9) }` | – | Registro esiti, nessun effetto contabile. (v9) con `prepaidOnline > 0` ed esito EMITTED/UNCERTAIN segna la parte online come già scontrinata. |
| `fiscal.closing` (v3, app 0.4.0) | `chiusure` (o admin) | `{ closingId, kind: "Z", outcome: DONE\|UNCERTAIN\|FAILED, model?, zNumber? (1-9999), closingDate: YYYY-MM-DD, total, receiptsCount, detail? }` | `{ closingId }` | Registro chiusure fiscali Z (tabella `fiscal_closings`). Stesso `closingId` = aggiornamento della stessa chiusura (es. UNCERTAIN poi verificata DONE/FAILED), mai una seconda riga; `zNumber` già noto non viene cancellato. Visibili in dashboard › Scontrini › Chiusure fiscali Z. |

### Clienti (`clienti.edit`)

| type | data | result | note |
|---|---|---|---|
| `customer.update` | `{ customerId, name?, phone?, email?, notes? }` | – | Solo i campi presenti; `null`/`""` svuota phone/email/notes. Email salvata minuscola. |
| `customer.reminders` (v4) | `{ customerId, optOut: boolean }` | `{ optOut }` | Disattiva (`true`) o riattiva i promemoria automatici per il cliente (stesso campo del link "non ricevere più promemoria"). |
| `customer.merge` | `{ customerId }` | `{ merged: [ids] }` | Unisce nel cliente i duplicati con stessa email o stesso telefono (appuntamenti, riscatti, punti sommati). Rifiuto se il cliente non ha email né telefono. |

### Clienti v6 (`clienti.edit`; tipi solo `admin`)

| type | data | result | note |
|---|---|---|---|
| `customer.update` (campo `alert` v6) | `{ customerId, …, alert?: string\|null (max 300) }` | – | Avviso importante (allergie, attenzioni) mostrato in evidenza in "Nuovo appuntamento", scheda appuntamento, incasso e scheda cliente. |
| `customer.tech.save` | `{ entryId?, customerId, type (2-60), date: YYYY-MM-DD, text (1-4000) }` | `{ entryId }` | Scheda tecnica: crea o (stesso `entryId`) modifica una voce datata. |
| `customer.tech.delete` | `{ entryId }` | – | |
| `customer.tech.types` | `{ names: [..] (1-30) }` | `{ types }` | Solo admin. Sostituisce l'elenco dei tipi (predefiniti: Allergie e sensibilità, Colore, Mantenimento, Prodotti utilizzati, Struttura/stato capello, Tecnica eseguita). |

### Pacchetti e carte, configurazione (v6, solo `admin`)

| type | data | result | note |
|---|---|---|---|
| `package.template.save` | `{ templateId?, name, serviceId, sessions 1-100, price, validityDays 1-3650, active? }` | `{ templateId }` | Crea/modifica un modello di pacchetto (anche da dashboard › Pacchetti e gift card). |
| `giftcard.active` | `{ cardId, active }` | `{ active }` | Disattiva/riattiva una carta. |
| `wallet.settings` | `{ packageReceiptAtSale }` | | Scontrino alla vendita del pacchetto (predefinito true). |

### Magazzino (`magazzino`, modulo magazzino attivo)

| type | data | result | note |
|---|---|---|---|
| `stock.move` | `{ productId, reason: CARICO\|SCARICO\|VENDITA\|RETTIFICA, quantity, note? }` | `{ stock }` | CARICO/SCARICO/VENDITA: `quantity` > 0. RETTIFICA: `quantity` = giacenza contata (≥ 0), il movimento registra la differenza. Rifiuto se la giacenza diventerebbe negativa ("Giacenza insufficiente."). |
| `product.create` | `{ productId?, categoryId, name, sku?, price, stock?: 0, minimum?: 0 }` | `{ productId }` | SKU univoco. Giacenza iniziale registrata come CARICO_INIZIALE. |
| `product.category.create` | `{ categoryId?, name }` | `{ categoryId }` | Nome univoco. |
| `inventory.link.product` (v3) | `{ productId, serviceId, quantity: 1-1000 }` | – | Articolo usato nel servizio (quantità per servizio); ripetuto = aggiorna la quantità. |
| `inventory.link.category` (v3) | `{ inventoryCategoryId, serviceId }` oppure `{ inventoryCategoryId, serviceCategoryId }` | – | Categoria articoli collegata a un servizio o a una categoria di servizi; già presente = nessun effetto. Entrambi o nessuno → "Indica un servizio oppure una categoria di servizi.". |

### Amministrazione (solo operatori `admin`)

| type | data | result | note |
|---|---|---|---|
| `category.create` | `{ categoryId?, name }` | `{ categoryId }` | Nome univoco. |
| `service.create` | `{ serviceId?, categoryId, name, description?, durationMinutes: 5-480, price, repeatPrice?, repeatPriceEnabled?: false, repeatDurationMinutes?, onlineBookable?: true, capacity?: 1, waitlistEnabled?: false, waitlistConfirmationMinutes?: 120, addsDuration?: true, additionalServiceMode?: "ALL" }` | `{ serviceId }` | Nome univoco. |
| `service.update` | come `service.create` con `serviceId` obbligatorio + `compatibleServiceIds?` | – | Invia **tutti** i campi (i facoltativi assenti tornano ai default). `compatibleServiceIds` usato solo con `additionalServiceMode: "SELECTED"`. |
| `service.delete` | `{ serviceId }` | – | Disattiva (non prenotabile) e rimuove le abilitazioni. |
| `staff.create` | `{ staffId?, name, title? }` | `{ staffId }` | Invito email solo da dashboard. |
| `staff.update` | `{ staffId, name, title? }` | – | |
| `staff.delete` | `{ staffId }` | `{ deactivated }` | Con storico appuntamenti viene disattivato, altrimenti eliminato; turni/assenze/abilitazioni rimossi. |
| `staff.service.assign` / `staff.service.remove` | `{ staffId, serviceId }` | – | |
| `hours.set` | `{ staffId, weekday: 0-6 (0 = domenica), shifts: [{ start: "09:00", end: "13:00" }] }` | – | Sostituisce i turni del giorno: 0 (giorno libero), 1 o 2 turni non sovrapposti. |

### Promemoria clienti (v4, solo operatori `admin`)

| type | data | result | note |
|---|---|---|---|
| `reminders.settings` | `{ enabled, mode: HOURS_BEFORE\|DAY_BEFORE_AT, hoursBefore: 3-72, dayBeforeTime: "HH:MM", shortEnabled, shortHoursBefore: 1-6, channels: { EMAIL, PUSH, WHATSAPP } }` | impostazioni salvate | Come `/app/settings/promemoria` (SMS sempre spento). I promemoria partono spenti per tutte le attività finché non vengono attivati qui o in dashboard. |

### Configurazione (v5, solo operatori `admin`)

| type | data | result | note |
|---|---|---|---|
| `fiscal.settings` | `{ model: "AXON_DADO"\|"AXON_DCR13"\|null, host?, port: 1-65535 (80), vatCode: 1-4 caratteri ("1"), verified?: false }` | `{ model, host, port, vatCode, verified }` | Stessa validazione e tabella di dashboard › Dispositivi (`station_fiscal_settings`); vale per tutte le postazioni e arriva nella sync successiva (`fiscal`). `model` null/"" = nessun registratore. L'app applica subito la nuova configurazione in locale. |
| `business.modules` | `{ modules: [STAFF\|PAYMENTS\|FIDELITY\|STATISTICS\|INVENTORY], businessType? }` | `{ modules, businessType }` | Come "Funzioni attive" di /app/settings: sostituisce i moduli attivi (es. senza INVENTORY → `inventory.enabled` false e operazioni magazzino rifiutate). WhatsApp resta solo online. |
| `business.profile` | `{ name: 2-120, address?, city?, postalCode?, phone?, email? (valida o ""), description? ≤800, website?, instagram?, logoKey?, coverKey?, galleryKeys?: [≤30] }` | `{ saved: true }` | Come /app/profile (inviare **tutti** i campi: assenti/null = svuotati). Le chiavi immagine devono iniziare con `businesses/<businessId>/` (ottenute da `POST /api/postazioni/media`), altrimenti "Dati operazione non validi."; duplicati della galleria rimossi, ordine conservato. |

### Immagini del profilo (v5)

`POST /api/postazioni/media` — `multipart/form-data` con campo `file`; intestazioni `Authorization` della postazione e `X-Operator-Id: <uuid operatore admin>`.
Stessa validazione di `/api/media/upload` della dashboard: JPG, PNG o WebP, da 1 byte a 5 MB. Risposta `{ "key": "businesses/<businessId>/<uuid>-<nome>" }` da usare in `business.profile`.
Errori: 401/403 postazione, 403 `{error}` operatore mancante/non admin, 400 formato o dimensione ("Carica un’immagine JPG, PNG o WebP fino a 5 MB."), 413 corpo troppo grande, 503 archivio immagini non configurato.
L'app riduce le foto prima dell'invio (lato massimo 1920 px, logo 800 px, JPEG ~85%, raddrizzate secondo EXIF).

`GET /api/postazioni/media?key=businesses/<businessId>/...` → `{ "url": "<URL firmato 1 h>" }` per le anteprime (solo chiavi dell'attività della postazione, altrimenti 404). Scaricare l'URL **senza** `Authorization`.

### Fidelity (v3, solo operatori `admin`)

| type | data | result | note |
|---|---|---|---|
| `fidelity.settings` | `{ awardMode: BY_SPEND\|PER_SERVICE\|PER_APPOINTMENT, spendEuros ≥ 1, pointsAward ≥ 1, pointsValidityMonths: 1-60, allowRewardStacking?: false }` | – | Come "Assegnazione punti" della dashboard (`spendEuros` salvato in centesimi, `sync.fidelity.settings.spendCents`). |
| `fidelity.rule.create` | `{ ruleId?, points ≥ 1, type: DISCOUNT_EUR\|DISCOUNT_PERCENT\|FREE_SERVICE, value?, serviceId? }` | `{ ruleId }` | `value` in euro per DISCOUNT_EUR (in `sync` in centesimi), percentuale ≤ 100 per DISCOUNT_PERCENT; FREE_SERVICE richiede `serviceId` ("Seleziona il servizio omaggio."). |
| `fidelity.rule.delete` | `{ ruleId }` | – | Id inesistente = nessun effetto. |
| `promotion.create` | `{ promotionId?, serviceId, discountPercent: 1-100, startsAt, endsAt }` | `{ promotionId }` | Servizio attivo; fine dopo l'inizio. |
| `promotion.delete` | `{ promotionId }` | – | Id inesistente = nessun effetto. |
| `promotion.send` | `{ promotionId }` | `{ broadcastId, recipients }` | Registra l'invio (SENDING, `recipients` = clienti con email distinte) e invia email/WhatsApp **dopo il commit**; l'esito (SENT/PARTIAL/FAILED, conteggi) compare in `sync.fidelity.broadcasts`. "Nessun cliente con email disponibile." se nessun destinatario. Non ripetere con un nuovo id se non si vuole un secondo invio. |

## Letture (v2)

Tutte con `Authorization` della postazione, `Cache-Control: no-store`.

### `GET /api/postazioni/clienti/{id}`
200:
```json
{
  "customer": { "id", "name", "phone", "email", "notes", "hasAccount", "createdAt" },
  "summary": { "appointments", "completed", "noShow", "cancelled", "spent": "123.00", "paid": "100.00", "outstanding": "23.00", "lastVisit", "lastService" },
  "fidelity": { "cardNumber", "points", "pointsExpiresAt" },
  "appointments": [{ "id", "staffId", "staffName", "serviceId", "serviceName", "startsAt", "endsAt", "status", "price", "total", "amountPaid", "paymentStatus", "notes", "source" }],
  "payments": [{ "id", "appointmentId", "amount", "method", "note", "paidAt" }],
  "redemptions": [{ "id", "ruleId", "appointmentId", "pointsSpent", "rewardType", "rewardValue", "serviceId", "reversed", "createdAt" }]
}
```
Appuntamenti e pagamenti dal più recente (max 500). 400 id non valido, 404 cliente non trovato.

Aggiunte v6 alla scheda cliente: `customer.alert`, `techTypes: [..]`, `techEntries: [{ id, type, date: "YYYY-MM-DD", text, author, updatedAt }]` (per tipo, dalla più recente),
`wallet: { packages: [...], giftCards: [...] }` (tutti, anche esauriti/scaduti; formato come nella sync).

### `GET /api/postazioni/report?from=YYYY-MM-DD&to=YYYY-MM-DD`
Stesse cifre di `/app/statistics` (ricavi solo su appuntamenti COMPLETED, al prezzo del servizio). Date mancanti/non valide/invertite → oggi.
```json
{
  "from", "to", "timezone",
  "revenue": "50.00", "previousRevenue": "100.00", "growthPercent": -50, "averageTicket": "25.00", "completionRatePercent": 50,
  "appointments": 4, "completed": 2,
  "outcomes": { "past", "completed", "cancelled", "noShow", "lostPercent" },
  "customers": { "served", "recurring", "singleVisit", "servicesPerCustomer": 2.0 },
  "byMonth": [{ "key": "2026-03", "amount" }],
  "byStaff": [{ "name", "count", "amount" }], "byService": [...], "byCategory": [...],
  "byWeekday": [{ "day": "lunedì", "count" }], "byTimeBand": [{ "band": "Mattina"|"Pomeriggio"|"Sera", "count" }],
  "collected": { "total", "byMethod": [{ "method": "CARD", "count", "amount" }], "services", "packageSales": { "count", "amount" }, "giftCardSales": {..}, "prepaidSales": {..}, "reversals" },
  "voucherUsage": { "total", "byMethod": [{ "method": "PACKAGE"|"GIFT_CARD"|"PREPAID", "count", "amount" }], "reversals" },
  "paymentsByMethod": [{ "method": "CARD", "count", "amount" }]
}
```
Richiede `X-Operator-Id` con `report.view`. `collected` = **denaro incassato** nel periodo: acconti/saldi in CASH/CARD/TRANSFER/OTHER (al netto degli storni, già sottratti; `reversals` = totale stornato) + vendite di pacchetti, gift card e prepagate (per data di vendita e metodo). `voucherUsage` = **consumo di buoni** già incassati alla vendita (sedute pacchetto, pagamenti con gift card/prepagata): non è incasso. `paymentsByMethod` (compatibilità) = `collected.byMethod`.

### `GET /api/postazioni/disponibilita?serviceId=&date=YYYY-MM-DD&staffId=&durationMinutes=`
Orari liberi (stessa logica dell'agenda e della prenotazione online: turni, assenze, appuntamenti, richieste pendenti, sessioni per servizi a capienza). `staffId` e `durationMinutes` (5–480) facoltativi.
```json
{ "date", "timezone", "durationMinutes", "slots": [{ "staffId", "staffName", "localStart": "2026-03-10T09:30", "label": "09:30", "availableSeats", "startsAt": "<ISO UTC>" }] }
```
400 parametri non validi, 404 servizio non trovato/disattivato.


## Storni e fiscale (app 0.9.0)

- Lo storno (`payment.reverse`) corregge la contabilità di Alpha Prenota: incasso, seduta di pacchetto, saldo gift card/prepagata. Resta tutto tracciato (riga negativa, motivo, operatore, evento).
- **Documento fiscale**: se lo scontrino dell'incasso era già stato emesso, per legge serve un documento di **annullo o reso** sul registratore telematico. La postazione **non** lo invia automaticamente: AlphaMenu ha un comando di annullo referenziato per Axon Dado (`AxonReferencedVoid`), ma richiede il richiamo e la verifica del documento originale dal giornale elettronico; finché non è portato e collaudato sul Dado/DCR13 della postazione, l'operatore esegue l'annullo/reso **dal registratore** (menu documenti › annullo/reso, con numero Z e numero documento dello scontrino originale) e la postazione lo ricorda dopo lo storno.
- La chiusura cassa locale della postazione registra lo storno come uscita (importo negativo) solo dopo la conferma del server.

## Categorie e consensi informati (apiVersion 7, app 0.10.0)

Aggiunte compatibili: le app precedenti ignorano i campi nuovi.

**Sync** (`GET /api/postazioni/sync`):
- `category`: `{ key, label, color, consentKinds }` oppure `null` (categoria non scelta). Chiavi: `HAIR`, `BARBER`, `AESTHETICS`, `NAILS`, `LASHES`, `MASSAGE_SPA`, `TATTOO` (vedi docs/CATEGORIE.md).
- `labels`: vocabolario `{ customer, customers, service, services, staffMember, staff, appointment, appointments, techCard, bookCta }`; sempre completo (predefiniti dove la categoria non ridefinisce). L'app usa il predefinito se la chiave manca.
- `consentTemplates`: ultima versione di ogni modello `{ id, kind: TATTOO|PIERCING, version, title, body, questions[], privacyNotice }`.
- `services[].requiresConsent`, `services[].consentKind`; `appointments[].consentSigned` (esiste una firma legata all'appuntamento).

**Operazioni**

| Tipo | Permesso | Dati | Risultato |
|---|---|---|---|
| `consent.sign` | `clienti.edit` | `{ recordId, customerId, appointmentId?, templateId, templateVersion, answers: [{question, answer: bool, note?}], signerName, minor?, guardianName? (obbligatorio se minor), signedAt?, signaturePng (base64 PNG ≤ 512 KB) }` | `{ recordId, duplicate }` — idempotente su `recordId`. Il testo del modello viene copiato nella registrazione. |
| `consent.template` | admin | `{ kind, title, body, questions[], privacyNotice }` | `{ templateId, version }` — ogni salvataggio è una nuova versione |
| `service.consent` | admin | `{ serviceId, kind: TATTOO|PIERCING|null }` | `{ requiresConsent }` |
| `business.category` | admin | `{ category, services?: chiavi[], techTypes?: nomi[], modules?: [] }` | `{ category, servicesAdded, categoriesAdded, techTypesAdded, modulesAdded }` — aggiunge solo ciò che manca |

**Letture**
- `GET /api/postazioni/clienti/{id}` aggiunge `consents: [{ id, kind, title, templateVersion, appointmentId, signerName, guardianName, signedAt }]`.
- `GET /api/postazioni/consensi/{id}` (`clienti.view`): `{ consent, signatureUrl (firmato, 10 minuti), html }` — `html` è il documento stampabile (Stampa → PDF).

**Conservazione**: firme nel bucket sotto `consents/<businessId>/<recordId>.png`, fuori dal prefisso dei media pubblici (mai servite da `/api/media` né da `/api/postazioni/media`), solo via URL firmati. Registrazioni `consent_records` immutabili (trigger: nessuna modifica né cancellazione; unica eccezione lo spostamento del cliente durante l'unione dei duplicati e la cancellazione a cascata dell'intera attività). Impronta SHA-256 della firma salvata.

**App 0.10.0**: niente più blocco automatico a tempo dell'operatore; si esce solo con "Blocca" o cambiando operatore.

## Animali, taglie e pensione (apiVersion 8, app 0.11.0)

Tutte le aggiunte sono additive: i client v7 ignorano i nuovi campi.

**Sync** aggiunge:
- `appointments[].petId` (nullable).
- `pets[]`: `id, customerId, name, species (DOG|CAT|RABBIT|OTHER), breed, size (TOY|SMALL|MEDIUM|LARGE|GIANT), weightKg, sex, birthDate, coatType, microchip, alert, behaviourNotes, photoKey, vaccinationDate, antiparasiticDate, recallWeeks, active`.
- `petMode`: `{ kind: "GROOMING"|"BOARDING"|null, requirePet, defaultRecallWeeks }`.
- `serviceSizes[]`: `{ serviceId, size, price, durationMinutes }`. Regola prezzo: taglia esatta, altrimenti la più vicina superiore, poi inferiore, altrimenti prezzo base.
- `boarding` (solo categoria pensione): `{ settings: { capacity, dailyPrice, checkInTime, checkOutTime }, stays[] }`.

**Operazioni**:
- `appointment.create` accetta `petId` (obbligatorio per la toelettatura: errore "Scegli l'animale per l'appuntamento."); prezzo/durata calcolati per taglia.
- `pet.save` (`clienti.edit`): `{ id, customerId, ...campi, newCustomer? {id,name,phone,email} }`; `pet.active` `{ id, active }`.
- `service.sizes` (admin): `{ serviceId, sizes: [{size, price, durationMinutes}] }`.
- `boarding.settings` (admin); `boarding.stay.create` (`agenda.edit`, `{ stayId, customerId, petId, checkIn, checkOut, notes }`, capienza verificata con lock, idempotente su `stayId`); `boarding.stay.status` (`REQUESTED→CONFIRMED→CHECKED_IN→CHECKED_OUT`, `CANCELLED`).
- `customer.tech.save` accetta `petId` (scheda tecnica per animale).

**Foto animale**: `POST /api/postazioni/media` con `petId` nel form o header `X-Pet-Id` (`clienti.edit`); salvata in area privata, letta con URL firmati.

## Pagamenti online dei clienti (apiVersion 9, app 0.12.0)

Aggiunte additive: i client v8 ignorano i nuovi campi (il residuo `total - amountPaid` resta corretto perché il pagato online è già in `amountPaid`).

**Sync** aggiunge per ogni `appointments[]`:
- `onlinePaymentStatus`: `null` | `PENDING` (slot bloccato in attesa del pagamento Stripe) | `PAID` | `PARTIALLY_REFUNDED` | `REFUNDED` | `EXPIRED`.
- `onlinePaid`: importo pagato online al netto dei rimborsi ("0.00" se nessuno). È già compreso in `amountPaid` (registrato come incasso con metodo `ONLINE`).
- `onlineToFiscalize`: parte prepagata non ancora registrata su uno scontrino ("0.00" dopo il primo scontrino EMITTED/UNCERTAIN che la include).

**Scontrino in cassa** (app 0.12.0): il totale dello scontrino è l'intero importo del servizio. Righe di pagamento:
1. `onlineToFiscalize` come **pagamento elettronico** (totalizzatore carta/POS, tipo `PE`);
2. l'importo incassato ora con il metodo scelto (contanti o carta).
Se il servizio è interamente prepagato (residuo 0) l'app permette "Emetti scontrino pagamento online" senza registrare un incasso: scontrino tutto elettronico. `payment.record` resta invariato (solo l'incasso in cassa); `fiscal.receipt` riporta `amount` = totale scontrino e `prepaidOnline` = parte elettronica.

## Vendita al banco e prodotti (apiVersion 10, app 0.13.0)

`sync.apiVersion` = 10. Aggiunta compatibile: nessun campo esistente cambia.

| type | permesso | data | result | note |
|---|---|---|---|---|
| `sale.quick` | `cassa.incassa` | `{ saleId, method: CASH\|CARD\|TRANSFER\|OTHER, customerId?, lines: [{ lineId?, productId?, description?, quantity: 1-1000, unitPrice? }] (1-50) }` | `{ saleId, total, method, lines: [{ lineId, productId\|null, description, quantity, unitPrice }] }` | Vendita **senza appuntamento**, incasso ricevuto subito. Riga di magazzino (`productId`): `unitPrice` se indicato (prezzo mostrato in cassa e battuto sullo scontrino: l'app 0.13.1+ lo invia sempre, così il totale registrato coincide con lo scontrino anche se il listino è cambiato offline), altrimenti prezzo di vendita del server; scarico giacenza con movimento `VENDITA` (nota "Vendita al banco <saleId>"), rifiuto "<articolo>: giacenza insufficiente (N)." se la giacenza diventerebbe negativa (stessa regola di `appointment.product.add`); richiede il modulo magazzino. Riga libera: `description` + `unitPrice`, nessun movimento. Tutto o niente (una transazione). Totale 0 → "Totale della vendita non valido.". Idempotente per id operazione (stesso id = stessa risposta, nessun secondo scarico). Campi sconosciuti (es. `total` calcolato dall'app) ignorati. |

- **Dati**: tabelle `counter_sales` (testata: totale, metodo, cliente facoltativo, operatore) e `counter_sale_lines`.
- **Report**: `GET report` e statistiche dashboard contano le vendite al banco nell'incassato (`collected.total`, `collected.byMethod`) e in `collected.counterSales: { count, amount }` (sorgente `COUNTER_SALE`).
- **Fiscale**: come per gli appuntamenti lo scontrino è emesso dall'app sul registratore (riga singola "Vendita prodotti", reparto/IVA = `fiscal.vatCode` configurato, solo contanti/carta) e l'esito registrato con `fiscal.receipt` **senza** `appointmentId`. Il registro locale di cassa della postazione (chiusura giornaliera) la conta come VENDITA; la chiusura Z del registratore la include perché è uno scontrino del registratore. Gli articoli non hanno un'aliquota IVA propria: tutte le righe usano il reparto configurato (come oggi servizi e articoli sugli scontrini degli appuntamenti).
- **Storno**: non previsto in v10; da v11 `sale.void` (vedi sotto).

**Quando scende la giacenza (invariato, documentato).** Articoli sull'appuntamento: allo **inserimento** (`appointment.product.add`, movimento `PRENOTAZIONE`), non all'incasso; la rimozione (`appointment.product.remove`, solo appuntamenti attivi) la ricarica (`STORNO_PRENOTAZIONE`). Vendita al banco: alla registrazione (`sale.quick`, `VENDITA`). Movimenti manuali: `stock.move`. In nessun caso la giacenza può diventare negativa. L'app applica lo scarico subito alla cache locale (offline-first); se il server rifiuta, l'operazione è scartata e la sync riallinea.

## Storno vendita al banco, annulla arrivo, annullo scontrino (apiVersion 11, app 0.14.0)

`sync.apiVersion` = 11. Aggiunte compatibili: nessun campo esistente cambia; un'app < 0.14 continua a funzionare.

| type | permesso | data | result | note |
|---|---|---|---|---|
| `sale.void` | `cassa.storno` | `{ saleId, reason (3-200) }` | `{ saleId, refundToCustomer, method, restocked, pointsRemoved }` | Storno di una vendita al banco (modello AlphaMenu: un fatto nuovo, mai una cancellazione). La vendita resta in `counter_sales` con `voided_at`, `void_reason`, `voided_by`; gli articoli tornano in giacenza (movimento `CARICO`, nota "Storno vendita al banco <saleId>"; articolo eliminato nel frattempo = nessun carico); i punti Fidelity accreditati dalla vendita vengono tolti. Una sola volta: un secondo storno → "Vendita già stornata.". L'app lo invia **solo online** (come `payment.reverse`), mai in coda. |
| `sale.quick` (v11) | `cassa.incassa` | come v10 | come v10 + `customerId`, `fidelityPoints` | Con `customerId` e programma Fidelity "a spesa" (`BY_SPEND`) accredita i punti sul totale (salvati in `counter_sales.fidelity_points` per poterli togliere allo storno). Le modalità per servizio/prenotazione non si applicano agli articoli. |
| `appointment.status` (v11) | `agenda.edit` | `{ appointmentId, status: CONFIRMED }` su un appuntamento `ARRIVED` | — | **Annulla arrivo**: `ARRIVED → CONFIRMED` consentito solo se sull'appuntamento non è stato incassato nulla (`amount_paid = 0`), altrimenti "Arrivo non annullabile: sull'appuntamento c'è già un incasso.". Regola di dominio condivisa con la dashboard (`canUndoArrival`); evento `STATUS_CHANGED` con nota "Arrivo annullato". Si torna a "Confermato" (non a "Prenotato"): l'appuntamento resta attivo e il cliente era comunque atteso. |
| `fiscal.receipt` (v11) | `cassa.fiscale` | come prima + `kind: SALE\|VOID` (default SALE), `saleId?`, `originalDocument?` | — | `kind=VOID`: documento di **annullo** emesso dal registratore per lo scontrino `originalDocument` ("ZZZZ-NNNN"); non tocca la parte prepagata online. `saleId`: scontrino di una vendita al banco. Colonne `fiscal_receipts.kind`, `sale_id`, `original_document`. Server < v11: l'app manda gli annulli con `amount` 0. |

- **Istantanea**: `counterSales: [{ id, customerId, customerName, total, method, soldBy, createdAt, voidedAt, voidReason, fidelityPoints, lines: [{ lineId, productId, description, quantity, unitPrice }] }]` = vendite al banco di ieri e oggi (max 500), per lo storico "Scontrini" della postazione.
- **Report**: la vendita stornata resta contata nel giorno della vendita; nel giorno dello storno compare come storno (`COUNTER_SALE` con importo negativo, `collected.reversals`), come gli storni degli incassi degli appuntamenti.
- **Fiscale (app)**: con Axon Dado RT (G100, rete) l'app può emettere l'**annullo con riferimento** dello scontrino originale (pacchetto `+/1/ddMMyyyy/Z/N////`, porting di AlphaMenu `AxonReferencedVoid`): stato libero, stessa matricola, data e contatori coerenti, originale non successivo ai contatori e leggibile dal giornale (`0/4/Z/N/`), intento salvato prima dell'unico comando, nessun reinvio; numero non incrementato di 1 o annullo lasciato aperto = esito INCERTO (da verificare). Serve il riferimento dell'originale (Z, matricola, data), letto dal Dado dopo ogni scontrino emesso dall'app 0.14+. DCR13/C80 e scontrini senza riferimento: annullo manuale dal registratore (AlphaMenu richiede la lettura verificata del giornale DCR13, non portata). Chiusura giornaliera: scontrini al netto degli annulli.

## Modello di minaccia (PIN operatore e letture)

- **Dispositivo**: autenticato da credenziale (Bearer) e lease firmato; una licenza sospesa o un dispositivo revocato riceve 403 su tutte le chiamate.
- **PIN operatore**: verificato **offline** sul dispositivo (PBKDF2-HMAC-SHA256). Per questo la sync invia salt e hash di tutti gli operatori attivi all'app: chi estrae i dati dell'app (dispositivo rootato/rubato) può tentare un attacco a forza bruta sui PIN. Mitigazioni: PIN di 6-12 cifre, **600.000 iterazioni** per i PIN nuovi o reimpostati (quelli esistenti restano validi con le proprie iterazioni, 100k-1M accettate dall'app; reimpostare i PIN in dashboard per portarli a 600k), dati dell'app nello storage privato, attesa crescente dopo 5 PIN errati sul dispositivo, revoca immediata della postazione dalla dashboard (Dispositivi). Un PIN deve essere considerato un fattore "locale", non una password.
- **Operatore dichiarato**: il server non può verificare il PIN (offline). Le operazioni portano `operatorId` e le letture sensibili `X-Operator-Id`: il server verifica che l'operatore esista, sia attivo e abbia il permesso. Questo impedisce a un'app manomessa di usare un operatore disattivato o di superare i permessi assegnati, ma non di impersonare un altro operatore attivo della stessa attività: il confine di sicurezza resta il dispositivo attivato.
- **Sync**: è a livello di dispositivo (serve all'uso offline di tutti gli operatori) e contiene dati clienti, operatori (hash PIN) e gift card attive con i codici. Revocare subito i dispositivi persi.
- **Codici gift card**: 60 bit casuali; le ricerche per codice dal server sono limitate a 10 errori/10 minuti per dispositivo.

## Scontrino acconto dei pagamenti online (apiVersion 12, app 0.14.1)

Decisione del commercialista del 2026-12-19 (vedi `docs/PAGAMENTI_ONLINE.md`): il pagamento online è un acconto e si documenta alla prima occasione con uno scontrino a pagamento elettronico. Aggiunte additive: i client v11 ignorano i nuovi campi e continuano col comportamento v9 (scontrino unico in cassa con la parte online come `PE`).

**Istantanea**
- `onlineAcconti[]`: pagamenti online confermati non ancora documentati, di qualsiasi data/stato dell'appuntamento (max 500): `{ appointmentId, customerId, customerName, serviceName, startsAt, appointmentStatus, amount, description, receiptText, paidAt, claimedBy, claimedByName, claimedAt }`. `amount` = pagato online al netto dei rimborsi; `receiptText` = riga breve per il registratore ("Acconto 24/12/26 Piega"); `claimedBy` = id della postazione che l'ha in carico (o null).
- `onlineVoidTasks[]`: annulli da fare dopo un rimborso di un acconto già scontrinato: `{ appointmentId, customerName, serviceName, startsAt, neededAt, document, documentDate, amount, retained }` (`amount` = importo dello scontrino da annullare, `retained` = trattenuto da riemettere dopo l'annullo).
- per appuntamento: `onlineAccontoFiscalized` (parte online già documentata dallo scontrino acconto: in cassa lo scontrino copre solo il resto) e `onlineAccontoDocument` (numero "ZZZZ-NNNN" o null). `onlineToFiscalize` resta: > 0 solo se l'acconto non è ancora documentato (ripiego in cassa).

**Operazioni** (inviate solo online, come `sale.void`)

| Tipo | Permesso | Dati | Risultato | Note |
| --- | --- | --- | --- | --- |
| `online.fiscal.claim` | `cassa.fiscale` | `{ appointmentId }` | `{ appointmentId, claimed: true, amount, description, receiptText }` | Presa in carico **prima** del primo comando al registratore (scontrino acconto o, in ripiego, scontrino in cassa con `prepaidOnline`). Errori: "Pagamento online già scontrinato.", "Scontrino dell'acconto in emissione su un'altra postazione.", "Nessun pagamento online da scontrinare.". La stessa postazione può ripeterla (idempotente). Non scade. |
| `online.fiscal.release` | `admin` | `{ appointmentId }` | `{ released: true }` | Rilascio manuale di una presa in carico rimasta aperta (postazione persa), solo dopo aver verificato sul registratore che nulla è stato emesso. |
| `fiscal.receipt` (v12) | `cassa.fiscale` | come v11 + `kind: ACCONTO`, `onlineAppointmentId?` | — | `kind=ACCONTO` + `appointmentId`, `amount` = importo dell'acconto: EMITTED/UNCERTAIN documentano la parte online (numero, data, esito salvati; presa in carico chiusa), FAILED la rilascia. Se l'importo supera il netto (rimborso arrivato durante l'emissione) apre subito l'annullo da fare. `kind=VOID` + `onlineAppointmentId` (esito non FAILED): chiude l'annullo da fare; se resta un trattenuto l'acconto torna da scontrinare. `kind=SALE` con `prepaidOnline` (ripiego): parte online documentata in modalità `CASSA`. |
| `online.void.done` | `cassa.fiscale` | `{ appointmentId, documentNumber? }` | `{ resolved, reissue }` | Annullo dello scontrino acconto fatto a mano sul registratore (DCR13, scontrino di un'altra postazione, riferimento non noto). |

I rimborsi (`refundOnline`, webhook `charge.refunded`) aprono l'annullo da fare nella stessa transazione che registra il rimborso, solo se lo scontrino acconto è già emesso (modalità `ACCONTO`). L'app emette l'acconto da sola dopo ogni sincronizzazione riuscita se l'operatore sbloccato ha `cassa.fiscale` e il registratore è configurato e senza esiti da verificare.
