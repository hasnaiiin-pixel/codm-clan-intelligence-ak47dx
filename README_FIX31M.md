# AK47DX V14.2 FIX31M — Rubrica Clan Esterni come Rubrica interna

Patch UI incrementale sopra FIX31L. Non cambia lo schema Supabase e non cancella clan, logo, contatti, roster, permessi, rubriche o partite.

## Nuova esperienza
- Testata di presentazione e contatori, stile interno AK47DX.
- Barra ricerca a tutta larghezza nella prima riga, pulsanti Nuovo clan, Aggiorna, Permessi.
- Filtri **orizzontali sopra** le card: difficoltà, disponibilità, giorno/orario e ordinamento; responsive su smartphone.
- Card identità clan con logo, difficoltà, disponibilità e note; WhatsApp rapido nelle card se il permesso lo consente; link SCRIM.
- Click sulla card apre un **popup dedicato** con scheda/contatti/roster/giocatori, invece di una grande sezione verticale.
- Logo: anteprima + tasto Carica/Sostituisci da computer già nel popup Nuovo Clan e nel profilo (PNG/JPG/WEBP fino a 2 MB). Richiede bucket esistente creato con SQL FIX31L.
- Permessi FIX31L invariati: view/edit/phone; visibilità e accesso server restano controllati da Supabase RLS.

## Applicare la patch
Estrai lo ZIP in una cartella separata ed esegui `INSTALLA_FIX31M.bat`. Il programma modifica i file nel progetto locale `C:\Users\hasnain.mirza\Documents\AK47DX_Clan_Manager`, conservando backup esterni. Se la tua cartella è diversa: `python INSTALLA_FIX31M.py "C:\PERCORSO\PROGETTO"`.

## Pubblicazione ONLINE Vercel
Da CMD, se il progetto e il ramo `main` sono già sincronizzati:

```bat
cd /d "C:\Users\hasnain.mirza\Documents\AK47DX_Clan_Manager"
node tests/v14_2_fix31m_structure.cjs
npm run build
git add app/clan-esterni/page.tsx app/fix31m.css app/layout.tsx app/version/page.tsx tests/v14_2_fix31m_structure.cjs README_FIX31M.md
git commit -m "AK47DX FIX31M - Rubrica esterna stile rubrica interna"
git push origin main
```

Il sito viene aggiornato automaticamente **solo se** Vercel è collegato a GitHub sul ramo `main`; controlla che il deployment diventi Ready. `npm run dev` non è necessario.

## Limiti della verifica
Sono eseguibili test di struttura/sintassi e installazione in fixture. La compilazione completa Next.js e il comportamento sul database Supabase reale vanno verificati in Vercel. Il logo richiede che FIX31L e il relativo bucket siano già installati.


## HOTFIX 22 dicembre 2026 — import CSS FIX31L mancante
L'installer non richiede più che `app/layout.tsx` importi già FIX31L.
Aggiunge una sola volta gli import per gli stili FIX31K, FIX31L e FIX31M,
installando quelli mancanti (inclusi nello ZIP) senza sostituire i CSS già presenti.
Resta necessario aver eseguito le migrazioni Supabase della FIX31L per i permessi.
Non cambiano database, .env, statistiche o altre pagine.
