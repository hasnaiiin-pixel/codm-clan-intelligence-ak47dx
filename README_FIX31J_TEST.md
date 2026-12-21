# AK47DX CLAN MANAGER V14.2 — FIX31J TEST

## Base esatta
FIX31I (`CODM_AK47DX_V14_2_TEST_FIX31I_PROFILI_STATISTICHE_COMPLETE_SOURCE.zip`), confermata anche sul repository `hasnaiiin-pixel/codm-clan-intelligence-ak47dx` branch `main` al commit `365ba929d8cbef15c732f9a5ee5ba90e54447bea` del 23 ottobre 2026. **Questo ZIP contiene SOLO le modifiche FIX31J, non il progetto completo.**

## Novità aggiuntive per importazione (21/12/2026)
- Rubrica Clan Esterni: **Importa CSV / Excel** con anteprima, controllo duplicati, gestione telefoni protetti, livello 0 = Da valutare.
- File pronti `import/AK47DX_CLAN_ESTERNI_26_IMPORT.csv` / `.xlsx` con 26 clan.
- SQL supplementare `UPDATE_V14_2_FIX31J_IMPORT_CLAN_ESTERNI.sql` da eseguire DOPO lo SQL FIX31J di base.
- Setup per nuovo PC: `INSTALLA_NUOVO_PC.bat` recupera GitHub FIX31I completa e applica questa patch.
- Istruzioni aggiornate: `README_FIX31J_IMPORT_NUOVO_PC.md`.

## Nuove funzioni
- `/clan-esterni`: rubrica clan avversari separata dalla Rubrica AK47DX; difficoltà e priorità; note, disponibilità e archivio; fino a 5 referenti con ordine modificabile, telefono WhatsApp privato, CRUD con conferma; roster e giocatori dinamici, riserve, possibilità di associare un giocatore a più roster.
- `/analytics/team`: tre team DOOMSDEY, NIGHTMARE e PHOBIA; gestione elenco giocatori/titolari/riserve; classificazione delle partite salvate per team e SCRIM/amichevole, modalità, mappe, avversario, date, esito; indicatori WR, K/D/A, MVP, tempo obiettivo, esportazione CSV, tabella e filtri. Derby interno: due attribuzioni nello stesso match, conteggio distinto partite uniche vs presenze team.
- Menu PWA/desktop: link Clan Esterni e Statistiche Team; accesso rapido alla pagina Team dalla pagina Statistiche; tasto “Crea SCRIM” che apre Eventi precompilando il nome del clan avversario.
- **Non è stata modificata nessuna partita esistente, profilo, rubrica originale o statistica storica.** I match pregressi non sono assegnati automaticamente ai team. La nuova pagina permette di associarli manualmente.

## Installazione su Windows
1. Fai una copia della cartella del progetto e dei dati Supabase prima di procedere; non sovrascrivere `.env.local` né `.git`.
2. Estrai questo ZIP in una cartella separata, ad esempio `C:\AK47DX_FIX31J_PATCH`.
3. In PowerShell, esegui dalla cartella estratta:
   `python INSTALLA_FIX31J.py "C:\PERCORSO\AL\PROGETTO\CODM"`
   L'installer verifica FIX31I, crea un backup locale in una cartella accanto al progetto (NON sotto Git) e applica soltanto aggiunte puntuali.
4. Apri **Supabase → SQL Editor** del progetto di TEST e lancia **una sola volta** il file `supabase/UPDATE_V14_2_FIX31J_CLAN_ESTERNI_TEAM_INTERNI.sql` (copialo dalla cartella del progetto). SQL additivo con tabelle nuove, RLS e dati iniziali dei tre team. Poi puoi eseguire il file opzionale `supabase/VERIFICA_FIX31J_SOLO_LETTURA.sql` per visualizzare i conteggi e controllare RLS (nessuna scrittura).
5. Dal progetto:
   ```powershell
   cd "C:\PERCORSO\AL\PROGETTO\CODM"
   npm ci --legacy-peer-deps
   node tests/v14_2_fix31j_structure.cjs
   node tests/v14_2_fix31j_import.cjs
   node tests/v14_2_fix31j_node26.cjs
   npm run build
   ```
6. Verifica prima in locale con `npm run dev`, poi pubblica su un ramo di test, NON su `main` prima dei controlli.
7. Solo dopo l'approvazione: `git add -A`, `git commit -m "AK47DX FIX31J rubrica clan esterni e statistiche team"`, `git push origin main`.

## Collaudo manuale
- `/version` visualizza FIX31J TEST; pagine precedenti `/rubrica`, `/events`, `/analytics`, `/matches` restano navigabili.
- Come owner: crea un clan, inserisci cinque referenti, prova il limite inserendo il sesto, varia priorità con ↑/↓, archivia uno e inserisci un sostituto. Verifica apertura link WhatsApp e possibilità di editare il numero.
- Crea roster A/B e tre giocatori; assegna uno stesso giocatore a più roster, spostalo, togli e archivia un giocatore. I dati storici devono restare coerenti.
- Crea/visualizza i tre team nelle statistiche, assegna giocatori, cambia titolare/riserva; associa una partita a Doomsdey come SCRIM e una a Phobia come amichevole. Verifica i filtri combinati, la classifica KDA e CSV.
- Assegna la stessa partita a Doomsdey e Phobia con lati diversi: **partite uniche = 1**, **presenze team = 2**.
- Login senza `view_contacts`: rubrica clan esterni non visibile; login senza `view_phone`: il numero non deve essere leggibile, nemmeno tramite query diretta alla tabella `ak_ext_contact_phones`.

## Note di correttezza e limiti
- Richiede il database del progetto con FIX29–FIX31I applicate e `ak_rubrica_allowed` attivo. **Il file SQL non è stato eseguito sul tuo database.**
- L'accesso alla nuova rubrica segue i permessi Rubrica interni; la modifica richiede ruolo staff/coach/owner **e** permesso `edit_contacts`; i telefoni sono in tabella separata protetta da RLS `view_phone`.
- Le statistiche basate su scoreboard utilizzano solo righe del lato attribuito al team. La lettura non corregge automaticamente gli abbinamenti OCR/UID (sicurezza FIX31I).
- Per partite classificate manualmente, il risultato dell'associazione è una prospettiva del team, indipendente dal `matches.result` originale; utile nei derby.
- Una partita dello storico può essere un riepilogo di serie; prima di associare una serie e i suoi singoli match, evita il doppio conteggio manuale delle prestazioni.
- Se la Rubrica dei clan non è disponibile a un utente, il filtro del nome clan avversario usa l'eventuale testo `matches.opponent` come dati esistenti, mentre l'anagrafica riservata resta nascosta.
- Build Next.js + test con database remoto non eseguiti in questo ambiente; versione TEST da verificare prima di pubblicare in produzione.

## Compatibilita installer Windows con Node 26
Per questo aggiornamento il setup accetta Node 26.13.1 e allinea automaticamente i campi `engines.node` di `package.json` e `package-lock.json` (22/24/26). Se sono gia stati allineati, l’installer non li riscrive. La compilazione completa deve essere testata sul computer Windows con Node 26, dato che Next.js 14 non e piu ufficialmente supportato.
