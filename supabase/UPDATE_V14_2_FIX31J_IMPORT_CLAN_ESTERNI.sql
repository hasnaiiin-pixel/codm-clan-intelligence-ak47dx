-- AK47DX FIX31J TEST — importazione rubrica CSV/XLSX
-- Eseguire DOPO UPDATE_V14_2_FIX31J_CLAN_ESTERNI_TEAM_INTERNI.sql.
-- Additivo, ripetibile, non modifica rubrica interna, partite o statistiche.
BEGIN;
ALTER TABLE public.ak_ext_clans DROP CONSTRAINT IF EXISTS ak_ext_clans_difficulty_check;
ALTER TABLE public.ak_ext_clans ADD CONSTRAINT ak_ext_clans_difficulty_check CHECK (difficulty BETWEEN 0 AND 5);
ALTER TABLE public.ak_ext_clans ALTER COLUMN difficulty SET DEFAULT 0;
ALTER TABLE public.ak_ext_rosters DROP CONSTRAINT IF EXISTS ak_ext_rosters_difficulty_check;
ALTER TABLE public.ak_ext_rosters ADD CONSTRAINT ak_ext_rosters_difficulty_check CHECK (difficulty BETWEEN 0 AND 5);
ALTER TABLE public.ak_ext_rosters ALTER COLUMN difficulty SET DEFAULT 0;

-- Tutta l'importazione avviene in una sola transazione PostgreSQL, protetta da RLS/permessi.
-- Nomi clan confrontati senza distinzione di maiuscole e spazi marginali.
-- Le voci gia' presenti non vengono cancellate ne' sovrascritte, salvo difficolta' quando espressamente richiesto.
-- I telefoni restano protetti e separati; un numero gia' presente non genera un referente duplicato.
CREATE OR REPLACE FUNCTION public.ak31j_bulk_import_clans(
 p_clan uuid,
 p_rows jsonb,
 p_update_existing boolean DEFAULT false
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 v_row jsonb;
 v_name text;
 v_phone text;
 v_phone_digits text;
 v_ref text;
 v_note text;
 v_segnalazione text;
 v_notes text;
 v_level integer;
 v_clan_id uuid;
 v_contact_id uuid;
 v_contact_count integer;
 v_priority integer;
 v_phone_exists boolean;
 n_created integer := 0;
 n_updated integer := 0;
 n_existed integer := 0;
 n_contacts integer := 0;
 n_contact_existing integer := 0;
 n_contact_skipped integer := 0;
 n_skipped integer := 0;
BEGIN
 IF p_clan IS NULL OR NOT public.ak31j_ext_write(p_clan) THEN
   RAISE EXCEPTION 'Non autorizzato a importare clan esterni' USING ERRCODE='42501';
 END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) < 1 OR jsonb_array_length(p_rows) > 200 THEN
   RAISE EXCEPTION 'Il file deve contenere da 1 a 200 clan';
 END IF;
 -- Serializza le importazioni simultanee dello stesso clan di AK47DX.
 PERFORM 1 FROM public.clans WHERE id=p_clan FOR UPDATE;
 FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows)
 LOOP
   IF jsonb_typeof(v_row) IS DISTINCT FROM 'object' THEN
     n_skipped := n_skipped + 1; CONTINUE;
   END IF;
   v_name := btrim(coalesce(v_row->>'name',''));
   IF length(v_name) NOT BETWEEN 2 AND 100 THEN
     n_skipped := n_skipped + 1; CONTINUE;
   END IF;
   IF coalesce(v_row->>'difficulty','') !~ '^[0-5]$' THEN
     n_skipped := n_skipped + 1; CONTINUE;
   END IF;
   v_level := (v_row->>'difficulty')::integer;
   v_phone := btrim(coalesce(v_row->>'phone',''));
   v_phone_digits := regexp_replace(v_phone,'[^0-9]','','g');
   IF v_phone<>'' AND length(v_phone_digits) NOT BETWEEN 10 AND 15 THEN
     n_skipped := n_skipped + 1; CONTINUE;
   END IF;
   v_ref := left(btrim(coalesce(v_row->>'referent','')),100);
   IF v_ref='' THEN v_ref := 'Referente principale (nome da completare)'; END IF;
   v_note := left(btrim(coalesce(v_row->>'note','')),600);
   v_segnalazione := left(btrim(coalesce(v_row->>'signal','')),500);
   v_notes := concat_ws(' — ',nullif(v_note,''),nullif(v_segnalazione,''));
   IF v_phone<>'' AND NOT public.ak_rubrica_allowed('view_phone') THEN
      RAISE EXCEPTION 'Manca il permesso per importare numeri WhatsApp' USING ERRCODE='42501';
   END IF;
   SELECT id INTO v_clan_id FROM public.ak_ext_clans
    WHERE clan_id=p_clan AND lower(btrim(name))=lower(v_name)
    LIMIT 1 FOR UPDATE;
   IF v_clan_id IS NULL THEN
     INSERT INTO public.ak_ext_clans(clan_id,name,difficulty,notes)
     VALUES(p_clan,v_name,v_level,v_notes) RETURNING id INTO v_clan_id;
     n_created := n_created+1;
   ELSE
     IF p_update_existing THEN
       UPDATE public.ak_ext_clans SET difficulty=v_level,
         notes=CASE WHEN btrim(notes)='' THEN v_notes ELSE notes END,
         updated_at=now()
         WHERE id=v_clan_id;
       n_updated := n_updated+1;
     ELSE
       n_existed := n_existed+1;
     END IF;
   END IF;
   IF v_phone<>'' THEN
     SELECT EXISTS (
       SELECT 1 FROM public.ak_ext_contacts c
       JOIN public.ak_ext_contact_phones p ON p.contact_id=c.id
       WHERE c.external_clan_id=v_clan_id AND (
           regexp_replace(p.phone,'[^0-9]','','g')=v_phone_digits
           OR (length(v_phone_digits) IN (10,12) AND length(regexp_replace(p.phone,'[^0-9]','','g')) IN (10,12)
             AND right(regexp_replace(p.phone,'[^0-9]','','g'),10)=right(v_phone_digits,10))
         )
     ) INTO v_phone_exists;
     IF v_phone_exists THEN
       n_contact_existing := n_contact_existing+1;
     ELSE
       SELECT count(*) INTO v_contact_count FROM public.ak_ext_contacts
         WHERE external_clan_id=v_clan_id AND archived=false;
       IF v_contact_count>=5 THEN
         n_contact_skipped := n_contact_skipped+1;
       ELSE
         SELECT min(s.n) INTO v_priority
         FROM generate_series(1,5) s(n)
         WHERE NOT EXISTS (SELECT 1 FROM public.ak_ext_contacts c
           WHERE c.external_clan_id=v_clan_id AND c.archived=false AND c.priority=s.n);
         IF v_priority IS NULL THEN v_priority:=5; END IF;
         INSERT INTO public.ak_ext_contacts(external_clan_id,priority,name,role_name)
         VALUES(v_clan_id,v_priority,v_ref,'Referente SCRIM') RETURNING id INTO v_contact_id;
         INSERT INTO public.ak_ext_contact_phones(contact_id,phone)
         VALUES(v_contact_id,v_phone);
         n_contacts := n_contacts+1;
       END IF;
     END IF;
   END IF;
 END LOOP;
 RETURN jsonb_build_object('total',jsonb_array_length(p_rows),'created',n_created,
  'updated',n_updated,'existing',n_existed,'skipped',n_skipped,
  'contacts_created',n_contacts,'contacts_existing',n_contact_existing,
  'contacts_skipped_limit',n_contact_skipped);
END; $$;
REVOKE ALL ON FUNCTION public.ak31j_bulk_import_clans(uuid,jsonb,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ak31j_bulk_import_clans(uuid,jsonb,boolean) TO authenticated;
COMMIT;
