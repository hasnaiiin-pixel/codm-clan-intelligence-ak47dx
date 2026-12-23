-- FIX31P: risolve il clan per account autorizzati, anche senza riga clan_members.
-- Non modifica, concede o revoca alcuna autorizzazione esistente.
BEGIN;
CREATE OR REPLACE FUNCTION public.ak31p_my_authorized_clan()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL::uuid ELSE (
    SELECT ranked.clan_id FROM (
      SELECT a.clan_id, 0 AS priority FROM public.ak_ext_access a
      WHERE a.user_id = auth.uid() AND a.view_contacts
      UNION ALL
      SELECT cm.clan_id, 1 AS priority FROM public.clan_members cm
      WHERE cm.user_id = auth.uid() AND cm.status = 'active'
    ) ranked
    ORDER BY ranked.priority, ranked.clan_id LIMIT 1
  ) END;
$$;
REVOKE ALL ON FUNCTION public.ak31p_my_authorized_clan() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ak31p_my_authorized_clan() TO authenticated;

-- Diagnosi limitata all'account loggato: nessun dato di altri utenti viene restituito.
CREATE OR REPLACE FUNCTION public.ak31p_my_rubriche_status()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT jsonb_build_object(
   'authenticated', auth.uid() IS NOT NULL,
   'clan_id', public.ak31p_my_authorized_clan(),
   'internal_view', COALESCE(public.ak_rubrica_allowed('view_contacts'),false),
   'external_view', COALESCE(public.ak31l_can(public.ak31p_my_authorized_clan(),'view_contacts'),false),
   'external_phone', COALESCE(public.ak31l_can(public.ak31p_my_authorized_clan(),'view_phone'),false)
 );
$$;
REVOKE ALL ON FUNCTION public.ak31p_my_rubriche_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ak31p_my_rubriche_status() TO authenticated;
COMMIT;
