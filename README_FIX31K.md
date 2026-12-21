# AK47DX CLAN MANAGER V14.2 FIX31K TEST

## Cosa cambia

- **Rubrica Clan Esterni HQ**: interfaccia gaming professionale dark navy + giallo, KPI per livello, ricerca, filtro difficoltà, ordinamento, card con tag e indicatore, scheda clan con avatar/logo e pulsanti chiari. Mantiene l'archivio e le funzioni FIX31J, con CSS isolato.
- **Import partita** `/import/match`: selettori "Sfida interna / contro clan esterno", "SCRIM / Amichevole", "Team AK47DX" (Doomsdey, Nightmare, Phobia), e, per i derby, "Team interno avversario". Sono campi differenti dal colore BLU/ROSSO dello screenshot.
- **Salvataggio**: una partita vera nella tabella `matches`; associazione al team in `ak_internal_match_teams` (una associazione esterna, due per derby con esiti opposti). Non crea 2 partite per un derby. Classifica KDA di **un solo team selezionato** come lato "nostro", coerentemente con l'importatore originale. Per le statistiche individuali di entrambi i lati serve estensione successiva.
- **Excel**: il nuovo template contiene `IMPORT_PARTITE` vuoto, `ESEMPI` non importati e `ISTRUZIONI`.
- **Compatibilità**: usa le tabelle create dallo SQL FIX31J. Nessuna nuova migrazione SQL. Non cambia la Rubrica AK47DX, gli eventi, i risultati esistenti o le altre pagine.

## Installazione su Windows

1. Estrai questo ZIP in una cartella temporanea, **fuori** dalla cartella del repository.
2. Apri CMD nella cartella estratta ed esegui:

```bat
python INSTALLA_FIX31K.py "C:\Users\hasnain.mirza\Documents\AK47DX_Clan_Manager"
```

3. Con Supabase gia' configurato e SQL FIX31J gia' eseguito, esegui:

```bat
cd /d "C:\Users\hasnain.mirza\Documents\AK47DX_Clan_Manager"
npm ci --legacy-peer-deps
node tests/v14_2_fix31k_structure.cjs
npm run build
npm run dev
```

4. Apri `/clan-esterni`, `/import/match`, `/analytics/team`; importa solo i dati che vuoi davvero salvare.
5. Prova prima una SCRIM **esterna** con un team e poi un derby **interno** (A vs B). Controlla in `/analytics/team` che un derby sia presente una volta tra le partite uniche e due volte nelle prospettive dei team.

## Pubblica su GitHub dopo i test

```bat
cd /d "C:\Users\hasnain.mirza\Documents\AK47DX_Clan_Manager"
git status
npm run build
git add app/import/match/page.tsx app/clan-esterni/page.tsx app/fix31k.css app/layout.tsx app/version/page.tsx public/templates/AK47DX_FIX31K_TEMPLATE_IMPORT_PARTITE_TEAM.xlsx tests/v14_2_fix31k_structure.cjs README_FIX31K.md
git commit -m "AK47DX FIX31K - Clan Esterni HQ e import risultati per team"
git push origin main
```

Non eseguire il push se la build fallisce. Git potrebbe segnalare la cartella extra `CODM_GITHUB/` come untracked: escludila dal commit e spostala fuori dal progetto in un momento separato.

## Esempio derby

- Sfida: Interna
- Tipo: Amichevole
- Team AK47DX: Phobia
- Avversario interno: Nightmare
- Colore nello screenshot: BLU
- Risultato: BLU 9, ROSSO 6
- Salvataggio: **Phobia WIN, Nightmare LOSE**; una partita (solo giocatori Phobia per K/D/A in questa versione).

## Stato test e limitazioni

Test locale su struttura dell'installer, spreadsheet e sintassi CSS/TSX; **build Next.js completa e database reale NON verificati**. La patch non viene pubblicata su GitHub dall'installer.
