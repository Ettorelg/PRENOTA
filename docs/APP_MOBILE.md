# Alpha Prenota Staff – App gestionale (iOS / Android)

> Dalla **1.3.0 (versionCode 4)** l'app si chiama **"Alpha Prenota Staff"** (stesso appId `it.alphasystemsrl.prenota`,
> si aggiorna sopra la 1.2.0). Serve sia agli **operatori** sia al **titolare**.

## App Staff (1.4.0, versionCode 5)

| Chi | Cosa vede | Navigazione |
|---|---|---|
| Operatore (ruolo STAFF) | "Il mio lavoro": oggi (`/app/lavoro`), settimana (`/app/lavoro/agenda`), dettaglio appuntamento con chiama/WhatsApp, note, storico (`/app/lavoro/appuntamenti/[id]`), i clienti serviti in sola lettura (`/app/lavoro/clienti`), le proprie assenze (`/app/staff`), profilo e notifiche (`/app/lavoro/profilo`) | barra a schede in basso (Oggi, Agenda, Clienti, Assenze, Profilo) + intestazione compatta |
| Titolare | tutta la dashboard come online + le stesse schermate "Oggi/Settimana" su tutti gli operatori (filtro per operatore) | menu a cassetto |

- **Azioni consentite**: segna arrivato, completato (senza incasso: stato pagamento conservato), non presentato, aggiungi nota.
  Annullamenti, nuovi appuntamenti, incassi e scontrini restano alla **postazione**.
- **Permessi lato server**: `setStatusFromStaffApp` / `addAppointmentNote` (`src/modules/appointments/application/staff-app.ts`)
  usano `canActOnAppointment` (`src/modules/staff/domain/permissions.ts`): l'operatore agisce solo sui propri appuntamenti
  (le pagine filtrano per `staff_id` e rispondono 404 sugli altri), il titolare su tutti. Test: `permissions.test.ts`, `staff-app.test.ts`.
- **Invito all'app**: Dashboard → Staff → operatore → "Invita all'app" (email). Viene inviata l'email (Resend) e al titolare
  viene mostrato il link personale (7 giorni, monouso) da condividere anche via WhatsApp. L'operatore apre il link, entra con
  **codice via email** (emailOTP, crea l'account se non esiste), Google o password, e accetta: viene creato il ruolo STAFF e
  l'account è collegato al profilo operatore. "Revoca accesso" scollega l'account, rimuove il ruolo STAFF e l'invito
  (storico invariato). Anche `/login` offre l'accesso con codice via email per lo staff.
- **Push**: nuove prenotazioni online (già esistente), annullamenti del cliente e richieste di spostamento del cliente
  arrivano al titolare e all'operatore assegnato (`notifyBusinessTeam`). Gli annullamenti fatti dalla postazione non notificano (ancora).
- Nessuna modifica al database: usa `business_memberships`, `staff_members.user_id`, `staff_invitations`, `appointment_events` (tipo `NOTE_ADDED`).
- Non ancora presente: permesso "vedi agenda colleghi" in sola lettura per gli operatori.

Approccio **ibrido**: l'app nativa (Capacitor, cartella `mobile/`) carica il gestionale
`https://prenota.alphasystemsrl.it/app`; le schermate più usate verranno poi riscritte in nativo.
Destinatari: **solo titolare e staff**. I clienti continuano a prenotare dal sito (`/s/[slug]`).

## Aggiornamento in-app (da Postazione 0.6.0 / Staff 1.4.0)

Le app installate fuori dal Play Store si aggiornano da sole: niente più APK inviati in chat.

- **Server**: `GET /api/app-updates/{postazione|staff}` restituisce `{ versionCode, versionName, apkUrl, sha256, size, notes, minSupportedVersionCode }`
  (no-store). L'APK è servito da `GET /api/app-updates/{app}/{file}.apk` (`application/vnd.android.package-archive`, cache immutabile:
  il nome contiene la versione). APK e `manifest.json` stanno in `app-updates/` nel repo (solo l'ultima versione per app) e vengono
  copiati nell'output standalone da `scripts/copy-standalone-assets.mjs`: su Railway basta il deploy di `main`.
- **App**: all'avvio e ogni 4 ore (Staff: all'avvio/rientro, max ogni 4 ore) legge il manifest; se c'è una versione più recente mostra
  "Aggiornamento disponibile x.y.z" con le novità (`Più tardi` la rimanda di 4 ore; se `minSupportedVersionCode` supera la versione
  installata il dialogo non è annullabile). `Aggiorna ora` scarica in cache con barra di avanzamento, verifica dimensione e SHA-256,
  verifica che package, versionCode e **certificato di firma** dell'APK coincidano con l'app installata, poi installa con
  `PackageInstaller`. Nella Postazione il pulsante manuale è in Cassa › Registro fiscale › "Controlla aggiornamenti app".
- **Cosa vede l'utente**: la prima volta Android chiede di consentire "Installa app sconosciute" per l'app (si apre la schermata delle
  impostazioni, poi si tocca di nuovo `Aggiorna ora`); poi compare la conferma di sistema "Vuoi aggiornare questa app?". Dal secondo
  aggiornamento in poi, su Android 12+, la conferma può non comparire perché l'app è diventata installer di se stessa
  (`USER_ACTION_NOT_REQUIRED`); altrimenti la conferma resta (inevitabile senza device-owner/MDM). L'app si chiude e si riapre aggiornata;
  dati locali, attivazione e coda operazioni restano.
- **Postazione e fiscale**: l'installazione non parte mentre è in corso un'operazione fiscale (scontrino, chiusura, lettura) né nei 2 minuti
  successivi al suo avvio; viene rimandata e ritentata automaticamente.

### Procedura di rilascio

1. Incrementare `versionCode`/`versionName` (`postazione/app/build.gradle` o `mobile/android/app/build.gradle`), firmare sempre con la
   **stessa chiave** (altrimenti l'app rifiuta l'aggiornamento).
2. `./gradlew assembleRelease` (Staff anche `bundleRelease`), copiare in `release/` e `apksigner verify`.
3. `node scripts/publish-apk.mjs postazione release/alpha-prenota-postazione-X.Y.Z.apk --notes "Novità…" [--min-supported N]`
   (oppure `staff release/alpha-prenota-X.Y.Z.apk`): copia l'APK in `app-updates/<app>/`, rimuove il precedente, legge versione con `aapt`,
   calcola sha256 e aggiorna `app-updates/manifest.json`.
4. Commit e merge su `main`: al deploy Railway le app installate vedono l'aggiornamento.

Le versioni precedenti alla 0.6.0 / 1.4.0 non hanno l'updater: vanno installate a mano un'ultima volta.

## Funzioni del sito portate nell'app (fase 1, via WebView)

| Modulo | Pagina | Ruolo |
|---|---|---|
| Dashboard, QR e link prenotazione | `/app` | OWNER |
| Agenda (calendario, nuovo appuntamento, prezzi, prodotti usati) | `/app/agenda` | OWNER, STAFF |
| Servizi, categorie, durate, servizi aggiuntivi, prezzi ripetizione | `/app/services` | OWNER |
| Personale: turni, assenze, inviti, conflitti | `/app/staff` | OWNER (STAFF: proprie assenze) |
| CRM clienti e scheda cliente | `/app/customers` | OWNER |
| Incassi e sospesi | `/app/sospesi` | OWNER (modulo PAYMENTS) |
| Fidelity: punti, regole, premi, promozioni WhatsApp | `/app/fidelity` | OWNER (modulo FIDELITY) |
| Magazzino: prodotti, movimenti, scarico da servizio | `/app/inventory` | OWNER (modulo INVENTORY) |
| Statistiche | `/app/statistics` | OWNER (modulo STATISTICS) |
| Profilo attività, media, configurazione, WhatsApp | `/app/profile`, `/app/settings` | OWNER |

## Struttura

- `mobile/capacitor.config.json` – appId `it.alphasystemsrl.prenota`, URL server, user agent `AlphaPrenotaApp`.
- `mobile/android`, `mobile/ios` – progetti nativi (aprire con Android Studio / Xcode).
- `mobile/www/offline.html` – pagina mostrata senza connessione.
- `src/app/native-bridge.tsx` – lato sito: tasto Indietro Android, classe `native-app`, nasconde il banner "Installa app".

## Build

```bash
cd mobile && npm install && npx cap sync
npx cap open android   # Android Studio → Build → Generate Signed Bundle
npx cap open ios       # Xcode (macOS) → Product → Archive
```

Icone/splash: sostituire `mobile/assets/icon-only.png` e `splash.png` (1024px/2732px) e lanciare `npm run assets`.

## Roadmap

1. **Fase 1 (fatta)** – shell nativa, icone, splash, offline, back button.
2. **Fase 2 – Login social (fatto) e push native (fatto)**: Google/Apple in WebView vengono bloccati da Google → usare
   `@capacitor/browser` o plugin nativo + callback deep link; registrare token FCM/APNs
   (`@capacitor/push-notifications`) affiancandoli alle sottoscrizioni Web Push in `src/lib/push-notifications.ts`.
   Apple richiede "Sign in with Apple" se si offre Google.
3. **Fase 3 – API REST `/api/v1`** con autenticazione bearer (better-auth) riusando la logica in
   `src/modules/*` ed estraendo quella oggi dentro le Server Actions.
4. **Fase 4 – Schermate native** nell'ordine: Agenda giornaliera/settimanale, nuovo appuntamento,
   scheda cliente, incassi. Le altre restano in WebView.

## Note store

- Apple (linea guida 4.2) può rifiutare app che sono "solo un sito": push native, back/offline e le schermate native della fase 4 riducono il rischio.
- Servono: account Apple Developer (99 $/anno), Google Play Console (25 $ una tantum), privacy policy (`/privacy` già presente), pagina cancellazione account.

## Rilascio Android (Play Console)

Firma: `mobile/android/keystore.properties` (non versionato) punta alla chiave di upload `release/alpha-prenota-upload.jks`.
**Conservare chiave e password fuori dal repository**: servono per ogni aggiornamento (con Play App Signing la chiave di upload è comunque reimpostabile dal supporto Google).

```bash
cd mobile && npx cap sync android
cd android && ./gradlew bundleRelease   # → app/build/outputs/bundle/release/app-release.aab
```

A ogni nuova versione incrementare `versionCode` (e `versionName`) in `mobile/android/app/build.gradle`.

## Login Google nell'app

Google blocca il login dentro i WebView. Nell'app il pulsante "Continua con Google" apre il browser di sistema su
`/native-auth/start`; al termine `/api/native-auth/complete` crea un token monouso (plugin better-auth `one-time-token`, 3 minuti)
e riapre l'app con `it.alphasystemsrl.prenota://auth?token=…`. `NativeBridge` lo scambia con il cookie di sessione
(`POST /api/auth/one-time-token/verify`). Nessuna modifica serve nella console Google: il redirect OAuth resta quello del sito.

## Push native (FCM)

- Server: `src/lib/fcm.ts` (FCM HTTP v1, nessuna dipendenza), tabella `native_push_tokens`, endpoint `/api/push/native`.
  `sendPushToUser` invia sia Web Push sia FCM. Nuove prenotazioni online → notifica ai titolari e all'operatore (`notifyBusinessTeam`).
- Railway: variabile `FIREBASE_SERVICE_ACCOUNT` = JSON dell'account di servizio Firebase (anche in base64).
- App: serve `mobile/android/app/google-services.json`, poi `npm i @capacitor/push-notifications@^7 && npx cap sync android`.
  Incluso dalla versione 1.2.0 (progetto Firebase `prenota-1c640`).
