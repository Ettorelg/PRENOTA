# Postazione: esame UX e interventi (0.13.0)

## Flussi più usati (in ordine di frequenza stimata)
1. Vedere la giornata e **chi arriva adesso** (Oggi / Agenda).
2. **Cliente arrivato** → stato "Arrivato".
3. **Incassare** un appuntamento (anche prepagato/acconto online), scegliere il metodo, scontrino.
4. **Nuova prenotazione**: cliente (cerca o nuovo), servizi, collaboratore e ora.
5. Spostare / non presentato / dettagli (scheda appuntamento).
6. Cercare un cliente e il suo storico.
7. Chiusura Z a fine giornata.

## Problemi trovati (prima)
- **Oggi**: le cifre erano in alto, il prossimo cliente era una riga come le altre e per incassarlo o segnarlo arrivato servivano 2-3 tocchi (apri scheda → azione). "+ Appuntamento" era un pulsante medio fra due blocchi di tessere.
- **Cassa**: l'importo era l'unico dato grande; totale, già pagato online e residuo erano in una riga grigia piccola. Il metodo di pagamento era un gruppo di radio button piccoli (bersaglio ~24dp). Il pulsante finale diceva "Registra incasso" senza importo. Su telefono orizzontale (640-800dp) il pulsante finale era fuori schermo: bisognava scorrere.
- **Nuova prenotazione**: un unico modulo lungo con ordine poco naturale (collaboratore e ora prima del cliente), nessuna indicazione di avanzamento, pulsante "Salva" in fondo fuori schermo, risultati di ricerca cliente come testo semplice poco toccabile.
- **Colori di stato**: "Prenotato" giallo chiaro con testo bianco poco leggibile.
- Pulsanti standard alti 52dp; nessuna "azione principale" più grande delle altre.

## Cosa è cambiato (solo interfaccia, logica fiscale e API invariate)
- `Ui`: pulsanti standard 56dp; nuovo `big()` (64dp, 20sp grassetto) per l'azione principale; `choice()` per pulsanti a scelta; `step()` per intestazioni numerate; colori condivisi `OK` (verde incasso/completato), `INFO` (blu arrivato).
- `Labels.statusColor`: "Prenotato"/"In attesa" ambra scuro (contrasto leggibile con testo bianco).
- **Oggi** (`HomeScreen`): card **Prossimo cliente** in alto (ora grande, nome, servizio · collaboratore · "tra N min", avviso allergie, pagamento online) con **Arrivato** (blu), **Incassa X €** (verde) e Dettagli. "Arrivato" rispetta i permessi (`canEditFor`) e, se manca il consenso firmato, apre la scheda (che lo chiede) invece di cambiare stato. "Incassa" solo con `cassa.incassa`; se resta solo lo scontrino del prepagato mostra "Scontrino". Sotto: **+ Nuova prenotazione** grande, Agenda, Cerca cliente, Richieste/Attesa; poi le cifre del giorno e gli altri arrivi ("Dopo"). Stato vuoto esplicito.
- **Cassa** (`MainActivity.incassa`): riquadro riepilogo Totale / **Già pagato online** / **Da incassare** (grande); importo in grassetto 28sp; metodo con 4 pulsanti grandi (60dp) a griglia; pulsante verde **"Incassa X €"** che segue l'importo digitato ("Emetti scontrino" se 0 € con prepagato); Annulla/Incassa **sempre visibili in fondo** senza scorrere. Regole fiscali (scontrino solo contanti/carta, prepagato elettronico, conferma importo > residuo) invariate.
- **Nuova prenotazione**: passi numerati **1 Cliente → 2 Servizi → 3 Quando e con chi**, riga di avanzamento con spunte, risultati cliente come righe da 52dp, collaboratore e ora affiancati su tablet, **Salva appuntamento** fisso in fondo (64dp).
- Versione 0.13.0 (versionCode 19).

## Non fatto / da valutare
- **Vendita rapida senza appuntamento**: oggi non esiste un'operazione API per un incasso libero (esistono solo vendita pacchetti/gift card dalla scheda cliente). Aggiungerla richiede un'operazione server nuova: fuori dallo scopo "solo UI".
- Agenda, scheda appuntamento, clienti e chiusura Z: già con azione principale chiara (es. "Incassa" verde in cima alla scheda); toccati solo indirettamente (pulsanti 56dp, colori di stato).
- Non verificato su dispositivo reale né con registratore Axon reale: solo Robolectric (telefono verticale, 640/780/800dp orizzontale, tablet 1280x800).

Screenshot prima/dopo: `screenshots-postazione/before-*.png`, `screenshots-postazione/after-*.png`.
