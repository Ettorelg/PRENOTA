import type { BusinessModule } from "@/lib/business-settings";

/**
 * Contenuti della pagina pubblica di presentazione ("/").
 *
 * AGGIORNARE QUESTO FILE ogni volta che una funzione viene rilasciata (o rimossa):
 * la landing elenca solo ciò che il software fa davvero oggi. `modules` indica i codici
 * modulo dei piani (OPTIONAL_MODULES in src/lib/business-settings.ts) a cui la funzione è
 * legata: un test (landing.test.ts) fallisce se un codice non esiste nel catalogo moduli.
 * I prezzi NON stanno qui: arrivano dal database (piani in vendita, tabella billing_plans).
 */

export type LandingFeature = { title: string; text: string; modules?: BusinessModule[] };
export type LandingFeatureGroup = { id: string; kicker: string; title: string; features: LandingFeature[] };

export const FEATURE_GROUPS: LandingFeatureGroup[] = [
  {
    id: "prenotazioni", kicker: "Clienti", title: "Prenotazioni online e app clienti",
    features: [
      { title: "Pagina di prenotazione 24/7", text: "Il cliente sceglie servizio, professionista e orario libero dal link del salone o dal QR in vetrina." },
      { title: "App clienti senza password", text: "Accesso con codice via email o Google, prenotazioni, spostamenti e disdette dal telefono. Installabile come app." },
      { title: "Promemoria automatici", text: "Promemoria e conferme via email, notifiche push e WhatsApp: meno appuntamenti dimenticati." },
      { title: "Lista d’attesa e richieste di spostamento", text: "Se un posto si libera il cliente viene avvisato; le richieste di cambio orario arrivano già pronte da approvare." },
    ],
  },
  {
    id: "agenda", kicker: "Organizzazione", title: "Agenda, staff e dashboard",
    features: [
      { title: "Agenda condivisa", text: "Vista giorno, settimana e mese per tutto il team, con stati appuntamento e incasso previsto." },
      { title: "Staff e turni", text: "Orari, assenze e servizi abilitati per ogni collaboratore, con app staff dedicata.", modules: ["STAFF"] },
      { title: "Listino flessibile", text: "Durate, prezzi per taglia o variante, servizi aggiuntivi e configurazione guidata per categoria." },
      { title: "Dashboard online per il titolare", text: "Da browser, ovunque tu sia: agenda, scontrini, incassi, magazzino e impostazioni di ogni postazione." },
    ],
  },
  {
    id: "cassa", kicker: "Negozio", title: "Postazione Android, cassa e fisco",
    features: [
      { title: "Postazione Android", text: "Su tablet o PC Android il banco lavora tutto: check-in, nuovi appuntamenti, incassi e vendite." },
      { title: "Registratore telematico Axon integrato", text: "Scontrini, annulli e chiusura Z inviati direttamente al registratore Axon dalla postazione." },
      { title: "Magazzino e vendita al banco", text: "Prodotti, scorte e vendita di articoli insieme ai servizi, nello stesso scontrino.", modules: ["INVENTORY"] },
      { title: "Incassi e sospesi", text: "Pagamenti parziali, sospesi da saldare e riepilogo incassi sempre allineati.", modules: ["PAYMENTS"] },
    ],
  },
  {
    id: "pagamenti", kicker: "Online", title: "Pagamenti online",
    features: [
      { title: "Acconti con carta", text: "Chiedi un acconto o il pagamento completo al momento della prenotazione online, tramite Stripe.", modules: ["PAYMENTS"] },
      { title: "Rimborsi automatici", text: "Se l’appuntamento viene annullato nei tempi previsti, il rimborso parte da solo.", modules: ["PAYMENTS"] },
    ],
  },
  {
    id: "fidelizzazione", kicker: "Relazione", title: "Fidelity, CRM e schede tecniche",
    features: [
      { title: "Fidelity, pacchetti e buoni", text: "Punti, promozioni, pacchetti di sedute e buoni regalo per far tornare i clienti.", modules: ["FIDELITY"] },
      { title: "Schede cliente e schede tecniche", text: "Storico visite, note, consensi firmati e schede tecniche per colore, trattamenti e lavorazioni." },
      { title: "Statistiche", text: "Incassi, scontrino medio, clienti ricorrenti e servizi più richiesti.", modules: ["STATISTICS"] },
    ],
  },
  {
    id: "animali", kicker: "Toelettatura e pensione", title: "Pensato anche per gli animali",
    features: [
      { title: "Schede animali", text: "Specie, razza, taglia, note di salute e richiami collegati al proprietario." },
      { title: "Prezzi per taglia e pensione", text: "Listino per taglia e gestione dei soggiorni in pensione, con prenotazione online." },
    ],
  },
];

export const AUDIENCES = ["Parrucchieri", "Barbieri", "Centri estetici", "Nail e lash", "Toelettature", "Pensioni per animali"];

export const STEPS = [
  { title: "Crea l’account", text: "Registrati come titolare e inserisci il nome della tua attività: la prova parte subito, senza carta." },
  { title: "Configura in pochi minuti", text: "Scegli la categoria: servizi, orari e funzioni vengono proposti già pronti, da ritoccare." },
  { title: "Condividi il link", text: "Pubblica il link di prenotazione, stampa la locandina con il QR e collega la postazione Android." },
];

/**
 * "Perché Alpha Prenota": punti di forza e confronto con il mercato.
 * Solo funzioni già implementate. Da arricchire con la ricerca di mercato (campo `comparison`).
 */
export type Strength = { title: string; text: string; comparison?: string };
export const STRENGTHS: Strength[] = [
  { title: "Prenotazione, pagamento e scontrino in un unico sistema", text: "La postazione Android è collegata al registratore telematico Axon: scontrini, chiusura Z e annulli senza ribattere nulla." },
  { title: "Zero commissioni sui tuoi clienti", text: "I clienti sono tuoi: nessuna percentuale sulle prenotazioni né sui nuovi clienti, nessun marketplace che li porta altrove. Solo sugli incassi online, se li attivi, costo della transazione + 2%." },
  { title: "Acconti online a norma", text: "Acconti con carta gestiti secondo le regole fiscali italiane, con rimborsi automatici in caso di annullamento." },
  { title: "Un’app con il tuo nome", text: "I tuoi clienti installano l’app del tuo salone e accedono senza password, con un codice via email o Google." },
  { title: "Verticale animali", text: "Schede animali, prezzi per taglia e calendario della pensione: pensato per toelettature e pensioni." },
];

export const FAQS = [
  { q: "Ci sono commissioni sulle prenotazioni?", a: "No. Nessuna percentuale sulle prenotazioni né sui clienti che ti trovano online. Solo se attivi i pagamenti online, sugli importi incassati online c’è il costo della transazione Stripe più il 2% di Alpha Prenota, a carico del salone: il cliente paga solo il servizio." },
  { q: "Quali registratori di cassa sono compatibili?", a: "La postazione Android si collega ai registratori telematici Axon (ad esempio Dado e DCR13) per scontrini, annulli e chiusura Z. Se hai un altro modello contattaci prima di attivare un piano." },
  { q: "Che dispositivo serve per la postazione?", a: "Un tablet o un PC Android. La dashboard del titolare e l’app clienti funzionano da qualsiasi browser, anche su iPhone." },
  { q: "La prova gratuita richiede la carta di credito?", a: "No. La prova dura 14 giorni con tutte le funzioni e non richiede alcun metodo di pagamento." },
  { q: "Posso disdire quando voglio?", a: "Sì. L’abbonamento si gestisce dall’area Abbonamento e si può disdire in ogni momento: resta attivo fino alla fine del periodo pagato." },
  { q: "Dove sono i dati e chi li vede?", a: "I dati della tua attività e dei tuoi clienti sono tuoi: li trattiamo solo per erogare il servizio, come descritto nell’informativa privacy. I pagamenti con carta passano da Stripe, non dai nostri server." },
  { q: "Posso abbonarmi subito senza prova?", a: "Sì: scegli un piano e clicca “Abbonati”. Dopo la registrazione inserisci i dati di fatturazione e completi il pagamento su Stripe." },
];
