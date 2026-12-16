# API postazione (v1)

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
La firma Ed25519 copre i byte UTF-8 del JSON decodificato (non la stringa base64url). Payload del lease: `{ "deviceId", "businessId", "issuedAt", "expiresAt", "permissions": [...] }` (validità 72 h, rinnovato ad ogni `stato`).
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
  "business": { "id", "name", "slug", "timezone", "address", "phone" },
  "services": [{ "id", "name", "durationMinutes", "price", "category", "active" }],
  "staff": [{ "id", "name", "title", "active" }],
  "operators": [{ "id", "name", "pinSalt": "<base64>", "pinHash": "<base64>", "iterations": 210000, "permissions": ["agenda.view", ...], "admin": false }],
  "customers": [{ "id", "name", "phone", "email", "points" }],
  "appointments": [{ "id", "staffId", "serviceId", "serviceName", "customerId", "customerName", "customerPhone", "startsAt", "endsAt", "status", "price", "total", "amountPaid", "paymentStatus", "notes", "source" }],
  "fiscal": { "model": "AXON_DADO" | "AXON_DCR13" | null, "host": "192.168.1.50", "port": 80, "vatCode": "1", "verified": false }
}
```
Appuntamenti: da ieri a +30 giorni, esclusi i CANCELLED più vecchi di oggi. Verifica PIN: PBKDF2-HMAC-SHA256(pin, salt, iterations, 32 byte) == pinHash.

Permessi: `agenda.view`, `agenda.edit`, `cassa.incassa`, `cassa.fiscale`, `clienti.view`, `chiusure`.

## Operazioni (outbox)

`POST /api/postazioni/operazioni`
```json
{ "operations": [ { "id": "<uuid>", "type": "...", "operatorId": "...", "at": "...", "data": { ... } } ] }
```
Risposta: `{ "results": [{ "id", "ok": true } | { "id", "ok": false, "error": "...", "retry": false }] }`. Stesso `id` già applicato → `ok: true` (idempotente). `retry: true` solo per errori temporanei: dopo il primo errore temporaneo il server non applica le operazioni seguenti del lotto (rispondono tutte `retry: true`). Lotti di massimo 50 operazioni lato app.

Tipi:
- `appointment.status` `{ appointmentId, status }` — status: CONFIRMED, ARRIVED, COMPLETED, NO_SHOW, CANCELLED.
- `appointment.create` `{ appointmentId (uuid client), staffId, serviceId, startsAt, customerId? , customer?: { name, phone, email? }, notes? }`
- `payment.record` `{ appointmentId, amount, method: CASH|CARD|TRANSFER|OTHER, note? }` (l'appuntamento deve essere COMPLETED; se non lo è viene completato).
- `fiscal.receipt` `{ appointmentId?, amount, documentNumber?, documentDate?, outcome: "EMITTED"|"UNCERTAIN"|"FAILED", model, detail? }` (registro esiti, nessun effetto contabile).
