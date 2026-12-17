# Alpha Prenota · Postazione (Android)

App da installare in salone (tablet/POS Android) per la vera operatività: agenda, check-in,
nuovi appuntamenti, cassa, scontrini su registratore telematico Axon. Il cloud
(`https://prenota.alphasystemsrl.it`) resta la dashboard; la postazione lavora anche offline
dopo la prima sincronizzazione. Contratto API: `../docs/API_POSTAZIONE.md`.

## Build

Requisiti: JDK 17+ (testato con JDK 21), Android SDK (`platforms;android-35`, `build-tools;35`).

```bash
cd postazione
echo "sdk.dir=/opt/android-sdk" > local.properties   # non versionato
./gradlew assembleDebug          # app/build/outputs/apk/debug/app-debug.apk
./gradlew testDebugUnitTest      # test JVM + Robolectric (unitari, UI smoke)
# integrazione reale contro un server locale (opt-in, richiede Postgres per creare codice/operatori):
POSTAZIONE_IT_URL=http://localhost:3178 POSTAZIONE_IT_DB=postgresql://beauty@localhost:5432/beauty ./gradlew testDebugUnitTest
```

Versione 0.8.0 (versionCode 12): API postazione v6 (più servizi per appuntamento, avviso cliente, scheda tecnica, pacchetti, prepagate e gift card). Dalla 0.6.0: aggiornamento in-app. I test girano senza emulatore (Robolectric 4.14, SDK 34):
`SecureStore` ha un'implementazione sostituibile (`SecureStore.impl`), nei test `FakeSealer` sostituisce l'Android Keystore.
Le dipendenze Maven Central sono scaricate anche dal mirror Google (`settings.gradle`) perché repo.maven.apache.org
risponde 429 dalla rete di build.

Progetto Gradle standard: AGP 8.7.2, Gradle 8.14.3 (wrapper), Java 8 sorgente, minSdk 28,
targetSdk 35, `applicationId it.alphasystemsrl.prenota.postazione`. Nessun Kotlin o Compose: viste Android
native costruite da codice, come AlphaMenu. Unica WebView (dalla 0.8.0): documento HTML invisibile generato in locale per
stampare/salvare in PDF la scheda tecnica con `PrintManager` (nessuna pagina remota). Dipendenze:
BouncyCastle `bcprov-jdk18on` (licenza MIT) per Ed25519 su Android 9; ZXing `core` 3.5.3 (Apache-2.0) per il QR del link prenotazioni.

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

## Struttura (`app/src/main/java/it/alphaprenota/postazione`)

| File | Ruolo |
|---|---|
| `MainActivity` | UI: attivazione, scelta operatore + PIN, barra laterale per sezioni filtrata per permessi, agenda giorno, nuovo appuntamento, incasso, sospesi, clienti, fiscale; blocco automatico dopo 5 minuti |
| `HomeScreen` | "Oggi": appuntamenti, arrivati, da incassare, incassato oggi (dal server se online), prossimi arrivi, badge richieste/lista d'attesa, conteggi, link prenotazioni + QR + condividi |
| `BookingQr` | QR code del link prenotazioni (ZXing) |
| `FidelityScreen` | admin: assegnazione punti, premi, promozioni a tempo, invio a tutti i clienti con esito |
| `ApptSheet` | scheda appuntamento: stati, sposta (con "orari liberi" da `/disponibilita`), cambia servizio, aggiuntivi, articoli, prezzo, incasso, riscatto premio |
| `RequestsScreen` | richieste di spostamento (approva/rifiuta), lista d'attesa (rimuovi), sessioni a capienza (serie: crea/annulla) |
| `CustomerScreens` | scheda cliente con storico da `GET /clienti/{id}`, modifica, unione duplicati, riscatto premio Fidelity |
| `StaffScreen` | assenze (conflitti → conferma → reinvio `force:true`), admin: anagrafica, servizi abilitati, orari (0–2 turni) |
| `ServicesScreen` | admin: categorie e servizi con tutti i campi (ripetizione, online, capienza, lista d'attesa, aggiuntivi compatibili) |
| `InventoryScreen` | magazzino: giacenza/minimo (sotto scorta evidenziati), carico/scarico/vendita/rettifica, nuovi articoli/categorie, collegamenti a servizi/categorie, ultimi movimenti |
| `ReportScreen` | report del periodo da `GET /report` (incassi per metodo, per collaboratore/servizio/categoria/mese, esiti, clienti) |
| `ClosingScreen` | chiusura giornaliera: incassi di oggi per metodo (postazione + salone), esiti scontrini, contatore Z DCR13 (sola lettura) |
| `LocalApply` | anteprima ottimistica di tutte le operazioni sull'istantanea (logica pura, testata) |
| `Engine` | stato app: attivazione, lease, sync ogni 60 s, outbox, permessi, emissione fiscale |
| `Db` | SQLite: `kv` (istantanea sync, lease, impostazioni), `outbox`, `op_errors`, `fiscal_journal` |
| `SecureStore` | credenziale cifrata AES-GCM con chiave Android Keystore |
| `Api` | client HTTP JSON (`Authorization: Bearer deviceId.credential`) |
| `Crypto` | PBKDF2-HMAC-SHA256 PIN, Ed25519, base64url |
| `LeaseVerifier` | verifica lease firmato + anti orologio indietro |
| `Outbox` | invio ordinato/idempotente delle operazioni (logica pura, testata) |
| `Overlap` | controllo sovrapposizioni per collaboratore |
| `AxonProtocol` | comandi Axon (stato, reparto, totalizzatore, vendita, pagamento, riscontro numero) |
| `AxonHttpWire` | Axon Dado RT G100 via HTTP su rete locale (socket singolo, nessun reinvio) |
| `Dcr13Wire` | Axon DCR13/C80: Fiscal Core Android (`com.apesse.d1.fiscal_core`) via Messenger |
| `FiscalJournal` | registro durevole delle emissioni, blocco su esiti incerti, verifica manuale |

## Funzioni

- **Attivazione**: codice dalla dashboard + nome postazione (URL server in "Avanzate").
  `deviceId` e credenziale vengono generati e salvati (credenziale cifrata) prima della richiesta,
  così un nuovo tentativo dopo un errore di rete è identico (idempotente). La chiave pubblica del lease
  viene fissata all'attivazione.
- **Operatori**: griglia dagli operatori sincronizzati, PIN verificato in locale (PBKDF2, funziona offline),
  permessi per azione (`agenda.view`, `agenda.edit`, `cassa.incassa`, `cassa.fiscale`, `clienti.view`);
  `admin` ha tutti i permessi. Il lease deve essere valido per accedere.
- **Sync**: ogni 60 s e a richiesta (tocco sull'indicatore). Ordine: invio outbox → `stato` (rinnovo lease)
  → `sync` (sostituisce la cache) → riapplicazione locale delle operazioni ancora in coda → nuovo invio outbox.
  `403 revoked` cancella i dati locali e torna all'attivazione.
- **Outbox**: ogni operazione ha un UUID; aggiornamento ottimistico locale; rimossa su `ok` o errore non
  ritentabile (mostrato all'operatore); mantenuta su errori di rete o `retry: true`.
- **Agenda**: vista giorno a colonne per collaboratore, blocchi colorati per stato, navigazione
  giorno/oggi/calendario, tocco su una colonna vuota per creare un appuntamento a quell'ora.
  Scheda appuntamento con chiamata cliente e azioni Conferma / Arrivato / Completa / Non presentato / Annulla.
- **Nuovo appuntamento**: collaboratore, servizio, ora a passi di 15 minuti, cliente esistente (ricerca nella cache)
  o nuovo; avviso di sovrapposizione.
- **Cassa**: Incassa (importo = residuo, Contanti/Carta/Bonifico/Altro) → `payment.record`; scontrino opzionale
  (solo contanti/carta, permesso `cassa.fiscale`) → `fiscal.receipt` con l'esito. Lista Sospesi.
- **Fiscale**: modello/indirizzo dalla dashboard, impostazioni locali (totalizzatori contanti/carta, reparto),
  Test connessione (solo lettura stato `X/`), registro scontrini con verifica manuale degli esiti incerti.
- **Clienti**: ricerca, scheda con punti e prossimi appuntamenti; online storico completo, pagamenti e premi (`GET /clienti/{id}`);
  modifica (`clienti.edit`), unione duplicati (invio immediato, accodata se offline), riscatto premio (`cassa.incassa`).

### Novità v2 (0.2.0)

- **Navigazione**: barra laterale (tablet 168 dp) con le sole sezioni consentite: Oggi, Agenda (`agenda.view`), Sospesi
  (`cassa.incassa`), Clienti (`clienti.view`), Staff, Servizi (admin), Magazzino (`magazzino`), Report (`report.view`),
  Chiusura (`chiusure`), Fiscale. Barra superiore invariata (attività, operatore, stato sync, Blocca). Cambio operatore o
  permessi = ridisegno.
- **Modifiche ottimistiche** (`LocalApply`): ogni operazione aggiorna subito la cache e resta in outbox; la sync successiva
  è la verità. `version` locale non viene mai incrementata: `expectedVersion` è inviata solo se l'appuntamento non ha modifiche
  in coda (`local`), così un conflitto reale produce "L'appuntamento è stato modificato..." mostrato come
  "Dati cambiati su un'altra postazione". Dopo un rifiuto definitivo l'app risincronizza subito.
- **Operazioni con esito immediato** (`Engine.submitBlocking`): svuota prima la coda (ordine preservato), poi invia una
  singola operazione con id nuovo. Usato per assenze (conflitti → conferma → nuova operazione `force:true`) e unione clienti.
- **Totali**: prezzo + aggiuntivi + articoli, come il server.
- **Chiusura giornaliera**: gli incassi della postazione sono registrati localmente (`payments_log`, DB v2) al momento
  dell'accodamento.
- **Chiusura fiscale Z / lettura X (0.4.0, `FiscalClosing`)**, permesso `chiusure` (o admin):
  - Axon Dado (HTTP): come AlphaMenu, preflight `X/` (inattivo, nessun documento aperto) poi un solo pacchetto
    `x/7//////` (Z) o `x/1//////` (X). Numero periodo Z letto (best effort) da `GET /_io?cmd=0` → `ej.lastdoc.zno` prima dell'invio.
  - DCR13: come AlphaMenu nessun comando Z dall'app (si esegue dal programma Fiscal Core); "Registra chiusura Z eseguita"
    legge il contatore `i/` e registra la Z solo se è aumentato rispetto all'ultima registrata.
  - Intento salvato in `fiscal_closings` (DB v3) prima dell'invio; esito incerto mai reinviato, blocca nuove Z/X e nuovi
    scontrini finché "Verifica chiusura" (lettura stato/giornale + scelta Eseguita/Non eseguita). Seconda Z nello stesso giorno
    (anche da altra postazione, via sync `fiscal.closings`) solo con doppia conferma. Scontrini con esito incerto NON bloccano:
    avviso nel dialogo di conferma con riepilogo (totale, numero scontrini). La Z viene registrata sul server con `fiscal.closing`.

### Novità v3 (0.3.0)

Con la 0.3.0 tutte le funzioni della dashboard `/app` sono nell'app, tranne profilo, configurazione, inviti staff,
dispositivi/operatori e impostazioni del registratore (vedi `../docs/CONVERSIONE_APP.md`).

- **Fidelity** (admin, voce "Fidelity"): impostazioni punti, premi (sconto €/%, omaggio), promozioni a tempo, "Invia a tutti i clienti"
  (`promotion.send` immediato, l'esito arriva con la sync in `fidelity.broadcasts`).
- **Magazzino**: "Collegamenti" (articolo→servizio con quantità, categoria articoli→servizio/categoria servizi), "Usato in" per articolo,
  ultimi 50 movimenti.
- **Operatore collegato allo staff** (dashboard › Dispositivi, `operators[].staffId`): senza il permesso `agenda.all` l'operatore
  crea/modifica solo i propri appuntamenti e registra solo le proprie assenze (stessa regola applicata dal server); la sua colonna è
  la prima in agenda e nello Staff ("Le mie assenze e i miei orari"); "Oggi" mostra solo i suoi arrivi. Con `agenda.all` (predefinito
  per i nuovi operatori) nessuna limitazione.
- **Oggi**: link pubblico di prenotazione (`business.bookingUrl`) con QR, Condividi (intent di sistema) e Copia; conteggi clienti/collaboratori/servizi.
- **Agenda**: viste Giorno / Settimana / Mese (pulsante accanto a "Richieste"); "Sposta" offre anche "Proponi al cliente (email)"
  (`appointment.reschedule.propose`, l'appuntamento resta invariato finché il cliente non accetta).
- **Staff**: "Abilita categoria" (tutti i servizi attivi di una categoria) nei servizi del collaboratore.

### Limiti noti

- Vista settimana/mese: solo il periodo sincronizzato (da ieri a +30 giorni).
- `payments_log` conta anche incassi poi rifiutati dal server (es. importo oltre il residuo): il totale "salone" dal server fa fede.

## Portato da AlphaMenu (`ettorelg/native-app`, stesso titolare)

- `LeaseVerifier` / `Crypto.lease`: verifica Ed25519 con chiave fissata, legame dispositivo/negozio,
  scadenza, emissione non nel futuro; aggiunta protezione orologio riportato indietro (`clock_max` persistito).
  AlphaMenu usa EdDSA-Java; qui BouncyCastle (`Ed25519Signer`).
- `Crypto.pin`: PBKDF2WithHmacSHA256, 256 bit, iterazioni 100k–1M, confronto a tempo costante.
- `Axon` / `AxonSingleRequest` / `FiscalTender.axon`: pacchetti G100 (`X/`, `{/n/`, `:/n/`, `3/S/…`,
  `5/n/importo////PC|PE///`), controllo stato inattivo, verifica totalizzatore e reparto PRIMA della vendita,
  conferma numero documento +1, client HTTP a socket singolo senza retry.
- `Dcr13Core` / `Dcr13Platform` / `Dcr13Counters`: binding Messenger al Fiscal Core, un comando alla volta,
  timeout 30 s, contatore Z da `i/`, controllo "altra operazione in corso" prima dell'invio.
- `FiscalOperationJournal` / `Dcr13Journal`: intento persistito prima del primo comando di vendita;
  esito incerto o interrotto = blocco di nuove emissioni finché l'operatore non verifica sul registratore;
  mai reinvio automatico.

Esclusa tutta la logica ristorante (comande, coperti, reparti per prodotto, sconti, PDF/email documento
digitale, annulli, chiusure Z, stampanti non fiscali Kozen).

## Non verificato su hardware reale

- **Axon Dado RT (G100)** e **Axon DCR13/C80**: protocollo portato da AlphaMenu (collaudato lì) ma
  in questa app testato solo con un registratore simulato nei test JVM. Da collaudare: indici
  totalizzatori (default contanti 1, carta 2 — modificabili per postazione), reparto da `vatCode`,
  descrizione servizio a 30 caratteri, binding del Fiscal Core (flag 0 come AlphaMenu: il servizio deve
  essere già attivo).
- Keystore, SQLite e UI testati solo tramite build, non su dispositivo/emulatore.
- Nessuna chiusura giornaliera (permesso `chiusure` non ancora usato), nessuna stampante non fiscale.
