-- FIX31J: verifica non distruttiva dopo l'installazione in Supabase SQL Editor.
SELECT 'ak_ext_clans' AS tabella, count(*) AS record FROM public.ak_ext_clans
UNION ALL SELECT 'ak_ext_contacts', count(*) FROM public.ak_ext_contacts
UNION ALL SELECT 'ak_ext_rosters', count(*) FROM public.ak_ext_rosters
UNION ALL SELECT 'ak_ext_players', count(*) FROM public.ak_ext_players
UNION ALL SELECT 'ak_internal_teams', count(*) FROM public.ak_internal_teams
UNION ALL SELECT 'ak_internal_team_players', count(*) FROM public.ak_internal_team_players
UNION ALL SELECT 'ak_internal_match_teams', count(*) FROM public.ak_internal_match_teams;

SELECT c.name AS clan_interno,t.code AS team,t.id AS team_id FROM public.ak_internal_teams t
JOIN public.clans c ON c.id=t.clan_id ORDER BY c.name,t.code;

SELECT schemaname,tablename,rowsecurity FROM pg_tables
WHERE schemaname='public' AND tablename IN (
'ak_ext_clans','ak_ext_contacts','ak_ext_contact_phones','ak_ext_rosters',
'ak_ext_players','ak_ext_roster_players','ak_internal_teams',
'ak_internal_team_players','ak_internal_match_teams') ORDER BY tablename;
