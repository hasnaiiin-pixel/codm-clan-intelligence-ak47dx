# AK47DX Clan Manager V14.2 — FIX31G TEST

Build completa ricavata dai sorgenti FIX31F forniti dall'utente, senza rimozione di moduli o ripristini di database.

## Modifiche in Statistiche (`/analytics`)

- Ripristinate in posizione visibile le classifiche Top 5 MVP, Top 5 Kill e Miglior K/D.
- Il K/D usa un campione di almeno 3 partite e almeno un death (evita classifiche fuorvianti).
- Le classifiche dei giocatori considerano le righe del nostro team (`team_side != ENEMY`), senza includere gli avversari.
- I conteggi MVP utilizzano lo scoreboard deduplicato con fallback ai record statistici preesistenti.
- Grafici a torta/ciambella/barre di vittorie-sconfitte singole, modalità, mappe, MVP e risultati Scrim (incluse storiche) esposti senza aprire “Analisi avanzate”.
- Mostrate Kill, Death, Assist, K/D, WR, Scrim e MVP in KPI leggibili.
- L'elenco dei clan avversari ora è chiuso inizialmente: aprendo “Elenco clan avversari” appaiono il riepilogo, ogni Scrim e i dettagli partita, senza perdita di dati.
- Mantenuti riepilogo stagioni, tempo obiettivo, classifiche per mappa, esportazioni, filtri stagione/clan/mappa/modalità e regola Scrim 24h.
- Nuovo marker `/version` e cache PWA per aggiornamento corretto su smartphone.

## Distribuzione

1. **Backup** della cartella progetto originale e del database Supabase prima del deploy.
2. Per **BUILD COMPLETA**: estrarre i sorgenti nella cartella Git del progetto, senza eliminare `.git` né `.env.local`; non copiare file di credenziali nei commit.
3. Per **PATCH**: estrarre il contenuto dello ZIP PATCH sulla radice del progetto FIX31F, mantenendo la stessa struttura cartelle; fare commit come al solito.
4. Aprire un terminale nella cartella del progetto, con Node.js 22 o 24:

```bat
cd "C:\PERCORSO\DEL\PROGETTO\CODM"
npm ci --legacy-peer-deps
npm run test:fix31g
npm run build
git add -A
git commit -m "AK47DX FIX31G statistiche MVP grafici clan"
git push origin main
```

5. In Vercel attendere il deploy Production, aprire `/version` e cercare `FIX31G`.
6. Se la PWA mostra la vecchia schermata, aprire `/cache-reset` e ricaricare.
7. In `/analytics` verificare Stagione 1 / Stagione 2 / Tutte, grafici e classifiche con dati reali, aprire/chiudere “Elenco clan avversari”, verificare che Scrim e match non vengano duplicati.

### SQL

**FIX31G non richiede alcuna migrazione SQL**, poiché cambia solo visualizzazione e aggregazione dei dati già disponibili. Conservare lo schema Supabase e le migrazioni della FIX31F già applicate; non rieseguire le vecchie migrazioni.

## Verifiche eseguite in ambiente di sviluppo

- Test funzionali statici dedicati FIX31G: 15/15 superati; parser TSX superato.
- Suite di regressione JS delle versioni precedenti: superate dopo adeguamento del vecchio controllo del marker PWA al nuovo nome versione.
- Test di stagione/avversari su Node 22 con type-stripping: 5/5 superati.
- Un vecchio test di aggregazione Scrim (`fix16_scrim_24h.test.mjs`) ha 1 caso fallito su 7; test e file di calcolo sono **identici** a FIX31F, perciò è una condizione preesistente, non risolta né modificata in questa patch.
- La compilazione `npm run build` **non è stata eseguita con successo in questo ambiente**, perché manca la cache delle dipendenze per `npm ci --offline`. Occorre eseguirla sul PC o in Vercel prima di considerare la release stabile.
- Test su database reale Supabase e PWA pubblicata: ancora da eseguire.
