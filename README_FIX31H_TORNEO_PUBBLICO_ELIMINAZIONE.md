# AK47DX V14.2 FIX31H TEST — Tornei pubblici e tabellone leggibile

**Unica build cumulativa**: include FIX31F (Rubrica, ruoli, export WhatsApp con telefoni) e FIX31G (classifiche MVP, grafici, elenco clan richiudibile). Non installare prima le build intermedie.

## Novità

- Pagina pubblica `/tornei/<id>`: nuove schede **Eliminazione** e **Calendario eliminazione**; il calendario separa Winners, Losers e Grand Final, mostrando squadre, giocatori, orario, mappa, arma, modalità e punteggio.
- Per ogni torneo lo staff configura `Solo Winners + Grand Final` oppure `Winners + Losers + Grand Final`. La scelta viene salvata in `codm_tournaments.rules.public_bracket_visibility`, senza rigenerare il tabellone.
- Se lo staff abilita entrambi, il pubblico può anche filtrare temporaneamente la vista a **Solo Winners**; se imposta Solo Winners, il pubblico non può riattivare la sezione Losers dalla pagina.
- Grafico eliminazione completamente rivisto sia in gestione sia nella vista pubblica: colonne per turni, incontri ad altezza leggibile, punteggi, giocatori, armi, mappe, vincente/perdente con codice di destinazione cliccabile; niente frecce SVG incrociate o zoom microscopico. Grand Final BO3 sempre distinta.
- Supporta tabelloni v2 fino a 64 squadre; non modifica BYE, risultati o meccanismo doppia eliminazione. Le partite legacy rimangono consultabili tramite schede.
- Vista pubblica solo lettura, dati personali protetti; nessuna nuova tabella SQL.

## Installazione / deploy

1. Fare **backup** di sorgenti, file `.env.local` e database Supabase. Non archiviare né caricare chiavi private in Git.
2. Estrarre la **build completa** sopra la cartella del repository esistente (senza eliminare `.git`, `.env.local`); oppure applicare solo la patch se i file del sito derivano esattamente dalla FIX31G.
3. Se FIX31F non è ancora stata applicata sul database, eseguire prima in Supabase SQL Editor `supabase/UPDATE_V14_2_FIX31F_WHATSAPP_RUOLI_HOTFIX.sql` **solo dopo aver installato i prerequisiti FIX31E**, poi eseguire `supabase/UPDATE_V14_2_FIX31H_TORNEO_PUBBLICO_VISIBILITA.sql`.
4. La FIX31H aggiorna le due funzioni RPC pubbliche `codm_fix26_public_tournaments` e `codm_fix26_public_tournament`, aggiungendo la sola preferenza di visibilità. Non cancella dati né rigenera il torneo. SQL eseguibile dopo FIX28.
5. Sul computer con accesso al registro npm, dalla radice del progetto:

```bash
npm ci --legacy-peer-deps
npm run test:fix31h
npm run test:bracket64
npm run test:fix31f
npm run test:fix31g
npm run build
```

6. Se tutti i controlli passano, effettuare commit/push, attendere il deploy Vercel e verificare `/version` (`FIX31H`). Se la PWA mantiene una vecchia versione, aprire `/cache-reset`.
7. Come staff: aprire **Tornei → Eliminazione → Visualizzazione pubblica**, selezionare la modalità, premere **Salva vista pubblica**, aprire il link `/tornei/<id>` in navigazione privata. Verificare schede Eliminazione / Calendario eliminazione / Calendario completo su desktop e smartphone. Controllare anche l'export WhatsApp e la pagina Statistiche.

## Verifiche locali e limiti

- Parsing TSX dei componenti modificati superato.
- Test specifici FIX31H e regressioni FIX17, FIX18, FIX19, FIX22–31G (adattato FIX28 alle nuove regole di visibilità) passati.
- Nel test storico `tests/fix16_scrim_24h.test.mjs` rimane 1 caso non superato, già legato alla logica Scrim precedente; i moduli Scrim non sono stati modificati da FIX31H.
- Non è stata completata la installazione delle dipendenze npm né la build Next.js completa nell'ambiente di preparazione: **la FIX31H resta TEST** fino al controllo sul PC/Vercel con Supabase reale.
- La selezione della visibilità del tabellone è una **preferenza di visualizzazione, non una protezione dei risultati** da un utente capace di interrogare le API pubbliche. Non pubblicare informazioni riservate nel tabellone.
