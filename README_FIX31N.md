# AK47DX FIX31N — Permessi rubriche in Gestione Utenti

Patch additiva per il progetto FIX31M. Non modifica lo schema Supabase, non cambia le RLS e non cancella contatti. Richiede che FIX31E (Rubrica interna) e FIX31L (Rubrica esterna) siano già state installate in Supabase.

## Funzionamento
In `/admin/users` c'è il pannello *Permessi rubriche*. L'Owner seleziona un utente già registrato e assegna indipendentemente permessi della Rubrica interna (10 categorie) e della Rubrica esterna (visualizzazione, WhatsApp, modifica).

Ogni gruppo ha un pulsante Salva separato. Gli account Owner mantengono accesso automatico e non sono modificabili da questo pannello. L'abilitazione alla modifica della rubrica esterna richiede anche ruolo staff/coach/owner attivo in Supabase. Chi visualizza i telefoni deve avere autorizzazione specifica. Le protezioni effettive sono quelle dei RPC e delle policy database esistenti.

I vecchi pulsanti Gestione accessi in ciascuna rubrica restano per retrocompatibilità: i due pannelli aggiornano gli stessi permessi, senza duplicare le tabelle.

## Installazione
1. `git switch main` e `git pull origin main` prima di avviare l'installer.
2. Estrai questo ZIP in una cartella separata; avvia `INSTALLA_FIX31N.bat`.
3. Pubblica i file modificati con git commit e git push. Vercel distribuirà la build dal ramo main se già collegato.

## Comandi GitHub
```
cd /d "C:\Users\hasnain.mirza\Documents\AK47DX_Clan_Manager"
git add app/admin/users/page.tsx app/admin/users/RubricaPermissions.tsx app/fix31n.css app/layout.tsx README_FIX31N.md
git commit -m "AK47DX FIX31N - Permessi rubriche in Gestione Utenti"
git push origin main
```

Non serve SQL nuovo. Verificare su Vercel la compilazione e nella pagina `/admin/users` il salvataggio dei permessi con un account di prova. Il progetto completo e il database di produzione non sono stati compilati/testati dal generatore della patch.
