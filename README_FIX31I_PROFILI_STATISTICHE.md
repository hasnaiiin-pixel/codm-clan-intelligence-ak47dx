# AK47DX V14.2 FIX31I TEST — Profili corretti nelle statistiche

## Problema verificato
La pagina `/analytics` della FIX31H costruiva le classifiche usando `player_id` come chiave, ma mostrava `nickname_resolved` / `nickname_raw` come etichetta. Per esempio, un record con `player_id` di MIRZA e nickname acquisito AFRODITE poteva apparire in classifica come AFRODITE e aprire la scheda di MIRZA. AFRODITE e MIRZA rimangono due profili **diversi**.

## Correzioni
- Ogni classifica (MVP, Kill, K/D, Top player, migliori per mappa) mostra il **nickname attuale del profilo realmente collegato al `player_id`**, e crea il link usando **lo stesso ID verificato**.
- Nei grafici "MVP per giocatore" si usa la medesima identità, non un nickname OCR scollegato dall'ID.
- Quando il nickname acquisito nella partita è discordante rispetto al profilo collegato, è visibile un **avviso di verifica**, anche nella scheda individuale. I casi con ID non trovato non vengono reindirizzati a un altro profilo per somiglianza del nome.
- Nei dati grezzi esportati da `/analytics`, aggiunte le colonne `NICKNAME_LETTO`, `PROFILO_ID` e `ASSOCIAZIONE_DA_VERIFICARE` per facilitare la verifica.
- Nessuna correzione automatica delle relazioni e **nessuna migrazione SQL**. Le statistiche rimangono attribuite al `player_id` persistito fino a una verifica manuale della partita originale.

## Come interpretare AFRODITE → MIRZA
Se il DB contiene un record con il nome acquisito "AFRODITE" e il `player_id` appartenente a MIRZA, la classifica mostrerà MIRZA con un avviso. Cliccando su MIRZA si aprirà MIRZA. Questo elimina il link ingannevole ma **non prova** che quel record appartenga veramente a MIRZA: la partita va controllata prima di modificare l'associazione nel database. Se un record è davvero collegato all'ID di AFRODITE, mostrerà AFRODITE e aprirà il suo profilo.

## Installazione
La ZIP **COMPLETE_SOURCE** contiene FIX31E/F/G/H e la presente FIX31I. Non installare versioni intermedie se non ancora pubblicate. Conserva `.env.local` e `.git` esistenti, non importarli nello ZIP. Partendo da una versione precedente a FIX31F, restano necessarie le migrazioni precedenti indicate nei rispettivi README. Per FIX31I **non eseguire SQL aggiuntivo**.

```bash
cd "C:\\PERCORSO\\DEL\\PROGETTO\\CODM"
npm ci --legacy-peer-deps
npm run test:fix31i
npm run test:fix31h
npm run test:fix31g
npm run build
git add -A
git commit -m "AK47DX FIX31I profili statistiche corretti"
git push origin main
```

Verificare `/version` = FIX31I, `/analytics` e `/players/{id}`. Provare AFRODITE e MIRZA, confermando che il testo del link e il nome del profilo aperto coincidano. Controllare eventuali avvisi prima di correggere le associazioni nel database reale.

## Stato test
Test del codice: tutte le suite JavaScript presenti e `test:fix31i` superate; controllata sintassi TS/TSX. Compilazione completa Next.js e database Supabase reale: **non verificati nell'ambiente di preparazione**. Versione TEST.
