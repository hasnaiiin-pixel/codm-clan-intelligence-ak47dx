# AK47DX Clan Manager V14.2 FIX31J TEST — importazione rubrica + setup PC nuovo

## Cosa contiene
Questo pacchetto contiene le modifiche FIX31J più la **nuova funzione di importazione CSV/XLSX** per la Rubrica Clan Esterni, la migrazione SQL aggiuntiva, il file con 26 clan, i test e due installer Windows. Include la gestione roster/referenti e le statistiche Team Interni già preparate nella prima FIX31J.

**IMPORTANTE: l'archivio non include offline tutti i 362 file della FIX31I.** L'installer per nuovo PC recupera il **sorgente completo dal repository GitHub verificato** `hasnaiiin-pixel/codm-clan-intelligence-ak47dx` e passa al commit FIX31I `365ba929d8cbef15c732f9a5ee5ba90e54447bea`. Serve connessione Internet al primo utilizzo. Non modifica GitHub, non pubblica su Vercel. **Dopo il setup produce sul tuo PC un archivio `AK47DX_V14_2_FIX31J_TEST_SORGENTI_COMPLETI.zip` con tutti i sorgenti della FIX31I più la FIX31J e l’importazione, senza segreti né dipendenze.**

## Setup da zero — nuovo PC Windows
1. Installa Git, Python 3, Node.js **22, 24 oppure 26** (verificato il vincolo di installazione anche per Node 26.13.1). Verifica con `git --version`, `python --version`, `node --version`.
2. Estrai lo ZIP. Fai doppio clic su **`INSTALLA_NUOVO_PC.bat`**: viene scaricata la FIX31I completa in `Documenti/AK47DX_Clan_Manager`, create le nuove pagine, applicato il patch, installate dipendenze NPM, lanciati test e build. L’installer aggiorna automaticamente **package.json e package-lock.json** da `>=22.0.0 <25` a `^22.0.0 || ^24.0.0 || ^26.0.0` prima di `npm ci`.
3. Se avevi già il progetto in un'altra cartella, lancia `powershell -NoProfile -ExecutionPolicy Bypass -File ".\INSTALLA_NUOVO_PC.ps1" -ProjectDir "C:\\TUA_CARTELLA\\CODM"`. In alternativa lancia `python INSTALLA_FIX31J.py "C:\\TUA_CARTELLA\\CODM"` e poi i comandi NPM.
4. Sul PC nuovo ripristina `.env.local` recuperando dal **medesimo progetto Supabase** già utilizzato: `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Non devi ricreare o resettare il database storico, non inviare `.env.local` a terzi.
5. In **Supabase → SQL Editor**, esegui **nell'ordine**: 
    - `supabase/UPDATE_V14_2_FIX31J_CLAN_ESTERNI_TEAM_INTERNI.sql` se non già applicata alla tua base;
    - `supabase/UPDATE_V14_2_FIX31J_IMPORT_CLAN_ESTERNI.sql` per attivare importazione e livello "Da valutare".
   I due SQL sono ripetibili/additivi; se li hai già eseguiti, la seconda esecuzione non importa automaticamente alcun contatto. Fai backup Supabase prima di modificare lo schema sul database di produzione.
6. In PowerShell, nella cartella del progetto, usa `npm run dev`. Visita `http://localhost:3000/clan-esterni` dopo aver effettuato login con un utente autorizzato.

## Importazione dei 26 clan
1. Vai a **Rubrica Clan Esterni** (menu laterale). Serve accesso staff/coach/owner con permesso Rubrica `edit_contacts`; per importare numeri WhatsApp serve anche `view_phone`.
2. Premi **Importa rubrica CSV / Excel**.
3. Seleziona un file sotto `import/`: `AK47DX_CLAN_ESTERNI_26_IMPORT.csv` oppure `AK47DX_CLAN_ESTERNI_26_IMPORT.xlsx`.
4. Verifica l'anteprima dei **26 clan**. Lascia disattivata l'opzione di aggiornamento dei clan già presenti, a meno che tu voglia modificare la loro difficoltà. Premi **Conferma importazione**.
5. Controlla **Black Rose**, **Morte Nera**, **Attack of Panic** e **Bot Destroyers** nella rubrica, compresi i numeri autorizzati.

File: 10 facili (🟩), 7 normali (🟨), 8 difficili (🟥), 1 da valutare (❓). I numeri sono forniti dall'utente e sono memorizzati nella tabella privata dei telefoni. Nessun nome di referente è stato inventato: in assenza del nome, la scheda contiene la descrizione **"Referente principale (nome da completare)"**. Restano disponibili fino a 4 ulteriori referenti per clan. 

**Bot Destroyers:** la segnalazione è archiviata come *non verificata*, senza dichiarare alcuna condotta illegittima come fatto. Difficoltà = "Da valutare" (non medio).

**Reimportazioni:** clan preesistenti vengono riconosciuti per nome ignorando maiuscole; telefoni già associati non vengono duplicati. Di default nessun dato esistente viene cancellato/sovrascritto; l'opzione "Aggiorna difficoltà" modifica solo la difficoltà e riempie note precedentemente vuote. Limite cinque referenti sempre attivo. Importazioni in database sono transazionali.

## Verifiche e pubblicazione
Dopo il setup, se necessario:

```powershell
cd "$HOME\Documents\AK47DX_Clan_Manager"
npm ci --legacy-peer-deps
node tests/v14_2_fix31j_structure.cjs
node tests/v14_2_fix31j_import.cjs
node tests/v14_2_fix31j_node26.cjs
npm run build
npm run dev
```

Verifica `/rubrica`, `/clan-esterni`, `/analytics/team`, `/analytics`, `/matches` ed `/events` con i tuoi dati. Non pubblicare direttamente sul ramo `main` fino all'esito dei controlli. La funzione di importazione NON era presente nel primo pacchetto FIX31J; questa versione è **FIX31J TEST + IMPORT**.

Per pubblicare dopo aver collaudato, dalla tua cartella del progetto:

```powershell
git add -A
git commit -m "AK47DX FIX31J clan esterni import CSV Excel e team interni"
# Per il nuovo PC, controlla il ramo: il setup crea fix31j-test, non main.
# Pubblica sul ramo main solo dopo aver verificato e integrato i cambiamenti.
```

## Stato delle verifiche
Test di struttura, parser CSV su 26 clan e verifica sintassi TS/TSX: eseguiti localmente. **Non verificati** in questa sessione: connessione al tuo database Supabase, applicazione SQL sul database reale, compilazione Next.js completa sul progetto GitHub e deploy Vercel. Il setup eseguirà la build sul tuo PC e riporterà eventuali errori prima di una pubblicazione.

## Aggiornamento FIX31J per Node 26.13.1 (21/12/2026)
- Eliminato il blocco preventivo che rifiutava Node 26 e ammessi **Node 22, 24 e 26**.
- `INSTALLA_FIX31J.py` aggiorna entrambi i manifest (`package.json` e `package-lock.json`) prima dell’installazione senza alterare dipendenze o versioni della FIX31I. I file precedenti sono conservati nel backup esterno.
- Test aggiunto `tests/v14_2_fix31j_node26.cjs` per verificare la coerenza dei vincoli. L’installer lancia poi `npm ci`, suite FIX31J e `npm run build` **sul Node realmente installato**.
- Attenzione: la FIX31I usa **Next.js 14**, versione fuori dalla finestra di supporto ufficiale. Non sono state aggiornate Next.js/React perché richiederebbero una migrazione separata e regressioni test. La build con Node 26.13.1 **non è stata eseguita** in questo ambiente; l’installer si interrompe con errore leggibile se un componente è incompatibile, senza pubblicare su GitHub/Vercel.
- Se l’installer precedente si è fermato alla verifica Node, estrai **il nuovo ZIP** in una cartella diversa e avvia nuovamente `INSTALLA_NUOVO_PC.bat`: non occorre disinstallare Node 26 né cancellare cartelle precedenti.
