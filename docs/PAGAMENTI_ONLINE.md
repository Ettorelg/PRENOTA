# Pagamenti online dei clienti (Stripe Connect)

I clienti possono pagare in anticipo l'intero servizio oppure lasciare un acconto con carta al momento della prenotazione. Il salone incassa direttamente sul proprio account Stripe; Alpha Prenota trattiene una commissione. Il modello è lo stesso di AlphaMenu (`docs/menu-stripe-connect.md`, `stripe_license_fees.py`, `stripe_split.py`, `menu_connect.py`).

Senza le variabili della piattaforma, o finché l'account del salone non è pronto, l'opzione di pagamento non compare e le prenotazioni funzionano come prima.

## Modello

- **Account del salone**: Accounts v2 con configurazione `merchant` e `card_payments` richiesto, dashboard Stripe **completa**, `fees_collector=stripe` e `losses_collector=stripe` (i costi Stripe e la responsabilità per i saldi negativi restano al salone, come in AlphaMenu). Onboarding ospitato da Stripe con Account Links v2: Alpha Prenota non raccoglie documenti. Il salone è "pronto" solo con `card_payments` e `stripe_balance.payouts` attivi e nello stesso ambiente (test/live) della chiave della piattaforma.
- **Addebito diretto**: Stripe Checkout creato sull'account del salone (header `Stripe-Account`) con `payment_intent_data.application_fee_amount`. Solo carta (`allowed_payment_method_types: ["card"]`), EUR.
- **Commissione**: il Superadmin imposta per salone una percentuale "di riferimento" in punti base (default 3,5% = quota Alpha 2%, deciso il 2026-12-20; minimo 1,5%; i saloni ancora al vecchio default 5% mai modificato vengono portati a 3,5% con evento registrato) da `/admin` → scheda del salone → "Pagamenti online clienti". Le modifiche sono registrate in `business_commission_events` e valgono per i nuovi pagamenti. La trattenuta Alpha è `percentuale − 1,5%` (costo Stripe indicativo, come `stripe_split.py`), arrotondata al centesimo ROUND_HALF_UP; il prezzo per il cliente non cambia.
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

## Trattamento fiscale (decisione del commercialista, 2026-12-19)

Sostituisce la nota "da verificare" delle versioni precedenti. Postazione 0.14.1, API v12 (`docs/API_POSTAZIONE.md`).

1. **Il pagamento online è un acconto** (o il pagamento completo della prestazione).
2. **Lo scontrino (documento commerciale) per l'importo pagato online si emette alla prima occasione dopo il pagamento**: dopo ogni sincronizzazione la postazione emette da sola, per ogni pagamento online confermato e non ancora documentato, uno scontrino con importo = pagato online (al netto di eventuali rimborsi), pagamento **elettronico** (totalizzatore carta/POS, `PE`), descrizione "Acconto <data> <servizio>" o "Pagamento <data> <servizio>" se copre tutto il servizio. Vale anche per appuntamenti futuri, annullati con acconto trattenuto o "non presentato".
   - *Exactly-once*: prima del primo comando al registratore la postazione prende in carico il pagamento sul server (`online.fiscal.claim`); una sola postazione può averlo in carico. La presa in carico **non scade da sola** (un'emissione interrotta non deve permettere a un'altra postazione di ripeterla): si chiude con l'esito (`fiscal.receipt` kind `ACCONTO`) o con "Rilascia" (solo operatore admin, dopo aver verificato sul registratore che nulla è stato emesso). Registro fiscale locale durevole come per gli altri scontrini: un esito **incerto** non si ripete mai, resta "da verificare" sul registratore e il server considera la parte online documentata.
   - Registratore spento, postazione offline o operatore senza permesso "Scontrini" (`cassa.fiscale`): l'emissione avviene alla prima sincronizzazione utile. In **Scontrini** c'è il riquadro "Acconti da scontrinare" con "Emetti ora" / "Emetti tutti"; in **Oggi** un avviso; la **Chiusura Z** lo segnala prima della chiusura.
3. **In cassa lo scontrino copre solo il resto** (servizio + aggiuntivi + prodotti − acconto già documentato), incassato normalmente. Se il servizio era tutto prepagato e documentato, nessun nuovo scontrino per il servizio (solo per eventuali prodotti aggiunti). **Ripiego**: se l'acconto non è ancora stato documentato al momento della cassa (es. registratore guasto fino ad allora) si emette come prima un unico scontrino per l'intero con la parte prepagata come pagamento elettronico, e la parte online risulta documentata (`online_fiscal_mode=CASSA`): non viene mai documentata due volte (anche qui con presa in carico, se il server è raggiungibile).
4. **Annullamento tardivo / mancata presentazione con acconto trattenuto**: lo scontrino dell'acconto (già emesso, o da emettere) resta valido; nient'altro.
5. **Rimborso** (annullamento con rimborso, rimborso manuale o dalla dashboard Stripe):
   - scontrino acconto **già emesso** → si apre un **annullo da fare** (riquadro rosso in Scontrini): con Axon Dado e riferimento noto "Emetti annullo sul registratore" (annullo con riferimento automatico); con DCR13, scontrini di un'altra postazione o numero non noto: istruzioni (numero, data, importo) e "Annullo fatto sul registratore". Annullo e rimborso sono **disaccoppiati**: il rimborso Stripe parte comunque, l'annullo resta in lista finché non viene fatto;
   - scontrino **non ancora emesso** → solo il rimborso Stripe; l'acconto esce da "Acconti da scontrinare" (o scende al netto);
   - **rimborso parziale** dopo lo scontrino: si annulla lo scontrino dell'acconto e, ad annullo fatto, l'importo trattenuto torna tra gli acconti da scontrinare e viene riemesso;
   - rimborso arrivato mentre lo scontrino acconto era in emissione: se lo scontrino supera il netto, l'annullo da fare si apre subito;
   - scontrino del ripiego in cassa (modalità `CASSA`, comprende anche il servizio): il reso/annullo resta manuale come prima.
6. **Report / Z**: lo scontrino acconto è uno scontrino del giorno in cui viene emesso, sul pagamento elettronico (nella Chiusura della postazione: "di cui acconti online"). Il report del server conta gli incassi (`appointment_payments`): il pagamento online compare una sola volta, con metodo **Online**, nel giorno del pagamento; il saldo in cassa nel giorno del servizio. Gli scontrini (`fiscal_receipts`) sono un registro separato degli esiti e non si sommano agli incassi: nessun doppio conteggio.

Campi tecnici su `appointments`: `online_fiscalized_at`, `online_fiscal_mode` (`ACCONTO`|`CASSA`), `online_fiscal_doc`, `online_fiscal_doc_date`, `online_fiscal_cents`, `online_fiscal_outcome`, `online_fiscal_claim_device`, `online_fiscal_claimed_at`, `online_void_needed_at`, `online_void_doc`, `online_void_doc_date`, `online_void_cents`, `online_void_done_at` (codice: `src/lib/online-payments/fiscal.ts`).

> Non verificato su un registratore reale: emissione dell'acconto (solo pagamento elettronico, senza incasso), annullo con riferimento e riemissione sono provati con un Dado simulato. Il codice non emette documenti fiscali dal server e non attiva calcoli IVA.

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
- Test automatici (Stripe simulato, nessun addebito): `ONLINE_PAYMENTS_DB_TEST=1 DATABASE_URL=... npx vitest run --no-file-parallelism src/lib/online-payments`; logica pura in `fees.test.ts`; postazione: `OnlinePrepaidReceiptTest`, `OnlineAccontoTest` (Robolectric).

## Codice

- `src/lib/online-payments/` — `fees.ts` (logica pura), `fiscal.ts` (scontrino acconto, presa in carico, annulli da fare), `schema.ts`, `settings.ts`, `connect.ts` (account e onboarding), `payments.ts` (checkout, conferma, rilascio, rimborsi), `webhook.ts`, `worker.ts`.
- `src/app/api/stripe/connect/webhook/route.ts`, `src/app/app/settings/pagamenti/`, `src/app/s/[slug]/pagamento/`.
