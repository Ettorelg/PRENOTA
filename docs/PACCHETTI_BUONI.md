# Pacchetti, prepagate e gift card (API v6, app postazione 0.8.0)

## Cosa fa il sistema

| Strumento | Vendita | Utilizzo | Regole |
|---|---|---|---|
| **Pacchetto a sedute** (modello: servizio, n. sedute, prezzo, validità in giorni) | Postazione › Cliente › "Vendi pacchetto" (`package.sell`), incasso con contanti/carta/bonifico/altro | Incassa › "Seduta pacchetto" (`package.consume`): scala 1 seduta e registra un pagamento `PACKAGE` pari al prezzo del servizio principale | Solo per il servizio del pacchetto, entro la scadenza, una seduta per appuntamento. Si usa il pacchetto valido che scade prima. Aggiuntivi/articoli si incassano a parte. |
| **Gift card** (codice, saldo, scadenza facoltativa, anche senza cliente) | Cliente › "Gift card" (`giftcard.sell`) | Incassa › "Gift card / prepagata" (`giftcard.pay`) | Si paga **l'intero conto**: niente conto diviso, niente acconto nello stesso conto (se c'è già un incasso parziale la carta è rifiutata). Il saldo residuo resta sulla carta (uso parziale della carta). |
| **Prepagata** (come la gift card ma intestata a un cliente) | Cliente › "Prepagata" | come sopra | Utilizzabile solo per appuntamenti di quel cliente. |

Le operazioni su sedute e saldi sono inviate **online** (non in coda offline): una carta può essere usata da più postazioni e il
saldo vero è solo sul server (righe bloccate `FOR UPDATE`, saldo con vincolo `>= 0`, movimenti in `gift_card_movements`).

## Scelte fiscali (prudenti: da confermare con il commercialista)

Riferimenti: art. 6-bis e 6-ter DPR 633/72 (D.Lgs. 141/2018, recepimento direttiva UE 2016/1065 sui buoni).

- **Gift card e prepagata = buono multiuso** (non è noto in anticipo quale servizio verrà acquistato): la cessione del buono
  non è un'operazione rilevante ai fini IVA. **Alla vendita non si emette scontrino** (l'app rilascia il codice come documento non
  fiscale). Lo scontrino si emette **quando il buono viene speso** per il servizio.
  Limite attuale dell'app: il registratore Axon è pilotato solo con i totalizzatori contanti e carta verificati; il pagamento
  "buono / non riscosso" non è stato verificato su un registratore reale, quindi **l'app non emette in automatico** lo scontrino
  pagato con buono: dopo il pagamento mostra l'importo e chiede di emetterlo dal registratore con il pagamento previsto per i buoni.
  Nessun corrispettivo viene registrato due volte.
- **Pacchetto di sedute di un servizio determinato = buono monouso** (servizio e aliquota noti alla vendita): l'IVA è dovuta
  all'emissione, quindi **scontrino alla vendita** (predefinito; con contanti o carta l'app lo emette subito) e **nessuno
  scontrino all'uso** delle sedute (pagamento `PACKAGE`, non fiscale). L'impostazione è disattivabile in dashboard › Pacchetti e
  gift card se il commercialista indica un trattamento diverso; in quel caso lo scontrino resta a carico dell'operatore.
- Incassi `PACKAGE`, `GIFT_CARD`, `PREPAID` compaiono nel registro pagamenti ma non sono denaro incassato in quel momento
  (l'incasso reale è quello della vendita).

AlphaMenu (`ettorelg`) non gestisce buoni/gift card con Axon: ha solo il metodo "non riscosso" nei permessi e un "buono" nelle
statistiche cassa, nessuna logica riutilizzabile.
