# AK47DX FIX31P - Permessi nel profilo utente e accesso reale

Richiede FIX31N e FIX31O gia installate.

1. Estrai ZIP; esegui INSTALLA_FIX31P.bat (usa Python 3).
2. In Supabase SQL Editor esegui supabase/UPDATE_FIX31P_ACCESSO_RUBRICHE.sql. E' obbligatorio per i non Admin.
3. Pubblica i file con Git su main dopo il deploy di Vercel.
4. Gestione Utenti: apri la card della persona e la voce "Permessi granulari: cosa può fare e cosa può vedere". I controlli delle rubriche sono dentro la stessa sezione.
5. Autorizza visualizzazione, poi prova con quell'account in sessione aggiornata. Controlla l'accesso diretto a /rubrica e /clan-esterni.

La routine SQL non concede autorizzazioni automaticamente: restituisce solo il clan cui l'account ha diritto, senza esporre contatti al pubblico. Permessi già salvati preservati. La Rubrica interna mantiene le sue RPC e regole esistenti.

Se l'utente non vede ancora una pagina dopo aver effettuato login, eseguire con la sua sessione la RPC ak31p_my_rubriche_status e controllare i flag; non aggirare RLS.

## Git online
cd /d "C:\Users\hasnain.mirza\Documents\AK47DX_Clan_Manager"
git add app/admin/users/page.tsx app/admin/users/RubricaPermissions.tsx src/lib/authRoles.ts src/components/MobileSidebar.tsx supabase/UPDATE_FIX31P_ACCESSO_RUBRICHE.sql README_FIX31P.md
git commit -m "AK47DX FIX31P - Permessi rubriche per utente e accesso autorizzato"
git push origin main
