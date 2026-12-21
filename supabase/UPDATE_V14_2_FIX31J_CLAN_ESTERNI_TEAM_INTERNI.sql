-- AK47DX V14.2 FIX31J TEST — migrazione ADDITIVA, NON distruttiva
-- Richiede FIX31I e le precedenti migrazioni rubrica incluse nella FIX31I.
-- Non cancella né modifica partite, giocatori, profili o Rubrica interna.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION public.ak31j_member(p_clan uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (
   SELECT 1 FROM public.clan_members cm
   WHERE cm.user_id=auth.uid() AND cm.clan_id=p_clan AND cm.status='active'
 );
$$;
CREATE OR REPLACE FUNCTION public.ak31j_staff(p_clan uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (
   SELECT 1 FROM public.clan_members cm
   WHERE cm.user_id=auth.uid() AND cm.clan_id=p_clan AND cm.status='active'
     AND cm.role IN ('owner','coach','staff')
 );
$$;
CREATE OR REPLACE FUNCTION public.ak31j_ext_read(p_clan uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT public.ak31j_member(p_clan) AND public.ak_rubrica_allowed('view_contacts');
$$;
CREATE OR REPLACE FUNCTION public.ak31j_ext_write(p_clan uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT public.ak31j_staff(p_clan) AND public.ak_rubrica_allowed('edit_contacts');
$$;

CREATE TABLE IF NOT EXISTS public.ak_ext_clans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 clan_id uuid NOT NULL REFERENCES public.clans(id) ON DELETE CASCADE,
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 100),
 tag text NOT NULL DEFAULT '',
 difficulty smallint NOT NULL DEFAULT 3 CHECK (difficulty BETWEEN 1 AND 5),
 scrim_priority smallint NOT NULL DEFAULT 3 CHECK (scrim_priority BETWEEN 1 AND 5),
 availability text NOT NULL DEFAULT '',
 logo_url text NOT NULL DEFAULT '',
 notes text NOT NULL DEFAULT '',
 archived boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(clan_id,name)
);
CREATE INDEX IF NOT EXISTS ak31j_ext_clans_org ON public.ak_ext_clans(clan_id, archived, name);

CREATE TABLE IF NOT EXISTS public.ak_ext_contacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 external_clan_id uuid NOT NULL REFERENCES public.ak_ext_clans(id) ON DELETE CASCADE,
 priority smallint NOT NULL CHECK (priority BETWEEN 1 AND 5),
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
 nickname text NOT NULL DEFAULT '',
 role_name text NOT NULL DEFAULT '',
 availability text NOT NULL DEFAULT '',
 notes text NOT NULL DEFAULT '',
 archived boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ak31j_ext_contacts_clan ON public.ak_ext_contacts(external_clan_id, priority) WHERE archived=false;

-- I numeri di telefono restano in una tabella separata, visibile solo con view_phone.
CREATE TABLE IF NOT EXISTS public.ak_ext_contact_phones (
 contact_id uuid PRIMARY KEY REFERENCES public.ak_ext_contacts(id) ON DELETE CASCADE,
 phone text NOT NULL DEFAULT '',
 updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ak_ext_rosters (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 external_clan_id uuid NOT NULL REFERENCES public.ak_ext_clans(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100),
 difficulty smallint NOT NULL DEFAULT 3 CHECK(difficulty BETWEEN 1 AND 5),
 notes text NOT NULL DEFAULT '',
 archived boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(external_clan_id,name)
);
CREATE TABLE IF NOT EXISTS public.ak_ext_players (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 external_clan_id uuid NOT NULL REFERENCES public.ak_ext_clans(id) ON DELETE CASCADE,
 nickname text NOT NULL CHECK(length(btrim(nickname)) BETWEEN 1 AND 100),
 uid_codm text NOT NULL DEFAULT '',
 role_name text NOT NULL DEFAULT '',
 notes text NOT NULL DEFAULT '',
 archived boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ak31j_ext_players_clan ON public.ak_ext_players(external_clan_id,archived,nickname);
CREATE TABLE IF NOT EXISTS public.ak_ext_roster_players (
 roster_id uuid NOT NULL REFERENCES public.ak_ext_rosters(id) ON DELETE CASCADE,
 player_id uuid NOT NULL REFERENCES public.ak_ext_players(id) ON DELETE CASCADE,
 is_reserve boolean NOT NULL DEFAULT false,
 added_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(roster_id,player_id)
);

-- Protezione contro contatti >5 anche con richieste concorrenti o fuori interfaccia.
CREATE OR REPLACE FUNCTION public.ak31j_contacts_validate()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE n integer;
BEGIN
 IF NEW.archived THEN RETURN NEW; END IF;
 PERFORM 1 FROM public.ak_ext_clans WHERE id=NEW.external_clan_id FOR UPDATE;
 SELECT count(*) INTO n FROM public.ak_ext_contacts
 WHERE external_clan_id=NEW.external_clan_id AND archived=false AND id<>NEW.id;
 IF n>=5 THEN RAISE EXCEPTION 'Massimo 5 referenti attivi per clan'; END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS ak31j_contacts_limit ON public.ak_ext_contacts;
CREATE TRIGGER ak31j_contacts_limit BEFORE INSERT OR UPDATE OF archived,external_clan_id
ON public.ak_ext_contacts FOR EACH ROW EXECUTE FUNCTION public.ak31j_contacts_validate();

-- Evita inserimenti di membri di un clan in roster di un clan diverso.
CREATE OR REPLACE FUNCTION public.ak31j_roster_player_validate()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.ak_ext_rosters r JOIN public.ak_ext_players p
   ON p.external_clan_id=r.external_clan_id WHERE r.id=NEW.roster_id AND p.id=NEW.player_id)
 THEN RAISE EXCEPTION 'Roster e giocatore appartengono a clan diversi'; END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS ak31j_roster_player_check ON public.ak_ext_roster_players;
CREATE TRIGGER ak31j_roster_player_check BEFORE INSERT OR UPDATE ON public.ak_ext_roster_players
FOR EACH ROW EXECUTE FUNCTION public.ak31j_roster_player_validate();

CREATE TABLE IF NOT EXISTS public.ak_internal_teams (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 clan_id uuid NOT NULL REFERENCES public.clans(id) ON DELETE CASCADE,
 code text NOT NULL CHECK(code IN ('DOOMSDEY','NIGHTMARE','PHOBIA')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(clan_id,code)
);
CREATE TABLE IF NOT EXISTS public.ak_internal_team_players (
 team_id uuid NOT NULL REFERENCES public.ak_internal_teams(id) ON DELETE CASCADE,
 player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
 is_reserve boolean NOT NULL DEFAULT false,
 joined_at timestamptz NOT NULL DEFAULT now(),
 left_at timestamptz,
 PRIMARY KEY(team_id,player_id)
);
CREATE TABLE IF NOT EXISTS public.ak_internal_match_teams (
 match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
 team_id uuid NOT NULL REFERENCES public.ak_internal_teams(id) ON DELETE CASCADE,
 encounter_type text NOT NULL CHECK(encounter_type IN ('scrim','amichevole')),
 team_side text NOT NULL CHECK(team_side IN ('ALLY','ENEMY')),
 result text NOT NULL CHECK(result IN ('WIN','LOSE','DRAW')),
 external_clan_id uuid REFERENCES public.ak_ext_clans(id) ON DELETE SET NULL,
 external_roster_id uuid REFERENCES public.ak_ext_rosters(id) ON DELETE SET NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(match_id,team_id)
);
CREATE INDEX IF NOT EXISTS ak31j_internal_map_team_idx ON public.ak_internal_match_teams(team_id,encounter_type,match_id);

CREATE OR REPLACE FUNCTION public.ak31j_team_player_validate()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.ak_internal_teams t JOIN public.players p ON p.clan_id=t.clan_id
  WHERE t.id=NEW.team_id AND p.id=NEW.player_id)
 THEN RAISE EXCEPTION 'Il giocatore non appartiene al clan del team'; END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS ak31j_team_player_check ON public.ak_internal_team_players;
CREATE TRIGGER ak31j_team_player_check BEFORE INSERT OR UPDATE ON public.ak_internal_team_players
FOR EACH ROW EXECUTE FUNCTION public.ak31j_team_player_validate();
CREATE OR REPLACE FUNCTION public.ak31j_team_match_validate()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE n integer;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.ak_internal_teams t JOIN public.matches m ON m.clan_id=t.clan_id
  WHERE t.id=NEW.team_id AND m.id=NEW.match_id)
 THEN RAISE EXCEPTION 'Team e partita appartengono a clan diversi'; END IF;
 IF NEW.external_clan_id IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM public.ak_ext_clans e JOIN public.ak_internal_teams t ON t.clan_id=e.clan_id
   WHERE e.id=NEW.external_clan_id AND t.id=NEW.team_id)
 THEN RAISE EXCEPTION 'Clan avversario non appartenente al tuo clan AK47DX'; END IF;
 IF NEW.external_roster_id IS NOT NULL AND
   NOT EXISTS (SELECT 1 FROM public.ak_ext_rosters r WHERE r.id=NEW.external_roster_id AND r.external_clan_id=NEW.external_clan_id)
 THEN RAISE EXCEPTION 'Roster avversario non appartenente al clan selezionato'; END IF;
 -- Lock serializzato per prevenire classificazioni concorrenti incompatibili.
 PERFORM 1 FROM public.matches WHERE id=NEW.match_id FOR UPDATE;
 SELECT count(*) INTO n FROM public.ak_internal_match_teams WHERE match_id=NEW.match_id AND team_id<>NEW.team_id;
 IF n>=2 THEN RAISE EXCEPTION 'Massimo 2 team interni nella stessa partita'; END IF;
 IF n>0 AND EXISTS (SELECT 1 FROM public.ak_internal_match_teams WHERE match_id=NEW.match_id
   AND team_id<>NEW.team_id AND team_side=NEW.team_side)
 THEN RAISE EXCEPTION 'Due team nello stesso derby devono avere lati differenti'; END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS ak31j_team_match_check ON public.ak_internal_match_teams;
CREATE TRIGGER ak31j_team_match_check BEFORE INSERT OR UPDATE ON public.ak_internal_match_teams
FOR EACH ROW EXECUTE FUNCTION public.ak31j_team_match_validate();

-- Per gli archivi esistenti NON inventiamo a quale team appartenevano: classificazione manuale.
INSERT INTO public.ak_internal_teams(clan_id,code)
SELECT c.id, t.code FROM public.clans c
CROSS JOIN (VALUES('DOOMSDEY'),('NIGHTMARE'),('PHOBIA')) t(code)
ON CONFLICT(clan_id,code) DO NOTHING;

-- Row Level Security: visualizzazione e modifica solo per utenti autorizzati del clan.
ALTER TABLE public.ak_ext_clans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ak_ext_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ak_ext_contact_phones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ak_ext_rosters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ak_ext_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ak_ext_roster_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ak_internal_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ak_internal_team_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ak_internal_match_teams ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ak31j_ext_clan_sel ON public.ak_ext_clans;
CREATE POLICY ak31j_ext_clan_sel ON public.ak_ext_clans FOR SELECT TO authenticated USING (public.ak31j_ext_read(clan_id));
DROP POLICY IF EXISTS ak31j_ext_clan_ins ON public.ak_ext_clans;
CREATE POLICY ak31j_ext_clan_ins ON public.ak_ext_clans FOR INSERT TO authenticated WITH CHECK (public.ak31j_ext_write(clan_id));
DROP POLICY IF EXISTS ak31j_ext_clan_upd ON public.ak_ext_clans;
CREATE POLICY ak31j_ext_clan_upd ON public.ak_ext_clans FOR UPDATE TO authenticated USING(public.ak31j_ext_write(clan_id)) WITH CHECK(public.ak31j_ext_write(clan_id));
DROP POLICY IF EXISTS ak31j_ext_clan_del ON public.ak_ext_clans;
CREATE POLICY ak31j_ext_clan_del ON public.ak_ext_clans FOR DELETE TO authenticated USING(public.ak31j_ext_write(clan_id));

DROP POLICY IF EXISTS ak31j_ext_contact_sel ON public.ak_ext_contacts;
CREATE POLICY ak31j_ext_contact_sel ON public.ak_ext_contacts FOR SELECT TO authenticated USING (
 EXISTS(SELECT 1 FROM public.ak_ext_clans c WHERE c.id=external_clan_id AND public.ak31j_ext_read(c.clan_id)));
DROP POLICY IF EXISTS ak31j_ext_contact_write ON public.ak_ext_contacts;
CREATE POLICY ak31j_ext_contact_write ON public.ak_ext_contacts FOR ALL TO authenticated USING (
 EXISTS(SELECT 1 FROM public.ak_ext_clans c WHERE c.id=external_clan_id AND public.ak31j_ext_write(c.clan_id))) WITH CHECK (
 EXISTS(SELECT 1 FROM public.ak_ext_clans c WHERE c.id=external_clan_id AND public.ak31j_ext_write(c.clan_id)));

DROP POLICY IF EXISTS ak31j_ext_phone_sel ON public.ak_ext_contact_phones;
CREATE POLICY ak31j_ext_phone_sel ON public.ak_ext_contact_phones FOR SELECT TO authenticated USING (
 public.ak_rubrica_allowed('view_phone') AND EXISTS(SELECT 1 FROM public.ak_ext_contacts k JOIN public.ak_ext_clans c ON c.id=k.external_clan_id WHERE k.id=contact_id AND public.ak31j_ext_read(c.clan_id)));
DROP POLICY IF EXISTS ak31j_ext_phone_write ON public.ak_ext_contact_phones;
CREATE POLICY ak31j_ext_phone_write ON public.ak_ext_contact_phones FOR ALL TO authenticated USING (
 public.ak_rubrica_allowed('view_phone') AND EXISTS(SELECT 1 FROM public.ak_ext_contacts k JOIN public.ak_ext_clans c ON c.id=k.external_clan_id WHERE k.id=contact_id AND public.ak31j_ext_write(c.clan_id))) WITH CHECK (
 public.ak_rubrica_allowed('view_phone') AND EXISTS(SELECT 1 FROM public.ak_ext_contacts k JOIN public.ak_ext_clans c ON c.id=k.external_clan_id WHERE k.id=contact_id AND public.ak31j_ext_write(c.clan_id)));

DROP POLICY IF EXISTS ak31j_ext_roster_sel ON public.ak_ext_rosters;
CREATE POLICY ak31j_ext_roster_sel ON public.ak_ext_rosters FOR SELECT TO authenticated USING (
 EXISTS(SELECT 1 FROM public.ak_ext_clans c WHERE c.id=external_clan_id AND public.ak31j_ext_read(c.clan_id)));
DROP POLICY IF EXISTS ak31j_ext_roster_write ON public.ak_ext_rosters;
CREATE POLICY ak31j_ext_roster_write ON public.ak_ext_rosters FOR ALL TO authenticated USING (
 EXISTS(SELECT 1 FROM public.ak_ext_clans c WHERE c.id=external_clan_id AND public.ak31j_ext_write(c.clan_id))) WITH CHECK (
 EXISTS(SELECT 1 FROM public.ak_ext_clans c WHERE c.id=external_clan_id AND public.ak31j_ext_write(c.clan_id)));

DROP POLICY IF EXISTS ak31j_ext_player_sel ON public.ak_ext_players;
CREATE POLICY ak31j_ext_player_sel ON public.ak_ext_players FOR SELECT TO authenticated USING (
 EXISTS(SELECT 1 FROM public.ak_ext_clans c WHERE c.id=external_clan_id AND public.ak31j_ext_read(c.clan_id)));
DROP POLICY IF EXISTS ak31j_ext_player_write ON public.ak_ext_players;
CREATE POLICY ak31j_ext_player_write ON public.ak_ext_players FOR ALL TO authenticated USING (
 EXISTS(SELECT 1 FROM public.ak_ext_clans c WHERE c.id=external_clan_id AND public.ak31j_ext_write(c.clan_id))) WITH CHECK (
 EXISTS(SELECT 1 FROM public.ak_ext_clans c WHERE c.id=external_clan_id AND public.ak31j_ext_write(c.clan_id)));

DROP POLICY IF EXISTS ak31j_ext_roster_player_sel ON public.ak_ext_roster_players;
CREATE POLICY ak31j_ext_roster_player_sel ON public.ak_ext_roster_players FOR SELECT TO authenticated USING (
 EXISTS(SELECT 1 FROM public.ak_ext_rosters r JOIN public.ak_ext_clans c ON c.id=r.external_clan_id WHERE r.id=roster_id AND public.ak31j_ext_read(c.clan_id)));
DROP POLICY IF EXISTS ak31j_ext_roster_player_write ON public.ak_ext_roster_players;
CREATE POLICY ak31j_ext_roster_player_write ON public.ak_ext_roster_players FOR ALL TO authenticated USING (
 EXISTS(SELECT 1 FROM public.ak_ext_rosters r JOIN public.ak_ext_clans c ON c.id=r.external_clan_id WHERE r.id=roster_id AND public.ak31j_ext_write(c.clan_id))) WITH CHECK (
 EXISTS(SELECT 1 FROM public.ak_ext_rosters r JOIN public.ak_ext_clans c ON c.id=r.external_clan_id WHERE r.id=roster_id AND public.ak31j_ext_write(c.clan_id)));

DROP POLICY IF EXISTS ak31j_internal_team_sel ON public.ak_internal_teams;
CREATE POLICY ak31j_internal_team_sel ON public.ak_internal_teams FOR SELECT TO authenticated USING(public.ak31j_member(clan_id));
DROP POLICY IF EXISTS ak31j_internal_team_write ON public.ak_internal_teams;
CREATE POLICY ak31j_internal_team_write ON public.ak_internal_teams FOR ALL TO authenticated USING(public.ak31j_staff(clan_id)) WITH CHECK(public.ak31j_staff(clan_id));
DROP POLICY IF EXISTS ak31j_internal_players_sel ON public.ak_internal_team_players;
CREATE POLICY ak31j_internal_players_sel ON public.ak_internal_team_players FOR SELECT TO authenticated USING(
 EXISTS(SELECT 1 FROM public.ak_internal_teams t WHERE t.id=team_id AND public.ak31j_member(t.clan_id)));
DROP POLICY IF EXISTS ak31j_internal_players_write ON public.ak_internal_team_players;
CREATE POLICY ak31j_internal_players_write ON public.ak_internal_team_players FOR ALL TO authenticated USING(
 EXISTS(SELECT 1 FROM public.ak_internal_teams t WHERE t.id=team_id AND public.ak31j_staff(t.clan_id))) WITH CHECK(
 EXISTS(SELECT 1 FROM public.ak_internal_teams t WHERE t.id=team_id AND public.ak31j_staff(t.clan_id)));
DROP POLICY IF EXISTS ak31j_internal_match_sel ON public.ak_internal_match_teams;
CREATE POLICY ak31j_internal_match_sel ON public.ak_internal_match_teams FOR SELECT TO authenticated USING(
 EXISTS(SELECT 1 FROM public.ak_internal_teams t WHERE t.id=team_id AND public.ak31j_member(t.clan_id)));
DROP POLICY IF EXISTS ak31j_internal_match_write ON public.ak_internal_match_teams;
CREATE POLICY ak31j_internal_match_write ON public.ak_internal_match_teams FOR ALL TO authenticated USING(
 EXISTS(SELECT 1 FROM public.ak_internal_teams t WHERE t.id=team_id AND public.ak31j_staff(t.clan_id))) WITH CHECK(
 EXISTS(SELECT 1 FROM public.ak_internal_teams t WHERE t.id=team_id AND public.ak31j_staff(t.clan_id)));

REVOKE ALL ON public.ak_ext_clans,public.ak_ext_contacts,public.ak_ext_contact_phones,
 public.ak_ext_rosters,public.ak_ext_players,public.ak_ext_roster_players,
 public.ak_internal_teams,public.ak_internal_team_players,public.ak_internal_match_teams FROM PUBLIC,anon;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.ak_ext_clans,public.ak_ext_contacts,public.ak_ext_contact_phones,
 public.ak_ext_rosters,public.ak_ext_players,public.ak_ext_roster_players,
 public.ak_internal_teams,public.ak_internal_team_players,public.ak_internal_match_teams TO authenticated;
REVOKE ALL ON FUNCTION public.ak31j_member(uuid),public.ak31j_staff(uuid),public.ak31j_ext_read(uuid),public.ak31j_ext_write(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ak31j_member(uuid),public.ak31j_staff(uuid),public.ak31j_ext_read(uuid),public.ak31j_ext_write(uuid) TO authenticated;
-- Riordino atomico dei referenti senza priorita duplicate o perdita dati.
CREATE OR REPLACE FUNCTION public.ak31j_swap_referents(p_first uuid,p_second uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a public.ak_ext_contacts%ROWTYPE; b public.ak_ext_contacts%ROWTYPE; v_clan uuid;
BEGIN
 IF p_first=p_second THEN RETURN true; END IF;
 SELECT * INTO a FROM public.ak_ext_contacts WHERE id=p_first AND archived=false FOR UPDATE;
 SELECT * INTO b FROM public.ak_ext_contacts WHERE id=p_second AND archived=false FOR UPDATE;
 IF a.id IS NULL OR b.id IS NULL OR a.external_clan_id<>b.external_clan_id THEN RAISE EXCEPTION 'Referenti non validi'; END IF;
 SELECT clan_id INTO v_clan FROM public.ak_ext_clans WHERE id=a.external_clan_id;
 IF NOT public.ak31j_ext_write(v_clan) THEN RAISE EXCEPTION 'Permesso negato' USING ERRCODE='42501'; END IF;
 UPDATE public.ak_ext_contacts SET priority = CASE WHEN id=a.id THEN b.priority ELSE a.priority END
 WHERE id IN (a.id,b.id);
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.ak31j_swap_referents(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ak31j_swap_referents(uuid,uuid) TO authenticated;
COMMIT;
