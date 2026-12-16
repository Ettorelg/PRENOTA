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
./gradlew testDebugUnitTest      # test JVM
```

Progetto Gradle standard: AGP 8.7.2, Gradle 8.14.3 (wrapper), Java 8 sorgente, minSdk 28,
targetSdk 35, `applicationId it.alphasystemsrl.prenota.postazione`. Nessun Kotlin, Compose o
WebView: viste Android native costruite da codice, come AlphaMenu. Unica dipendenza:
BouncyCastle `bcprov-jdk18on` (licenza MIT) per Ed25519 su Android 9.

## Struttura (`app/src/main/java/it/alphaprenota/postazione`)

| File | Ruolo |
|---|---|
| `MainActivity` | UI: attivazione, scelta operatore + PIN, schede Agenda / Sospesi / Clienti / Cassa-Fiscale, blocco automatico dopo 5 minuti |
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
- **Clienti**: ricerca, scheda con punti e prossimi appuntamenti.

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
