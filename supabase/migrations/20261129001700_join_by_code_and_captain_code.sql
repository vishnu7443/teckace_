-- ============================================================================
-- Migration: 20261129001700_join_by_code_and_captain_code.sql
-- Purpose:   Enable direct join-by-code lookup across open events without
--            requiring students to know exact team names or slugs, persist the
--            team leader's shareable join code strictly for the captain, and
--            preserve all memberships/progress persistently.
-- Depends:   20261129001600_campus_auth_peer_voting_and_auto_eval.sql
-- ============================================================================

ALTER TABLE public.team_secrets
  ADD COLUMN IF NOT EXISTS join_code_lookup text NULL,
  ADD COLUMN IF NOT EXISTS captain_display_code text NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_team_secrets_code_lookup
  ON public.team_secrets (join_code_lookup)
  WHERE join_code_lookup IS NOT NULL;

CREATE OR REPLACE FUNCTION public.fn_normalize_team_join_code(p_raw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT upper(regexp_replace(COALESCE(p_raw, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

REVOKE ALL ON FUNCTION public.fn_normalize_team_join_code(text) FROM PUBLIC, anon, authenticated;

-- Upgrade team creation to persist 8-char unambiguous code for captain sharing + fast indexed lookup
CREATE OR REPLACE FUNCTION public.rpc_create_team_with_join_code(
  p_event_slug text,
  p_team_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_event public.events;
  v_team_id uuid;
  v_clean_name text := btrim(COALESCE(p_team_name, ''));
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_join_code text := '';
  v_lookup text := '';
  v_i int;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required to create a team' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean_name) < 2 OR char_length(v_clean_name) > 80 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: team name must be 2 to 80 characters' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE slug = btrim(COALESCE(p_event_slug, ''));
  IF v_event.id IS NULL OR v_event.status NOT IN ('published', 'live') THEN
    RAISE EXCEPTION 'EVENT_NOT_OPEN: team registration is closed for this event' USING ERRCODE = 'P0001';
  END IF;

  IF public.my_active_team_id(v_event.id) IS NOT NULL THEN
    RAISE EXCEPTION 'ALREADY_IN_TEAM: you are already registered in a team for this event' USING ERRCODE = 'P0001';
  END IF;

  LOOP
    v_join_code := '';
    FOR v_i IN 1..8 LOOP
      v_join_code := v_join_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    END LOOP;
    v_lookup := encode(extensions.digest(convert_to(v_join_code, 'UTF8'), 'sha256'), 'hex');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.team_secrets ts WHERE ts.join_code_lookup = v_lookup);
  END LOOP;

  BEGIN
    INSERT INTO public.teams (event_id, name, status, created_by)
    VALUES (
      v_event.id,
      v_clean_name,
      CASE WHEN v_event.status = 'live' THEN 'active'::public.team_status ELSE 'registered'::public.team_status END,
      v_user_id
    )
    RETURNING id INTO v_team_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'TEAM_NAME_TAKEN: a team with that name already exists in this event' USING ERRCODE = 'P0001';
  END;

  INSERT INTO public.team_secrets (
    team_id, event_id, join_code_hash, join_code_lookup, captain_display_code
  )
  VALUES (
    v_team_id,
    v_event.id,
    extensions.crypt(v_join_code, extensions.gen_salt('bf')),
    v_lookup,
    v_join_code
  );

  INSERT INTO public.team_members (event_id, team_id, user_id, member_role, status)
  VALUES (v_event.id, v_team_id, v_user_id, 'captain', 'active');

  PERFORM public.fn_recalculate_team_individual_scores(v_event.id, v_team_id);

  RETURN jsonb_build_object(
    'eventId', v_event.id,
    'teamId', v_team_id,
    'teamName', v_clean_name,
    'joinCode', v_join_code,
    'minTeamSize', v_event.min_team_size,
    'maxTeamSize', v_event.max_team_size
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_team_with_join_code(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_create_team_with_join_code(text, text) TO authenticated;

-- Direct Join By Code: requires ONLY the shareable Team Join Code (finds open event & team securely)
CREATE OR REPLACE FUNCTION public.rpc_join_team_by_code(
  p_join_code text,
  p_event_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_clean_code text := public.fn_normalize_team_join_code(p_join_code);
  v_lookup text;
  v_secret public.team_secrets;
  v_team public.teams;
  v_event public.events;
  v_member_cnt int := 0;
  v_fail_cnt int := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required to join a team' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean_code) < 4 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: enter a valid team join code' USING ERRCODE = 'P0001';
  END IF;

  v_lookup := encode(extensions.digest(convert_to(v_clean_code, 'UTF8'), 'sha256'), 'hex');

  SELECT ts.* INTO v_secret
  FROM public.team_secrets ts
  JOIN public.events e ON e.id = ts.event_id
  WHERE ts.join_code_lookup = v_lookup
    AND (p_event_id IS NULL OR ts.event_id = p_event_id)
    AND e.status IN ('published', 'live')
  LIMIT 1;

  IF v_secret.team_id IS NULL THEN
    IF p_event_id IS NOT NULL THEN
      INSERT INTO public.team_join_attempts (event_id, user_id, succeeded)
      VALUES (p_event_id, v_user_id, false);
    END IF;
    RAISE EXCEPTION 'FORBIDDEN: invalid or expired team join code' USING ERRCODE = '42501';
  END IF;

  SELECT COUNT(*)::int INTO v_fail_cnt
  FROM public.team_join_attempts tja
  WHERE tja.event_id = v_secret.event_id
    AND tja.user_id = v_user_id
    AND tja.succeeded = false
    AND tja.attempted_at > (pg_catalog.now() - interval '10 minutes');

  IF v_fail_cnt >= 10 THEN
    RAISE EXCEPTION 'RATE_LIMITED: too many invalid join code attempts; wait a few minutes' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = v_secret.event_id;
  SELECT * INTO v_team FROM public.teams WHERE id = v_secret.team_id AND event_id = v_secret.event_id FOR UPDATE;

  IF v_event.id IS NULL OR v_team.id IS NULL OR v_event.status NOT IN ('published', 'live') THEN
    RAISE EXCEPTION 'EVENT_NOT_OPEN: team joining is closed for this event' USING ERRCODE = 'P0001';
  END IF;

  IF extensions.crypt(v_clean_code, v_secret.join_code_hash) <> v_secret.join_code_hash THEN
    INSERT INTO public.team_join_attempts (event_id, user_id, succeeded)
    VALUES (v_event.id, v_user_id, false);
    RAISE EXCEPTION 'FORBIDDEN: invalid team join code' USING ERRCODE = '42501';
  END IF;

  IF public.my_active_team_id(v_event.id) IS NOT NULL THEN
    RAISE EXCEPTION 'ALREADY_IN_TEAM: you already belong to an active team in this event' USING ERRCODE = 'P0001';
  END IF;

  SELECT COUNT(*)::int INTO v_member_cnt
  FROM public.team_members tm
  WHERE tm.event_id = v_event.id AND tm.team_id = v_team.id AND tm.status = 'active';

  IF v_member_cnt >= v_event.max_team_size THEN
    RAISE EXCEPTION 'TEAM_FULL: team has reached maximum size of % members', v_event.max_team_size USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.team_join_attempts (event_id, user_id, succeeded) VALUES (v_event.id, v_user_id, true);
  INSERT INTO public.team_members (event_id, team_id, user_id, member_role, status)
  VALUES (v_event.id, v_team.id, v_user_id, 'member', 'active');

  PERFORM public.fn_recalculate_team_individual_scores(v_event.id, v_team.id);

  RETURN jsonb_build_object(
    'joined', true,
    'eventId', v_event.id,
    'eventSlug', v_event.slug,
    'eventTitle', v_event.title,
    'teamId', v_team.id,
    'teamName', v_team.name,
    'memberCount', v_member_cnt + 1,
    'minTeamSize', v_event.min_team_size,
    'maxTeamSize', v_event.max_team_size
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_join_team_by_code(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_join_team_by_code(text, uuid) TO authenticated;

-- Upgrade existing named join RPC to also normalize join code safely
CREATE OR REPLACE FUNCTION public.rpc_join_team_with_code(
  p_event_slug text,
  p_team_name text,
  p_join_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_event public.events;
  v_team public.teams;
  v_secret public.team_secrets;
  v_member_cnt int := 0;
  v_fail_cnt int := 0;
  v_clean_code text := public.fn_normalize_team_join_code(p_join_code);
  v_norm_name text := lower(btrim(regexp_replace(COALESCE(p_team_name, ''), '\s+', ' ', 'g')));
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required to join a team' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE slug = btrim(COALESCE(p_event_slug, ''));
  IF v_event.id IS NULL OR v_event.status NOT IN ('published', 'live') THEN
    RAISE EXCEPTION 'EVENT_NOT_OPEN: team joining is not open' USING ERRCODE = 'P0001';
  END IF;

  IF public.my_active_team_id(v_event.id) IS NOT NULL THEN
    RAISE EXCEPTION 'ALREADY_IN_TEAM: you already belong to an active team in this event' USING ERRCODE = 'P0001';
  END IF;

  SELECT COUNT(*)::int INTO v_fail_cnt
  FROM public.team_join_attempts tja
  WHERE tja.event_id = v_event.id
    AND tja.user_id = v_user_id
    AND tja.succeeded = false
    AND tja.attempted_at > (pg_catalog.now() - interval '10 minutes');

  IF v_fail_cnt >= 10 THEN
    RAISE EXCEPTION 'RATE_LIMITED: too many invalid join code attempts; wait a few minutes' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_team
  FROM public.teams t
  WHERE t.event_id = v_event.id AND t.normalized_name = v_norm_name
  FOR UPDATE;

  IF v_team.id IS NULL THEN
    INSERT INTO public.team_join_attempts (event_id, user_id, succeeded) VALUES (v_event.id, v_user_id, false);
    RAISE EXCEPTION 'NOT_FOUND: team name not found in this event' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_secret FROM public.team_secrets WHERE team_id = v_team.id AND event_id = v_event.id;
  IF v_secret.join_code_hash IS NULL OR extensions.crypt(v_clean_code, v_secret.join_code_hash) <> v_secret.join_code_hash THEN
    INSERT INTO public.team_join_attempts (event_id, user_id, succeeded) VALUES (v_event.id, v_user_id, false);
    RAISE EXCEPTION 'FORBIDDEN: invalid team join code' USING ERRCODE = '42501';
  END IF;

  SELECT COUNT(*)::int INTO v_member_cnt
  FROM public.team_members tm
  WHERE tm.event_id = v_event.id AND tm.team_id = v_team.id AND tm.status = 'active';

  IF v_member_cnt >= v_event.max_team_size THEN
    RAISE EXCEPTION 'TEAM_FULL: team has reached maximum size of % members', v_event.max_team_size USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.team_join_attempts (event_id, user_id, succeeded) VALUES (v_event.id, v_user_id, true);
  INSERT INTO public.team_members (event_id, team_id, user_id, member_role, status)
  VALUES (v_event.id, v_team.id, v_user_id, 'member', 'active');

  PERFORM public.fn_recalculate_team_individual_scores(v_event.id, v_team.id);

  RETURN jsonb_build_object(
    'joined', true,
    'eventId', v_event.id,
    'teamId', v_team.id,
    'teamName', v_team.name,
    'memberCount', v_member_cnt + 1,
    'minTeamSize', v_event.min_team_size,
    'maxTeamSize', v_event.max_team_size
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_join_team_with_code(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_join_team_with_code(text, text, text) TO authenticated;

-- Persist team roster & leader-only shareable invite code cleanly across sessions
CREATE OR REPLACE FUNCTION public.rpc_get_my_team_invite_info(
  p_event_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_team_id uuid;
  v_role public.team_member_role;
  v_evt public.events;
  v_secret public.team_secrets;
  v_members jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT tm.team_id, tm.member_role
  INTO v_team_id, v_role
  FROM public.team_members tm
  WHERE tm.event_id = p_event_id AND tm.user_id = v_user_id AND tm.status = 'active'
  LIMIT 1;

  IF v_team_id IS NULL THEN
    RETURN jsonb_build_object('authorized', false, 'members', '[]'::jsonb);
  END IF;

  SELECT * INTO v_evt FROM public.events WHERE id = p_event_id;
  SELECT * INTO v_secret FROM public.team_secrets WHERE team_id = v_team_id AND event_id = p_event_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'userId', p.id,
      'displayName', p.display_name,
      'email', p.email,
      'memberRole', tm.member_role
    ) ORDER BY tm.joined_at ASC, p.display_name ASC
  ), '[]'::jsonb)
  INTO v_members
  FROM public.team_members tm
  JOIN public.profiles p ON p.id = tm.user_id
  WHERE tm.event_id = p_event_id AND tm.team_id = v_team_id AND tm.status = 'active';

  RETURN jsonb_build_object(
    'authorized', true,
    'isCaptain', (v_role = 'captain'),
    'shareJoinCode', CASE WHEN v_role = 'captain' THEN v_secret.captain_display_code ELSE NULL END,
    'minTeamSize', v_evt.min_team_size,
    'maxTeamSize', v_evt.max_team_size,
    'memberCount', jsonb_array_length(v_members),
    'members', v_members
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_my_team_invite_info(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_my_team_invite_info(uuid) TO authenticated;
