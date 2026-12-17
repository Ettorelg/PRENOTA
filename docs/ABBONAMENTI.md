# Abbonamenti dei saloni (Stripe)

Alpha Prenota vende la licenza ai saloni con abbonamenti Stripe (mensili o annuali).
Questa guida spiega cosa configurare in Stripe e su Railway. **Nessuna chiave va mai scritta nel repository.**

## Come funziona

| Stato abbonamento | Licenza | Note |
| --- | --- | --- |
| `trialing` (prova) | attiva | Ogni nuovo salone parte con una prova gratuita senza carta (`BILLING_TRIAL_DAYS`, predefinito 14). Se si abbona durante la prova, i giorni rimasti proseguono su Stripe. |
| `active` | attiva | |
| `past_due` | attiva per il **periodo di grazia** (`BILLING_GRACE_DAYS`, predefinito 7), con avviso nella dashboard | Poi sospesa. |
| `canceled`, `unpaid`, `incomplete`, `incomplete_expired`, `paused`, prova scaduta | sospesa | Si usa la sospensione esistente (`/sospesa`, prenotazioni online, app Staff e postazioni bloccate). Il titolare può sempre aprire **Abbonamento** per riattivare. |
| `comped` (omaggio) | attiva | Concessa dal super-admin. |
| `legacy` | attiva | Tutti i saloni esistenti al momento del rilascio: **nessun salone esistente viene sospeso**. Le sospensioni manuali già presenti restano. |

- La sospensione manuale del super-admin (**Disattiva licenza**) prevale su tutto.
- Un worker ogni 30 minuti invia l'avviso di fine prova (3 giorni prima) e sospende prove e periodi di grazia scaduti (questi casi non generano eventi Stripe). Lo stato viene ricalcolato anche a ogni accesso alla dashboard.
- Email (Resend: `RESEND_API_KEY`, `RESEND_FROM_EMAIL`) e notifiche push ai titolari: prova in scadenza, pagamento non riuscito, sospensione.

### Piani e limiti

I piani si gestiscono in **/admin/plans** (solo super-admin): nome, prezzi indicativi (IVA esclusa), Stripe Price ID mensile/annuale, massimo postazioni attive, massimo staff, moduli inclusi (Staff, Pagamenti sospesi, Fidelity, Statistiche, Magazzino), promemoria WhatsApp, giorni di prova indicati.

I limiti valgono solo per i saloni con un piano associato (tramite Stripe o assegnato a mano dalla scheda licenza). Prova senza piano, omaggio e legacy non hanno limiti.
Controlli lato server, con messaggi in italiano: attivazione postazioni, creazione staff (dashboard e postazione), attivazione moduli e promemoria WhatsApp (dashboard e postazione). Al cambio piano i moduli non inclusi vengono disattivati (i dati restano).

## 1. Stripe Dashboard

Lavora prima in **modalità test**, poi ripeti in modalità live.

1. **Prodotti e prezzi** (Catalogo prodotti → Aggiungi prodotto): un prodotto per piano (es. "Alpha Prenota Base", "Alpha Prenota Pro") con due prezzi ricorrenti: mensile e annuale, in EUR. Se usi Stripe Tax scegli il comportamento fiscale "IVA esclusa" (exclusive). Copia gli ID `price_…`.
2. In **/admin/plans** crea i piani e incolla gli ID prezzo. Il webhook riconosce il piano dal Price ID.
3. **Webhook** (Sviluppatori → Webhook → Aggiungi endpoint):
   - URL: `https://prenota.alphasystemsrl.it/api/stripe/webhook`
   - Eventi: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`
   - Copia il **Signing secret** (`whsec_…`).
4. **Customer Portal** (Impostazioni → Billing → Customer portal): attiva aggiornamento metodo di pagamento, cronologia fatture, annullamento abbonamento (consigliato "alla fine del periodo"), aggiornamento dati di fatturazione e partita IVA; per il cambio piano aggiungi i prodotti/prezzi dei piani in "Cambi di abbonamento". Imposta i link a termini e privacy.
5. **Email ai clienti** (Impostazioni → Billing → Abbonamenti ed email): attiva i tentativi automatici (Smart Retries) e le email per pagamenti non riusciti, se le vuoi in aggiunta a quelle di Alpha Prenota. Lo stato `unpaid`/`canceled` dopo l'ultimo tentativo si sceglie lì.
6. **Stripe Tax** (opzionale): registra la partita IVA italiana in Stripe Tax, poi metti `STRIPE_AUTOMATIC_TAX=1`. Senza il flag Checkout non calcola l'IVA: in quel caso includila nel prezzo o gestiscila in fattura.

## 2. Variabili su Railway

| Variabile | Obbligatoria | Descrizione |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | sì per vendere | `sk_test_…` / `sk_live_…` (o una restricted key con accesso a Customers, Checkout Sessions, Subscriptions, Billing Portal). Senza, la pagina Abbonamento mostra "Pagamenti non configurati" e nulla si rompe. |
| `STRIPE_WEBHOOK_SECRET` | sì | `whsec_…` dell'endpoint sopra. Senza, il webhook risponde 503. |
| `STRIPE_AUTOMATIC_TAX` | no | `1` per attivare Stripe Tax in Checkout. |
| `BILLING_TRIAL_DAYS` | no | Giorni di prova dei nuovi saloni (predefinito 14). |
| `BILLING_GRACE_DAYS` | no | Giorni di grazia dopo un pagamento non riuscito (predefinito 7). |
| `BILLING_WORKER_DISABLED` | no | `1` per disattivare il controllo periodico. |
| `APP_URL` | consigliata | URL pubblico, usato per i ritorni da Checkout/Portal (predefinito `https://prenota.alphasystemsrl.it`). |

I Price ID non sono variabili d'ambiente: stanno nei piani (database), modificabili da /admin/plans.

## 3. Prova end-to-end (modalità test)

1. Con le chiavi test, registra un nuovo titolare → onboarding → la dashboard mostra la prova.
2. **Account → Abbonamento**: compila i dati di fatturazione, scegli un piano, paga con la carta `4242 4242 4242 4242`.
3. Verifica in Stripe → Webhook che gli eventi rispondano 200; la pagina mostra il piano attivo.
4. Carta che fallisce al rinnovo: `4000 0000 0000 0341`; con la Stripe CLI puoi simulare: `stripe trigger invoice.payment_failed`, oppure usare un Test Clock.
5. In locale: `stripe listen --forward-to localhost:3000/api/stripe/webhook` e usa il `whsec_` stampato dalla CLI.

## Fatturazione elettronica (SDI)

Stripe **non** invia fatture elettroniche allo SDI. Le fatture/ricevute Stripe sono documenti di cortesia.
Alpha Prenota raccoglie ragione sociale, partita IVA, codice fiscale, codice destinatario SDI e PEC (pagina Abbonamento) e li salva:
- nella tabella `business_subscriptions` (colonne `billing_*`, `vat_number`, `tax_code`, `sdi_code`, `pec`), visibili nella scheda licenza del super-admin;
- nel cliente Stripe (nome, indirizzo, partita IVA come `eu_vat`, e nei metadati `codice_fiscale`, `codice_sdi`, `pec`).

La fattura elettronica va emessa con il proprio gestionale/intermediario SDI a partire dagli eventi `invoice.paid`. Punto di aggancio previsto: il ramo `invoice.paid` in `src/lib/billing/webhook.ts` (oggi aggiorna solo lo stato); lì si può accodare l'emissione verso un provider SDI (es. Fatture in Cloud, Aruba, Openapi) quando verrà scelto.

## Acconti delle prenotazioni (futuro)

Il client Stripe (`src/lib/billing/stripe.ts`), il registro idempotente degli eventi (`stripe_events`) e l'endpoint webhook sono riutilizzabili per gli acconti online: basterà aggiungere i rami per `payment_intent.*`/`checkout.session.completed` in `mode: "payment"`. Stripe Connect non è attualmente necessario.

## Cosa non è stato provato

Tutto il flusso è coperto da test automatici con Stripe simulato (firma webhook con gli helper ufficiali di `stripe`, idempotenza, stati, limiti, migrazione). Il collegamento con un account Stripe reale (Checkout, Customer Portal, Stripe Tax) va verificato in modalità test seguendo il punto 3.
