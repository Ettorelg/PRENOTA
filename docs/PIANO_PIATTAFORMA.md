# Alpha Prenota – Piano piattaforma (sul modello di AlphaMenu)

Stato: proposta da approvare. Riferimento: repository `Ettorelg/Ettorelg` (AlphaMenu).

## Le quattro componenti

| Componente | Per chi | Tecnologia | Stato |
|---|---|---|---|
| Dashboard online | Titolare | Next.js (`/app`) | ✅ da ampliare (dispositivi, cassa, fiscale) |
| App titolare | Titolare | Capacitor Android (`mobile/`) | ✅ 1.2.0 con login Google e push |
| **App postazione** | Reception/cassa e operatori | Java nativo come "Alpha Menu Locale" (Windows Swing + Android) | 🆕 |
| Webapp clienti | Clienti finali | PWA per salone su `/s/[slug]` con sessione lunga | 🔶 da completare |

## App postazione (riuso da AlphaMenu `native-app/`)

- **Attivazione**: codice monouso (10 min) generato dalla dashboard; lease firmato Ed25519 valido anche offline; licenza a numero di postazioni.
- **Operatori**: nome + PIN (PBKDF2), permessi per area (agenda, cassa, clienti, magazzino, chiusure).
- **Offline**: SQLite cifrato locale, sync incrementale a sezioni ogni 60 s, outbox con ACK.
- **Più postazioni**: una principale ("Master") e secondarie in LAN cifrata AES-GCM, accoppiamento automatico via cloud.
- **Stampanti e registratori telematici** (codice Java riusabile):
  - Epson FP-81II RT / FP-90III RT (ePOS-Fiscal, `fpmate.cgi`)
  - Axon-Micrelec Dado RT/RT30 e DCR13/C80 integrato Android
  - Edit Smarty Evo
  - Stampanti non fiscali ESC/POS di rete (9100) e stampante integrata Kozen
  - Giornale operazioni fiscali: mai doppio scontrino su esito incerto
- **Funzioni**: agenda del giorno con check-in, chiusura appuntamento → scontrino (servizi + prodotti, scarico magazzino, punti Fidelity), acconti/sospesi, vendita al banco, annulli, chiusura giornaliera, ricevute di cortesia.
- **Aggiornamenti**: canale `latest.json` con SHA-256.

## Webapp clienti senza login ripetuto

- Manifest PWA **per salone** (`/s/[slug]/app.webmanifest`) con nome, icona e colore del salone.
- Sessione cliente lunga (90 giorni, rinnovata ad ogni uso) + accesso con **link magico** email/WhatsApp e Google.
- Area cliente: appuntamenti, sposta/annulla, saldo Fidelity, push promemoria.

## Fasi

1. Webapp clienti PWA per salone + sessione lunga + link magico.
2. Dashboard "Dispositivi e permessi": codici attivazione, lease, operatori e PIN, stampanti/RT.
3. API postazione `/api/postazioni/*`: attivazione, sync incrementale, esiti fiscali.
4. App postazione Windows (core Java AlphaMenu) con agenda e cassa.
5. App postazione Android (stesso core) per tablet e registratori integrati.
