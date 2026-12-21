# AK47DX Clan Manager V14.2 FIX31L TEST

## Cosa cambia
- Pagina `/clan-esterni` allineata alla Rubrica AK47DX, senza la vecchia dashboard divisa in cinque grandi schede e senza layout sidebar permanente; elenco unico di card, selezione e dettaglio completo sottostante con schede Scheda, Referenti, Roster e Giocatori (senza colonne/divisioni affiancate).
- Livelli: **Da valutare**, **Normale** (ex verde/facile), **Intermedio** (ex giallo/normale), **Difficile** (ex rosso/difficile). Il vecchio 4/5 diventa 3, senza modificare lo storico SCRIM.
- Barra ricerca su nome, tag, note e disponibilità. Filtri livello, disponibilità indicata/non indicata, giorno o orario e ordinamento.
- Logo PNG/JPG/WEBP fino a 2 MB caricato da file nel nuovo bucket Supabase; il logo esistente non si perde.
- Pulsante WhatsApp immediato accanto alla scheda del clan, disponibile **solo** a chi ha diritto di vedere i numeri; usa il primo referente con numero disponibile. Nessun messaggio inviato automaticamente.
- Note e disponibilità evidenziate nella scheda.
- Permessi **indipendenti dalla Rubrica interna**: visualizzare clan e roster, modificare (solo staff/coach/owner), visualizzare telefoni; l'Owner amministra gli accessi per email registrate.

## Installazione su Windows
1. Esegui un backup del database Supabase prima della nuova migrazione.
2. Estrai questo ZIP in una cartella separata dal sito già installato FIX31K.
3. Avvia `INSTALLA_FIX31L.bat`, oppure `python INSTALLA_FIX31L.py "C:\Users\hasnain.mirza\Documents\AK47DX_Clan_Manager"`.
4. Apri **Supabase → SQL Editor** ed esegui **una sola volta** `supabase/UPDATE_V14_2_FIX31L_RUBRICA_ESTERNA_ACCESSI_LOGHI.sql`. Deve essere già presente il SQL della FIX31J.
5. Esegui `npm ci --legacy-peer-deps`, `node tests/v14_2_fix31l_structure.cjs`, `node tests/v14_2_fix31k_structure.cjs`, `npm run build`, `npm run dev`. Installa come utente owner e poi prova visualizzazione con un account senza accessi; con un account solo lettura prova che il numero telefono non sia recuperabile.

## Comandi GitHub dopo build riuscita
```bat
cd /d "C:\Users\hasnain.mirza\Documents\AK47DX_Clan_Manager"
git switch main
git pull origin main
npm ci --legacy-peer-deps
node tests/v14_2_fix31l_structure.cjs
node tests/v14_2_fix31k_structure.cjs
npm run build
git add app/clan-esterni/page.tsx app/fix31l.css app/layout.tsx app/version/page.tsx src/components/MobileSidebar.tsx supabase/UPDATE_V14_2_FIX31L_RUBRICA_ESTERNA_ACCESSI_LOGHI.sql tests/v14_2_fix31l_structure.cjs tests/v14_2_fix31k_structure.cjs README_FIX31L.md
git commit -m "AK47DX FIX31L - Rubrica Clan Esterni e permessi"
git push origin main
```
Non aggiungere cartelle `CODM_GITHUB/` annidate o file `.env.local`.

## Verifiche e limiti
- Patch locale e controllo TSX; non è una release stabile finché build Next.js completa e SQL reale non sono stati verificati.
- Gli account che avevano accesso alla rubrica interna **non** ricevono automaticamente quello esterno. L'Owner vede sempre la rubrica esterna; deve autorizzare esplicitamente gli altri utenti.
- I loghi sono pubblici su URL, i telefoni restano protetti da permessi e RLS.
- Questo ZIP contiene solo la **patch FIX31L** da applicare alla FIX31K; non contiene il sorgente completo del sito.
