# Alpha Prenota – Piano piattaforma (sul modello di AlphaMenu)

Stato: proposta da approvare. Riferimento: repository `Ettorelg/Ettorelg` (AlphaMenu).

## Principio (come AlphaMenu)

- **Online = solo dashboard del titolare**: configurazione (servizi, staff, orari, fidelity, listini), statistiche, licenze, dispositivi e permessi, report incassi. Niente operatività quotidiana.
- **App postazione = tutta l'operatività**: agenda, check-in, cassa e scontrini, sospesi, clienti/CRM, magazzino, chiusure, collegamento a stampanti e registratori telematici, funzionamento anche offline.
- **Prenotazione online** (al posto del menù online di AlphaMenu): i clienti prenotano dalla webapp del salone; le prenotazioni arrivano in tempo reale alla postazione.

## Le quattro componenti

| Componente | Per chi | Tecnologia | Stato |
|---|---|---|---|
| Dashboard online | Titolare | Next.js (`/app`) | ✅ da ampliare (dispositivi, cassa, fiscale) |
| App Staff (ex app titolare) | Operatori e titolare | Capacitor Android (`mobile/`) | ✅ 1.3.0 "Alpha Prenota Staff": il mio lavoro, stati appuntamento, note, clienti serviti, assenze, inviti/revoca accesso |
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

1. ✅ Webapp clienti PWA per salone + sessione lunga + accesso con codice email.
2. Dashboard "Dispositivi e permessi": codici attivazione, lease, operatori e PIN, stampanti/RT.
3. API postazione `/api/postazioni/*`: attivazione, sync incrementale, esiti fiscali.
4. App postazione Windows (core Java AlphaMenu) con agenda e cassa.
5. App postazione Android (stesso core) per tablet e registratori integrati.

## Migrazione delle pagine attuali di `/app`

| Pagina attuale | Destinazione |
|---|---|
| Agenda, Clienti, Sospesi, Magazzino (movimenti) | App postazione (online solo in lettura/report) |
| Servizi, Staff e turni, Fidelity, Profilo, Configurazione | Dashboard online |
| Statistiche | Dashboard online (dati sincronizzati dalle postazioni) |
| Nuovo: Dispositivi e permessi, Stampanti e RT, Operatori e PIN | Dashboard online |

## Dashboard titolare online (`/app`)

Dicembre 2026: `/app` è diventata una dashboard di configurazione e consultazione con sidebar a gruppi (drawer su mobile e nell'app Capacitor del titolare):

- **Panoramica**: Home con KPI (appuntamenti oggi, incasso oggi/mese, nuovi clienti del mese, postazioni attive e ultima sincronizzazione), link di prenotazione con copia e QR, avviso «Le operazioni quotidiane si fanno dall'app Postazione».
- **Attività**: Profilo e orari, Personale, Servizi, Prenotazione online (`/app/prenotazione-online`).
- **Clienti**: Clienti, Agenda (consultazione), Fidelity, Promozioni.
- **Report**: Statistiche, Scontrini fiscali (`/app/scontrini`, storico sincronizzato), Incassi e sospesi, Magazzino.
- **Dispositivi**: Postazioni, Registratore fiscale. **Account**: funzioni e accesso.

Agenda, incassi/sospesi e movimenti di magazzino sono online **in sola lettura** (UI di modifica nascosta, server action invariate); configurazione (servizi, staff, orari, fidelity, promozioni, catalogo magazzino, dispositivi, fiscale, account) resta modificabile.
