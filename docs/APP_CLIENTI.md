# App per i clienti

Due modi, complementari, per dare ai clienti "l'app" del salone.

## 1. Webapp installabile per ogni salone (PWA)

- Pagina `/s/<slug>`: manifest dedicato `/s/<slug>/manifest.webmanifest` con `id` e `scope` = `/s/<slug>` →
  ogni salone si installa come **app separata** (nome e icona del salone, colore della categoria).
- Icone PNG generate al volo: `/s/<slug>/icon/{192|512|maskable|apple}` dal logo del salone (PNG/JPEG caricato
  in «Profilo»); senza logo, monogramma con il colore della categoria.
- Invito all'installazione sulla pagina del salone: Android/Chrome usa il prompt del browser, iPhone mostra la guida
  **Condividi → Aggiungi alla schermata Home** (in Chrome/Firefox per iOS invita ad aprire Safari). Con `?install=1`
  (link del QR della locandina) la guida si apre subito. Chiuso, non riappare su quel dispositivo.
- Dopo l'installazione (app aperta in modalità standalone) propone di attivare le notifiche: su iPhone funzionano
  solo dalla webapp installata (iOS 16.4+).
- Dashboard → **Prenotazione online**: locandina stampabile A4/A5 «Scarica la nostra app» (`/app/prenotazione-online/poster`)
  con QR e istruzioni per webapp e app Android, e l'opzione **Visibile nella ricerca dell'app Alpha Prenota**.

## 2. App Android "Alpha Prenota" (unica per tutti i saloni)

Progetto Capacitor in `mobile-clienti/` — package `it.alphasystemsrl.prenota.clienti`, versione 1.0.0 (versionCode 1).
Carica `https://prenota.alphasystemsrl.it/clienti` con schede **Saloni · Prenotazioni · Wallet · Profilo**
(la barra compare anche sopra le pagine `/s/<slug>` e `/account` dentro l'app).

- **Saloni**: salvati sul telefono + quelli dove il cliente ha già una scheda. Aggiunta con:
  - QR del salone (scanner Google Play Services via `@capacitor-mlkit/barcode-scanning`, nessun permesso fotocamera);
  - link del salone: App Link verificati `https://prenota.alphasystemsrl.it/s/*` (servono `/.well-known/assetlinks.json`)
    e schema `it.alphasystemsrl.prenota.clienti://s/<slug>`; oppure incollando il link;
  - ricerca per nome/città (`GET /api/clienti/saloni?q=`): solo saloni con licenza attiva e «visibili nella ricerca».
- **Prenotazioni / Wallet**: `GET /api/clienti/riepilogo` (e pagine `/clienti/prenotazioni`, `/clienti/wallet`):
  appuntamenti, punti Fidelity, gift card/prepagate e pacchetti di tutti i saloni, solo dell'utente collegato.
- **Accesso**: codice via email (come l'area clienti) o Google nel browser di sistema con ritorno a
  `it.alphasystemsrl.prenota.clienti://auth` (token monouso). Sessione di 400 giorni.
- **Notifiche**: i token FCM sono salvati in `native_push_tokens` con `app='clienti'`. Le notifiche ai clienti
  (conferme, promemoria, lista d'attesa) vanno all'app Clienti e al web push; quelle al team solo all'app Staff.
- **Aggiornamenti**: fuori dal Play Store l'app usa lo stesso updater di Postazione/Staff
  (`/api/app-updates/clienti`); se installata da Google Play l'updater interno è disattivato.

### Build

```bash
cd mobile-clienti && npm install && npx cap sync android
python3 ../scripts/generate-clienti-assets.py      # icone, splash, grafiche Store (già generate)
cd android && ./gradlew testReleaseUnitTest assembleRelease bundleRelease
node scripts/publish-apk.mjs clienti release/alpha-prenota-clienti-1.0.0.apk --notes "…"
```

Firma con lo stesso keystore upload (`release/alpha-prenota-upload.jks`, `mobile-clienti/android/keystore.properties`
non è in git: copiarlo da `mobile/android/`).

### Da fare a cura del titolare del progetto

1. **Firebase (notifiche push)** — il `google-services.json` attuale (progetto `prenota-1c640`) contiene solo
   `it.alphasystemsrl.prenota`. Firebase console → Impostazioni progetto → *Aggiungi app* → Android →
   package `it.alphasystemsrl.prenota.clienti` (SHA-1/SHA-256 facoltativi) → scaricare il nuovo `google-services.json`
   e copiarlo in `mobile-clienti/android/app/` (lo stesso file vale anche per l'app Staff). Ricompilare.
   Senza questo passaggio l'app funziona ma nasconde le notifiche native (il server usa la stessa
   `FIREBASE_SERVICE_ACCOUNT` del progetto, niente da cambiare su Railway).
2. **Google Play Console** — creare l'app «Alpha Prenota», caricare `release/alpha-prenota-clienti-1.0.0.aab`.
   Con *Play App Signing* Google rifirma l'app: copiare l'impronta SHA-256 della **chiave di firma dell'app**
   (Play Console → Test e rilascio → Integrità app) nella variabile Railway `ANDROID_APP_SIGNING_SHA256`
   (più valori separati da virgola) così `assetlinks.json` la include e gli App Link restano verificati.
3. Scheda dello Store: testi qui sotto, icona `mobile-clienti/store/icon-512.png`, grafica
   `mobile-clienti/store/feature-graphic-1024x500.png`, screenshot `mobile-clienti/store/screenshots/`.

### Scheda Google Play (italiano)

- **Nome**: Alpha Prenota
- **Descrizione breve** (≤80): `Prenota dai tuoi saloni preferiti, ricevi promemoria e accumula punti.`
- **Descrizione completa**:

> Alpha Prenota riunisce in un'unica app tutti i saloni e i centri che usano Alpha Prenota: parrucchieri,
> barbieri, estetiste, centri unghie, ciglia, massaggi e SPA, tatuatori.
>
> • Aggiungi il tuo salone scansionando il QR in negozio, aprendo il suo link o cercandolo per nome e città.
> • Prenota in pochi tocchi: servizio, operatore, giorno e orario disponibili in tempo reale.
> • Ricevi la conferma e i promemoria degli appuntamenti con le notifiche.
> • Sposta o annulla un appuntamento quando il salone lo consente.
> • Mettiti in lista d'attesa e ricevi un avviso quando si libera un posto.
> • Consulta in un'unica schermata punti Fidelity, gift card, prepagate e pacchetti a sedute di tutti i tuoi saloni.
> • Accedi con un codice via email o con Google, senza password.
>
> L'app è gratuita per i clienti. I saloni gestiscono servizi, orari e promozioni con il gestionale Alpha Prenota.

- **Categoria**: Lifestyle (o Bellezza) · **Contatto**: email del supporto Alpha System S.r.l.
- **Norme sulla privacy**: https://prenota.alphasystemsrl.it/privacy

### Sicurezza dei dati (Data safety) — note per il modulo

- Dati raccolti: nome, email, numero di telefono (facoltativo), appuntamenti/cronologia prenotazioni,
  ID dispositivo per le notifiche (token FCM). Nessuna posizione, nessun contatto, nessuna foto: la fotocamera è
  usata dallo scanner Google solo per leggere il QR e l'immagine non viene salvata né inviata.
- Finalità: funzionalità dell'app e gestione dell'account; comunicazioni (promemoria). Nessuna pubblicità,
  nessuna condivisione con terzi a fini di marketing; i dati della prenotazione sono condivisi con il salone scelto.
- Dati cifrati in transito (HTTPS). L'utente può chiedere la cancellazione dell'account (indicare la procedura
  della privacy policy).

### Limiti noti

- Non provata su un dispositivo fisico: verificare scanner QR, App Link (`adb shell pm get-app-links
  it.alphasystemsrl.prenota.clienti`), login Google e notifiche dopo aver aggiunto l'app su Firebase.
- Solo ABI ARM (arm64-v8a, armeabi-v7a): niente emulatori x86 per la build di release.
- iOS: solo webapp installabile (nessuna app nativa clienti per iPhone).
