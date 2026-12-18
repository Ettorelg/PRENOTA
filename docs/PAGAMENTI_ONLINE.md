# Pagamenti online dei clienti (Stripe Connect)

I clienti possono pagare in anticipo l'intero servizio oppure lasciare un acconto con carta al momento della prenotazione. Il salone incassa direttamente sul proprio account Stripe; Alpha Prenota trattiene una commissione. Il modello è lo stesso di AlphaMenu (`docs/menu-stripe-connect.md`, `stripe_license_fees.py`, `stripe_split.py`, `menu_connect.py`).

Senza le variabili della piattaforma, o finché l'account del salone non è pronto, l'opzione di pagamento non compare e le prenotazioni funzionano come prima.

## Modello

- **Account del salone**: Accounts v2 con configurazione `merchant` e `card_payments` richiesto, dashboard Stripe **completa**, `fees_collector=stripe` e `losses_collector=stripe` (i costi Stripe e la responsabilità per i saldi negativi restano al salone, come in AlphaMenu). Onboarding ospitato da Stripe con Account Links v2: Alpha Prenota non raccoglie documenti. Il salone è "pronto" solo con `card_payments` e `stripe_balance.payouts` attivi e nello stesso ambiente (test/live) della chiave della piattaforma.
- **Addebito diretto**: Stripe Checkout creato sull'account del salone (header `Stripe-Account`) con `payment_intent_data.application_fee_amount`. Solo carta (`allowed_payment_method_types: ["card"]`), EUR.
- **Commissione**: il Superadmin imposta per salone una percentuale "di riferimento" in punti base (default 5%, minimo 1,5%) da `/admin` → scheda del salone → "Pagamenti online clienti". Le modifiche sono registrate in `business_commission_events` e valgono per i nuovi pagamenti. La trattenuta Alpha è `percentuale − 1,5%` (costo Stripe indicativo, come `stripe_split.py`), arrotondata al centesimo ROUND_HALF_UP; il prezzo per il cliente non cambia.
- **Regole del salone** (Impostazioni → Pagamenti online): nessuno / acconto obbligatorio / pagamento completo / il cliente sceglie; acconto fisso in euro o percentuale del prezzo; eccezione per singolo servizio; rimborso completo se il cliente annulla almeno N ore prima (default 24), altrimenti l'importo è trattenuto. Importi sotto 0,50 € non vengono richiesti online (minimo Stripe).

## Flusso di prenotazione

1. Il cliente sceglie servizio e orario sulla pagina pubblica `/s/<slug>` (anche dall'app/PWA cliente, che usa la stessa pagina) e vede "Paghi ora" e "Da saldare in salone".
2. L'appuntamento viene creato `BOOKED` con `online_payment_status=PENDING` e `online_hold_expires_at` (31 minuti): la disponibilità lo conta come qualsiasi appuntamento, quindi lo slot è bloccato.
3. Redirect a Stripe Checkout (scadenza 30 minuti). Email di conferma e notifica al team partono solo a pagamento confermato.
4. Conferma: webhook firmato `checkout.session.completed` oppure rilettura della sessione dalla pagina di ritorno `/s/<slug>/pagamento` (la pagina non conferma nulla da sola: rilegge Stripe lato server e usa lo stesso gestore). Vengono verificati account, importo, valuta, metadati e commissione del PaymentIntent. Idempotente: un secondo arrivo non registra un secondo incasso.
5. Il pagato è registrato come incasso con metodo `ONLINE` in `appointment_payments` e in `amount_paid`: il residuo "da saldare" è corretto ovunque (agenda, app staff, postazione, area cliente).
6. Abbandono: se il cliente torna indietro, o allo scadere dell'attesa (controllo ogni 5 minuti, webhook `checkout.session.expired`), la sessione viene fatta scadere su Stripe e l'appuntamento passa a `CANCELLED` con `online_payment_status=EXPIRED` (punti Fidelity restituiti). Un pagamento arrivato dopo il rilascio viene rimborsato per intero, senza riattivare la prenotazione.

Costante: `PAYMENT_HOLD_MINUTES` in `src/lib/online-payments/fees.ts`.

## Annullamenti e rimborsi

- Annullamento dal cliente (area clienti / link) o dal salone (dashboard, app staff, postazione): rimborso automatico secondo la politica del salone. Errori Stripe non bloccano l'annullamento: restano in `online_refund_error` e il titolare può rimborsare a mano.
- Rimborso manuale: scheda appuntamento (`/app/lavoro/appuntamenti/<id>`), solo titolare, importo libero fino al pagato online residuo.
- Rimborsi fatti dalla dashboard Stripe vengono registrati dal webhook `charge.refunded`.
- Sui rimborsi Stripe non restituisce la propria commissione (circa 1,5% + 0,25 €): resta a carico del salone. La commissione Alpha viene invece restituita.
- Prima di confermare l'annullamento il cliente vede l'importo che verrà rimborsato (o trattenuto), calcolato con la stessa funzione del rimborso reale (`policyRefundCents`, vedi `cancel-preview.ts`).
- In ogni caso Alpha restituisce la propria commissione **in proporzione** (`application_fees` refund con l'importo mancante rispetto al già restituito e chiave di idempotenza), come `record_refund` di AlphaMenu.

## In cassa (postazione 0.12.0, API v9)

La sincronizzazione espone `onlinePaymentStatus`, `onlinePaid` e `onlineToFiscalize` per appuntamento (vedi `docs/API_POSTAZIONE.md`). Allo scontrino il totale è l'intero servizio: la parte prepagata è registrata come **pagamento elettronico** (totalizzatore carta/POS, tipo `PE`) e il resto si incassa normalmente; se tutto è prepagato lo scontrino è interamente elettronico, senza nuovo incasso. La parte online viene inclusa una sola volta (server + registro fiscale locale della postazione).

> **Nota fiscale da verificare con il commercialista.** L'acconto/pagamento viene incassato online al momento della prenotazione; il documento commerciale (scontrino) viene emesso in salone al momento della prestazione per l'intero importo, con la quota prepagata indicata come pagamento elettronico. Va verificato: il momento di effettuazione dell'operazione ai fini IVA per l'acconto (art. 6 DPR 633/72), l'eventuale necessità di documentare l'acconto quando incassato, il trattamento degli acconti trattenuti per annullamento tardivo/mancata presentazione (non seguiti da prestazione e quindi senza scontrino in salone) e dei rimborsi successivi allo scontrino (reso/annullo sul registratore). Il codice non emette documenti fiscali online e non attiva calcoli IVA.

## Configurazione della piattaforma

Variabili d'ambiente (Railway, mai nel codice):

| Variabile | Uso |
| --- | --- |
| `STRIPE_SECRET_KEY` | Chiave della piattaforma (già usata per gli abbonamenti). `sk_test_`/`rk_test_` = ambiente di prova, `sk_live_`/`rk_live_` = reale. Per una chiave limitata servono: Accounts v2 e Account Links v2 (scrittura), Checkout Sessions (scrittura), Payment Intents e Charges (lettura), Refunds (scrittura), Application Fees (lettura e restituzione). |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | Segreto della destinazione eventi **degli account collegati** (distinta dal webhook abbonamenti `STRIPE_WEBHOOK_SECRET`). |
| `APP_URL` | Origine pubblica per i link di ritorno (default `BETTER_AUTH_URL`). |
| `ONLINE_PAYMENT_WORKER_DISABLED=1` | Facoltativa: disattiva il controllo periodico delle attese scadute. |

Nel Dashboard Stripe della piattaforma:

1. Attivare Connect come piattaforma SaaS (account con dashboard completa, costi Stripe a carico dei saloni).
2. Creare una destinazione eventi per **Connected accounts** verso `https://prenota.alphasystemsrl.it/api/stripe/connect/webhook` con gli eventi `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `account.application.deauthorized`. Il segreto va in `STRIPE_CONNECT_WEBHOOK_SECRET`.
3. Lo stato dell'account del salone viene riletto da Stripe all'apertura della pagina Pagamenti online (ogni 10 minuti o al ritorno dall'onboarding) e con "Aggiorna stato". A differenza di AlphaMenu non c'è (ancora) una destinazione separata per le notifiche Accounts v2 (`v2.core.account...`).

Il registro eventi è la tabella `stripe_events` condivisa con gli abbonamenti (idempotente, errori visibili in `/admin`).

## Prove

- Carte di test: `4242 4242 4242 4242` (riuscita), `4000 0025 0000 3155` (3-D Secure), `4000 0000 0000 9995` (rifiutata); qualsiasi data futura e CVC.
- Stripe CLI: `stripe listen --forward-connect-to localhost:3000/api/stripe/connect/webhook` (usa il segreto stampato come `STRIPE_CONNECT_WEBHOOK_SECRET`).
- Test automatici (Stripe simulato, nessun addebito): `ONLINE_PAYMENTS_DB_TEST=1 DATABASE_URL=... npx vitest run --no-file-parallelism src/lib/online-payments`; logica pura in `fees.test.ts`; postazione: `OnlinePrepaidReceiptTest` (Robolectric).

## Codice

- `src/lib/online-payments/` — `fees.ts` (logica pura), `schema.ts`, `settings.ts`, `connect.ts` (account e onboarding), `payments.ts` (checkout, conferma, rilascio, rimborsi), `webhook.ts`, `worker.ts`.
- `src/app/api/stripe/connect/webhook/route.ts`, `src/app/app/settings/pagamenti/`, `src/app/s/[slug]/pagamento/`.
