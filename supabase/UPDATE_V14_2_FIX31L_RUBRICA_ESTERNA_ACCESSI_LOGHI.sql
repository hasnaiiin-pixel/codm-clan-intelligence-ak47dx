-- AK47DX FIX31L - installare DOPO FIX31J. Migrazione additiva, non elimina i contatti.
-- La Rubrica AK47DX interna e i suoi permessi restano invariati.
BEGIN;
CREATE TABLE IF NOT EXISTS public.ak_ext_access (
  clan_id uuid NOT NULL REFERENCES public.clans(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  view_contacts boolean NOT NULL DEFAULT false,
  edit_contacts boolean NOT NULL DEFAULT false,
  view_phone boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(clan_id,user_id),
  CONSTRAINT ak31l_access_flags CHECK ((NOT edit_contacts OR view_contacts) AND (NOT view_phone OR view_contacts))
);
ALTER TABLE public.ak_ext_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ak_ext_access FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.ak31l_owner(p_clan uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS(
 SELECT 1 FROM public.clan_members cm WHERE cm.clan_id=p_clan AND cm.user_id=auth.uid()
 AND cm.status='active' AND cm.role='owner');
$$;
CREATE OR REPLACE FUNCTION public.ak31l_can(p_clan uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT public.ak31l_owner(p_clan) OR (
 auth.uid() IS NOT NULL AND EXISTS (
 SELECT 1 FROM public.ak_ext_access a WHERE a.clan_id=p_clan AND a.user_id=auth.uid()
 AND CASE p_permission
   WHEN 'view_contacts' THEN a.view_contacts
   WHEN 'view_phone' THEN a.view_contacts AND a.view_phone
   WHEN 'edit_contacts' THEN a.view_contacts AND a.edit_contacts AND public.ak31j_staff(p_clan)
   ELSE false END));
$$;
CREATE OR REPLACE FUNCTION public.ak31l_my_access(p_clan uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT jsonb_build_object(
 'view_contacts',public.ak31l_can(p_clan,'view_contacts'),
 'edit_contacts',public.ak31l_can(p_clan,'edit_contacts'),
 'view_phone',public.ak31l_can(p_clan,'view_phone'),
 'manage_access',public.ak31l_owner(p_clan));
$$;
CREATE OR REPLACE FUNCTION public.ak31l_access_list(p_clan uuid)
RETURNS TABLE(user_id uuid,email text,view_contacts boolean,edit_contacts boolean,view_phone boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF NOT public.ak31l_owner(p_clan) THEN RAISE EXCEPTION 'Solo Owner può vedere gli accessi' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT a.user_id,u.email::text,a.view_contacts,a.edit_contacts,a.view_phone
 FROM public.ak_ext_access a JOIN auth.users u ON u.id=a.user_id
 WHERE a.clan_id=p_clan ORDER BY lower(u.email);
END;$$;
CREATE OR REPLACE FUNCTION public.ak31l_access_save(p_clan uuid,p_email text,p_view boolean,p_edit boolean,p_phone boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid;
BEGIN
 IF NOT public.ak31l_owner(p_clan) THEN RAISE EXCEPTION 'Solo Owner può autorizzare accessi' USING ERRCODE='42501'; END IF;
 IF length(btrim(p_email))<5 THEN RAISE EXCEPTION 'Email richiesta'; END IF;
 SELECT u.id INTO v_user FROM auth.users u WHERE lower(u.email)=lower(btrim(p_email)) LIMIT 1;
 IF v_user IS NULL THEN RAISE EXCEPTION 'Account non trovato: deve prima registrarsi al sito'; END IF;
 IF p_edit AND NOT EXISTS (SELECT 1 FROM public.clan_members m WHERE m.user_id=v_user AND m.clan_id=p_clan AND m.status='active' AND m.role IN('owner','coach','staff'))
 THEN RAISE EXCEPTION 'Per modificare la rubrica è necessario un ruolo Owner, Coach o Staff attivo'; END IF;
 INSERT INTO public.ak_ext_access(clan_id,user_id,view_contacts,edit_contacts,view_phone,updated_by)
 VALUES(p_clan,v_user,p_view,COALESCE(p_edit,false) AND p_view,COALESCE(p_phone,false) AND p_view,auth.uid())
 ON CONFLICT(clan_id,user_id) DO UPDATE SET view_contacts=EXCLUDED.view_contacts,edit_contacts=EXCLUDED.edit_contacts,view_phone=EXCLUDED.view_phone,updated_by=auth.uid(),updated_at=now();
 RETURN true;
END;$$;
CREATE OR REPLACE FUNCTION public.ak31l_access_revoke(p_clan uuid,p_user uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF NOT public.ak31l_owner(p_clan) THEN RAISE EXCEPTION 'Solo Owner può revocare accessi' USING ERRCODE='42501'; END IF;
 IF p_user=auth.uid() THEN RAISE EXCEPTION 'Non revocare il proprio account Owner'; END IF;
 DELETE FROM public.ak_ext_access WHERE clan_id=p_clan AND user_id=p_user;
 RETURN true;
END;$$;

-- I nuovi permessi si applicano realmente via RLS, non solo alla pagina UI.
CREATE OR REPLACE FUNCTION public.ak31j_ext_read(p_clan uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT public.ak31l_can(p_clan,'view_contacts');
$$;
CREATE OR REPLACE FUNCTION public.ak31j_ext_write(p_clan uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT public.ak31l_can(p_clan,'edit_contacts');
$$;
DROP POLICY IF EXISTS ak31j_ext_phone_sel ON public.ak_ext_contact_phones;
CREATE POLICY ak31j_ext_phone_sel ON public.ak_ext_contact_phones FOR SELECT TO authenticated USING (
 EXISTS(SELECT 1 FROM public.ak_ext_contacts k JOIN public.ak_ext_clans c ON c.id=k.external_clan_id
 WHERE k.id=contact_id AND public.ak31l_can(c.clan_id,'view_phone')));
DROP POLICY IF EXISTS ak31j_ext_phone_write ON public.ak_ext_contact_phones;
CREATE POLICY ak31j_ext_phone_write ON public.ak_ext_contact_phones FOR ALL TO authenticated USING (
 EXISTS(SELECT 1 FROM public.ak_ext_contacts k JOIN public.ak_ext_clans c ON c.id=k.external_clan_id
 WHERE k.id=contact_id AND public.ak31l_can(c.clan_id,'edit_contacts') AND public.ak31l_can(c.clan_id,'view_phone')))
 WITH CHECK(EXISTS(SELECT 1 FROM public.ak_ext_contacts k JOIN public.ak_ext_clans c ON c.id=k.external_clan_id
 WHERE k.id=contact_id AND public.ak31l_can(c.clan_id,'edit_contacts') AND public.ak31l_can(c.clan_id,'view_phone')));

-- Compatibilità con il vecchio archivio: 0 sconosciuto, 1 verde->Normale, 2 giallo->Intermedio, 3 rosso->Difficile.
UPDATE public.ak_ext_clans SET difficulty=3 WHERE difficulty IN (4,5);
UPDATE public.ak_ext_rosters SET difficulty=3 WHERE difficulty IN (4,5);
-- Il valore 0 indica clan ancora non valutato: utile per la rubrica importata.
ALTER TABLE public.ak_ext_clans DROP CONSTRAINT IF EXISTS ak_ext_clans_difficulty_check;
ALTER TABLE public.ak_ext_clans DROP CONSTRAINT IF EXISTS ak31l_ext_difficulty_check;
ALTER TABLE public.ak_ext_clans ADD CONSTRAINT ak31l_ext_difficulty_check CHECK(difficulty BETWEEN 0 AND 3);
ALTER TABLE public.ak_ext_rosters DROP CONSTRAINT IF EXISTS ak_ext_rosters_difficulty_check;
ALTER TABLE public.ak_ext_rosters DROP CONSTRAINT IF EXISTS ak31l_roster_difficulty_check;
ALTER TABLE public.ak_ext_rosters ADD CONSTRAINT ak31l_roster_difficulty_check CHECK(difficulty BETWEEN 0 AND 3);

-- I loghi non contengono numeri personali. Bucket pubblico, sola scrittura staff autorizzato.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('ak-external-clan-logos','ak-external-clan-logos',true,2000000,ARRAY['image/png','image/jpeg','image/webp'])
ON CONFLICT(id) DO UPDATE SET public=true,file_size_limit=2000000,allowed_mime_types=EXCLUDED.allowed_mime_types;
DROP POLICY IF EXISTS ak31l_ext_logos_staff_insert ON storage.objects;
CREATE POLICY ak31l_ext_logos_staff_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK(bucket_id='ak-external-clan-logos' AND
 CASE WHEN split_part(name,'/',1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 THEN public.ak31l_can(split_part(name,'/',1)::uuid,'edit_contacts') ELSE false END);

REVOKE ALL ON FUNCTION public.ak31l_owner(uuid),public.ak31l_can(uuid,text),public.ak31l_my_access(uuid),
 public.ak31l_access_list(uuid),public.ak31l_access_save(uuid,text,boolean,boolean,boolean),public.ak31l_access_revoke(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ak31l_owner(uuid),public.ak31l_can(uuid,text),public.ak31l_my_access(uuid),
 public.ak31l_access_list(uuid),public.ak31l_access_save(uuid,text,boolean,boolean,boolean),public.ak31l_access_revoke(uuid,uuid) TO authenticated;
COMMIT;
