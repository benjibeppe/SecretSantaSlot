# Secret Santa Slot

**Gioca su [www.pesji.com/secretsantaslot](https://www.pesji.com/secretsantaslot).**

Organizza lo scambio di regali tra amici e scopri il tuo destinatario giocando a una slot natalizia.

## Schermate

### Slot classica

[![Slot classica con tre rulli, simboli illustrati e pulsante Spin](docs/slot-classica.png)](docs/slot-classica.png)

### Slot Bonus

[![Slot Bonus con tre ritratti fittizi e cornice innevata](docs/slot-bonus.png)](docs/slot-bonus.png)

## Come si gioca

1. Crea una lista con almeno tre nomi diversi. Puoi aggiungere foto ritagliate, esclusioni, budget e data dello scambio. Se lasci vuota la scelta dei simboli, giochi con il pacchetto Classico.
2. Condividi il codice o il link d’invito. **Conserva per te il link di gestione**: permette di riservare un nome o generare un nuovo invito personale per recuperare una partita.
3. Ogni amico sceglie il proprio nome e gira i rulli. Tre Babbi Natale aprono il bonus entro 20 giri. Nel bonus, entro 10 giri, si allineano i tre simboli del destinatario. Sul computer puoi usare la barra spaziatrice sia per girare sia per fermare i rulli.
4. Il sorteggio avviene sul server alla creazione del gruppo. Ognuno fa e riceve un solo regalo, nel rispetto delle esclusioni. Se la combinazione è impossibile, il sito chiede di rivederle. **Rigioca** ripete la partita con lo stesso risultato.

## Diagramma del programma

Il flusso mostra come si crea un gruppo, dove viene fatto il sorteggio e come ogni partecipante scopre il destinatario.

![Flusso di Secret Santa Slot: creazione del gruppo, sorteggio, invito e partita](docs/secret-santa-slot.svg)

[Versione HTML del diagramma](docs/secret-santa-slot.html)

## Avvio locale

Usa **Node.js 24**. Il progetto usa i moduli integrati di Node, incluso SQLite, e non richiede un’installazione di dipendenze.

```sh
node scripts/dev.mjs
```

Apri [la slot locale](http://127.0.0.1:4173/secretsantaslot). Lo script esegue la build e avvia il server su loopback. Riavvialo dopo aver modificato i sorgenti. Per scegliere una porta diversa, imposta `PRATELLO_PORT`. Il database e le foto di prova sono salvati in `.local/`, esclusa da Git.

## Build e verifiche

| Comando | Risultato |
| --- | --- |
| `node scripts/build.mjs` | Genera il Worker e le risorse pubbliche in `dist/`. |
| `node --test` | Verifica sorteggio, esclusioni, regole dei rulli, accessi, isolamento delle foto e scadenza dei gruppi con dati di prova. |
| `node scripts/browser-spin.mjs` | Avvia Chrome in muto con un profilo temporaneo e verifica i flussi di gioco e invito. Su sistemi diversi da macOS imposta `CHROME_BIN` al percorso dell’eseguibile. |

## Dove intervenire

- `public/game.js` contiene le regole condivise di sorteggio e gioco. `public/app.js`, `reels.js` e `audio.js` gestiscono la partita nel browser.
- `public/group-creation.js` gestisce la lista e gli inviti. `portrait-editor.js` gestisce fotocamera e ritaglio, mentre `symbol-catalog.js` definisce i pacchetti.
- `server/worker.js` espone le API, verifica gli accessi e serve i ritratti autorizzati. `drizzle/` contiene le migrazioni del database.
- `server/local-env.mjs` fornisce l’ambiente SQLite e l’archivio foto usati nello sviluppo e nei test.

## Hosting e dati privati

Il sito è pubblicato con ChatGPT Sites. Il manifest `.openai/hosting.json` contiene l’identificativo del progetto e i nomi dei binding **DB** (Cloudflare D1) e **BUCKET** (Cloudflare R2). L’identificativo è un riferimento al progetto, non una credenziale.

Configura nell’ambiente di hosting `ORGANIZER_EMAIL` per il pannello riservato e `PRIVACY_CONTROLLER`, `PRIVACY_EMAIL`, `PRIVACY_BASIS`, `PRIVACY_TRANSFERS` per l’informativa. I nuovi gruppi scadono dopo 180 giorni. La manutenzione elimina i dati scaduti e ritenta le cancellazioni di foto rimaste in sospeso.

Tieni fuori dal repository credenziali, esportazioni dei dati, ritratti reali e link privati di gestione o recupero. Per segnalare un problema usa dati sintetici e rimuovi cookie e link personali da screenshot e log.
