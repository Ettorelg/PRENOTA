# Alpha Prenota – App gestionale (iOS / Android)

Approccio **ibrido**: l'app nativa (Capacitor, cartella `mobile/`) carica il gestionale
`https://prenota.alphasystemsrl.it/app`; le schermate più usate verranno poi riscritte in nativo.
Destinatari: **solo titolare e staff**. I clienti continuano a prenotare dal sito (`/s/[slug]`).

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
2. **Fase 2 – Login social e push native**: Google/Apple in WebView vengono bloccati da Google → usare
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
