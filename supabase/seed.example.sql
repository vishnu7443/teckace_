-- ============================================================================
-- Local / Staging Example Seed Script (DO NOT commit real secrets)
-- File: supabase/seed.example.sql
--
-- PREREQUISITES:
-- 1. Apply all migrations in `supabase/migrations/` (`20261129000100`..`001000`).
-- 2. In Supabase Dashboard -> Authentication -> Users -> Add user (Auto Confirm ON),
--    create:
--      - Student account:  student@tekace.test   (set password, e.g. TekaceStudent!2026)
--      - Admin account:    admin@tekace.test     (set password, e.g. TekaceAdmin!2026)
-- 3. Execute this script once in the Supabase SQL Editor.
-- ============================================================================

DO $$
DECLARE
  v_student_id uuid;
  v_admin_id uuid;
  v_org_id uuid := 'a1111111-1111-4111-8111-111111111111';
  v_event_id uuid := 'b2222222-2222-4222-8222-222222222222';
  v_team_id uuid := 'c3333333-3333-4333-8333-333333333333';
  v_lvl1_id uuid := 'd4444444-4444-4444-8444-444444444441';
  v_lvl2_id uuid := 'd4444444-4444-4444-8444-444444444442';
  v_chg_num uuid := 'e5555555-5555-4555-8555-555555555501';
  v_chg_code uuid := 'e5555555-5555-4555-8555-555555555502';
  v_chg_mcq uuid := 'e5555555-5555-4555-8555-555555555503';
  v_chg_multi uuid := 'e5555555-5555-4555-8555-555555555504';
  v_chg_fix uuid := 'e5555555-5555-4555-8555-555555555505';
  v_chg_long uuid := 'e5555555-5555-4555-8555-555555555506';
  v_chg_final uuid := 'e5555555-5555-4555-8555-555555555507';
  v_hint_id uuid := 'f6666666-6666-4666-8666-666666666601';
  v_act_quiz uuid := 'a7777777-7777-4777-8777-777777777701';
  v_act_code uuid := 'a7777777-7777-4777-8777-777777777702';
  v_act_doc uuid := 'a7777777-7777-4777-8777-777777777703';
  v_act_case uuid := 'a7777777-7777-4777-8777-777777777704';
  v_act_pres uuid := 'a7777777-7777-4777-8777-777777777705';
  v_act_custom uuid := 'a7777777-7777-4777-8777-777777777706';
  v_act_eq uuid := 'a7777777-7777-4777-8777-777777777707';
BEGIN
  SELECT id INTO v_student_id FROM auth.users WHERE email = 'student@tekace.test' LIMIT 1;
  SELECT id INTO v_admin_id FROM auth.users WHERE email = 'admin@tekace.test' LIMIT 1;

  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Create student@tekace.test in Supabase Auth first before running seed.example.sql';
  END IF;

  IF v_admin_id IS NULL THEN
    v_admin_id := v_student_id;
  END IF;

  INSERT INTO public.profiles (id, display_name, email, is_platform_superadmin)
  VALUES
    (v_student_id, 'Student Captain', 'student@tekace.test', false),
    (v_admin_id, 'Event Organizer', 'admin@tekace.test', false)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.organizations (id, slug, name, created_by)
  VALUES (v_org_id, 'tekace-campus-club', 'TEKACE Student Chapter', v_admin_id)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.organization_members (organization_id, user_id, role)
  VALUES (v_org_id, v_admin_id, 'org_owner')
  ON CONFLICT (organization_id, user_id) DO NOTHING;

  INSERT INTO public.events (
    id, organization_id, slug, title, description, event_type,
    visibility, leaderboard_visibility, registration_mode,
    min_team_size, max_team_size, timer_mode, scheduled_end_at, progression_mode
  )
  VALUES (
    v_event_id,
    v_org_id,
    'campus-escape-demo',
    'Campus Cyber Vault Demo',
    'Interactive multi-format student competition sandbox.',
    'escape_room',
    'public_listed',
    'public',
    'hybrid',
    1,
    5,
    'global_window',
    now() + interval '4 hours',
    'linear'
  )
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.events SET status = 'published' WHERE id = v_event_id AND status = 'draft';
  UPDATE public.events SET status = 'live' WHERE id = v_event_id AND status = 'published';

  INSERT INTO public.event_staff (event_id, user_id, role, assigned_by)
  VALUES (v_event_id, v_admin_id, 'event_admin', v_admin_id)
  ON CONFLICT (event_id, user_id) DO NOTHING;

  INSERT INTO public.teams (id, event_id, name, status)
  VALUES (v_team_id, v_event_id, 'Team Phoenix', 'active')
  ON CONFLICT (id) DO NOTHING;

  IF NOT EXISTS (
    SELECT 1 FROM public.team_members
    WHERE event_id = v_event_id AND user_id = v_student_id AND status = 'active'
  ) THEN
    INSERT INTO public.team_members (event_id, team_id, user_id, member_role, status)
    VALUES (v_event_id, v_team_id, v_student_id, 'captain', 'active');
  END IF;

  -- Level 1 (Immediate Unlock) & Level 2 (Unlocks after completing Level 1)
  INSERT INTO public.levels (
    id, event_id, sort_order, code, title, description, story_narrative,
    is_published, unlock_policy, completion_rule
  )
  VALUES
    (
      v_lvl1_id, v_event_id, 1, 'GATE-01', 'Network Reconnaissance',
      'Inspect system telemetry, debug code snippets, and identify compromised endpoints.',
      'You arrive at the gateway console. Clear all required checks in Room 1 to unlock the Vault Core.',
      true, 'immediate', 'all_required'
    ),
    (
      v_lvl2_id, v_event_id, 2, 'VAULT-02', 'Final Vault Core',
      'Submit an incident write-up and assemble the final vault key.',
      'The heavy steel vault door stands ahead. Verify your team findings to unlock it.',
      true, 'previous_level_completed', 'all_required'
    )
  ON CONFLICT (id) DO NOTHING;

  -- Sample Published Challenges covering every Phase 4 engine type
  INSERT INTO public.challenges (
    id, event_id, level_id, sort_order, title, instructions, prompt_markdown,
    code_snippet, code_language, question_type, options_json, evaluation_mode,
    difficulty, is_required, is_published, max_points, attempt_limit, challenge_config
  )
  VALUES
    (
      v_chg_num, v_event_id, v_lvl1_id, 1,
      'HTTPS Port Check',
      'Enter a whole integer port number.',
      'What standard TCP port does HTTPS traffic use?',
      NULL, NULL, 'numeric', NULL, 'auto', 'introductory', true, true, 100, 5,
      '{"allowDecimal":false,"unitLabel":"TCP Port"}'::jsonb
    ),
    (
      v_chg_code, v_event_id, v_lvl1_id, 2,
      'Loop Trace Output',
      'Predict exact printed output.',
      'What integer does this Python snippet print to stdout?',
      E'total = 0\nfor i in range(1, 5):\n    total += i\nprint(total)',
      'python', 'code_output', NULL, 'auto', 'standard', true, true, 100, 5,
      '{"caseSensitive":true,"trimWhitespace":true}'::jsonb
    ),
    (
      v_chg_mcq, v_event_id, v_lvl1_id, 3,
      'SQL Security Boundary',
      'Choose the single best security control.',
      'Which Postgres mechanism blocks anon reads on isolated answer tables?',
      NULL, NULL, 'multiple_choice',
      '[{"id":"rls","label":"REVOKE privileges + Row-Level Security","sortOrder":1},{"id":"css","label":"Hiding HTML inputs via CSS","sortOrder":2},{"id":"local","label":"Storing secrets in localStorage","sortOrder":3}]'::jsonb,
      'auto', 'standard', true, true, 100, 3,
      '{}'::jsonb
    ),
    (
      v_chg_multi, v_event_id, v_lvl1_id, 4,
      'Cyber Detective Log Triage',
      'Select all suspicious log indicators.',
      'Inspect the workstation evidence and mark every indicator of compromise.',
      NULL, NULL, 'multi_select',
      '[{"id":"beacon","label":"Outbound beacon on port 4444","sortOrder":1},{"id":"ntp","label":"Routine NTP sync","sortOrder":2},{"id":"exfil","label":"Unauthorized archive upload","sortOrder":3}]'::jsonb,
      'auto', 'challenging', false, true, 150, 3,
      '{"scenarioBrief":"Firewall alert triggered at 02:14 UTC.","evidenceItems":[{"label":"Host","value":"lab-node-07"},{"label":"Severity","value":"High"}],"minSelections":1,"maxSelections":3}'::jsonb
    ),
    (
      v_chg_fix, v_event_id, v_lvl1_id, 5,
      'Fix Auth Guard Operator',
      'Replace assignment with equality comparison.',
      'Fix the bug in the authentication condition below.',
      'if role = "admin":', 'python', 'code_correction', NULL, 'auto', 'standard', false, true, 150, 5,
      '{"starterCode":"if role = \"admin\":","preserveIndentation":true}'::jsonb
    ),
    (
      v_chg_long, v_event_id, v_lvl2_id, 1,
      'Incident Containment Summary',
      'Write a short architectural response (reviewed manually).',
      'Explain why challenge answers must stay isolated inside SECURITY DEFINER server functions.',
      NULL, NULL, 'long_form', NULL, 'manual', 'challenging', false, true, 200, 1,
      '{"minChars":20,"maxChars":2000}'::jsonb
    ),
    (
      v_chg_final, v_event_id, v_lvl2_id, 2,
      'Vault Final Passphrase',
      'Combines Level 1 values (passphrase: TEKACE-443-10).',
      'Complete Level 1 required challenges and enter the final passphrase.',
      NULL, NULL, 'final_password', NULL, 'auto', 'expert', true, true, 300, 5,
      '{"dependencySummary":"Requires HTTPS Port Check & Loop Trace Output solved first.","requireCompletionNotice":true}'::jsonb
    )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.challenge_answer_configs (challenge_id, event_id, validation_config)
  VALUES
    (v_chg_num, v_event_id, '{"expected":443,"tolerance":0}'::jsonb),
    (v_chg_code, v_event_id, '{"acceptedAnswers":["10"],"caseSensitive":true,"trimWhitespace":true}'::jsonb),
    (v_chg_mcq, v_event_id, '{"correctOptionId":"rls"}'::jsonb),
    (v_chg_multi, v_event_id, '{"correctOptionIds":["beacon","exfil"]}'::jsonb),
    (v_chg_fix, v_event_id, '{"expectedCode":"if role == \"admin\":","trimWhitespace":true}'::jsonb),
    (
      v_chg_final, v_event_id,
      jsonb_build_object(
        'expectedHash', extensions.crypt('TEKACE-443-10', extensions.gen_salt('bf')),
        'requiredChallengeIds', jsonb_build_array(v_chg_num, v_chg_code)
      )
    )
  ON CONFLICT (challenge_id) DO NOTHING;

  INSERT INTO public.hints (id, event_id, challenge_id, sort_order, title, penalty_points, unlock_after_attempts, is_published)
  VALUES (v_hint_id, v_event_id, v_chg_num, 1, 'Standard Web TLS Port', 10, 0, true)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.hint_contents (hint_id, event_id, content_markdown)
  VALUES (v_hint_id, v_event_id, 'HTTP uses port 80, while HTTPS over TLS uses **443**.')
  ON CONFLICT (hint_id) DO NOTHING;

  -- Phase 5 Universal Multi-Format Demo Activities
  INSERT INTO public.activities (
    id, event_id, code, title, description, instructions_markdown,
    activity_type, display_order, is_published, availability_mode,
    linked_level_id, max_score, evaluation_mode, allow_resubmission,
    submission_config, rubric_config, created_by
  )
  VALUES
    (
      v_act_quiz, v_event_id, 'ACT-QUIZ-01',
      'Room 1 Interactive Telemetry Quiz',
      'Interactive multi-format diagnostics combining numeric, code trace, and multiple-choice tasks.',
      'Open the interactive question suite in Room 1 to submit auto-graded checks.',
      'interactive_quiz', 1, true, 'always_open',
      v_lvl1_id, 600.00, 'auto', false,
      '{"allowTextResponse":false}'::jsonb, '[]'::jsonb, v_admin_id
    ),
    (
      v_act_code, v_event_id, 'ACT-CODE-02',
      'Secure Packet Parser Implementation',
      'Implement a bounded telemetry frame parser with strict header checksum verification.',
      'Write clean source code or upload your solution file below. Submissions undergo organizer/evaluator review.',
      'coding_activity', 2, true, 'always_open',
      NULL, 150.00, 'hybrid', true,
      jsonb_build_object(
        'allowCodeEditor', true,
        'allowFileUpload', true,
        'allowedLanguages', jsonb_build_array('python', 'typescript', 'cpp'),
        'allowedFileExtensions', jsonb_build_array('py', 'ts', 'cpp', 'zip', 'txt'),
        'maxFileSizeMb', 10,
        'constraintsMarkdown', 'Time limit target: O(N) single pass; reject malformed magic headers cleanly.',
        'sampleInput', '4F 4B 00 03 A1 B2 C3',
        'sampleOutput', '{"status":"ok","length":3}'
      ),
      '[{"id":"corr","criterion":"Logic & Edge Cases","maxPoints":100},{"id":"clean","criterion":"Code Clarity & Safety","maxPoints":50}]'::jsonb,
      v_admin_id
    ),
    (
      v_act_doc, v_event_id, 'ACT-DOC-03',
      'Threat Modeling Lab Report',
      'Complete a structured PDF/DOCX incident analysis outside the browser and submit your report.',
      'Download any organizer templates, draft your mitigation report, and upload a verified PDF or DOCX.',
      'document_task', 3, true, 'always_open',
      NULL, 100.00, 'manual', true,
      jsonb_build_object(
        'allowFileUpload', true,
        'requireFileUpload', true,
        'allowTextResponse', true,
        'allowedFileExtensions', jsonb_build_array('pdf', 'docx', 'txt', 'md'),
        'maxFileSizeMb', 15
      ),
      '[{"id":"scope","criterion":"Threat Coverage","maxPoints":60},{"id":"mitigation","criterion":"Mitigation Quality","maxPoints":40}]'::jsonb,
      v_admin_id
    ),
    (
      v_act_case, v_event_id, 'ACT-CASE-04',
      'Zero-Trust Campus Wi-Fi Case Study',
      'Analyze identity spoofing vs NAT throttling trade-offs in university competition networks.',
      'Write a focused technical brief or attach your supporting case-study writeup.',
      'research_case_study', 4, true, 'always_open',
      NULL, 120.00, 'manual', true,
      jsonb_build_object(
        'allowTextResponse', true,
        'allowFileUpload', true,
        'allowExternalLinks', true,
        'minResponseChars', 40,
        'allowedFileExtensions', jsonb_build_array('pdf', 'docx', 'md')
      ),
      '[{"id":"analysis","criterion":"Architectural Depth","maxPoints":80},{"id":"citations","criterion":"Evidence & Trade-offs","maxPoints":40}]'::jsonb,
      v_admin_id
    ),
    (
      v_act_pres, v_event_id, 'ACT-PRES-05',
      'Team Architecture Pitch & Demo Deck',
      'Upload slide deck (PPTX/PDF), source archive, and HTTPS demo video or repository link.',
      'Attach your pitch deck and provide HTTPS links to your demo repository or walkthrough recording.',
      'presentation_project', 5, true, 'always_open',
      NULL, 200.00, 'manual', true,
      jsonb_build_object(
        'allowFileUpload', true,
        'allowExternalLinks', true,
        'allowTextResponse', true,
        'allowedFileExtensions', jsonb_build_array('ppt', 'pptx', 'pdf', 'zip', 'mp4', 'webm'),
        'maxFileSizeMb', 25
      ),
      '[{"id":"demo","criterion":"Working Demo & Architecture","maxPoints":120},{"id":"slides","criterion":"Clarity & Q&A Readiness","maxPoints":80}]'::jsonb,
      v_admin_id
    ),
    (
      v_act_custom, v_event_id, 'ACT-CUST-06',
      'Hardware Pinout Audit Checklist',
      'Extensible custom activity configured strictly through JSON field schemas.',
      'Fill in the structured hardware audit fields cleanly.',
      'custom_activity', 6, true, 'always_open',
      NULL, 80.00, 'manual', true,
      jsonb_build_object(
        'allowTextResponse', true,
        'allowFileUpload', true,
        'customFields', jsonb_build_array(
          jsonb_build_object('key', 'boardRevision', 'label', 'MCU Board Revision', 'type', 'text', 'required', true),
          jsonb_build_object('key', 'powerDrawMa', 'label', 'Measured Idle Current (mA)', 'type', 'text', 'required', false)
        )
      ),
      '[]'::jsonb,
      v_admin_id
    ),
    (
      v_act_eq, v_event_id, 'ACT-EQ-07',
      'Spot Auto-Graded Equations & Logic Set',
      'Instant website-graded equations and fixed technical questions — releases score to the team immediately on submit.',
      'Solve each fixed equation or select the verified answer below and click Submit Final Work for immediate auto-evaluation.',
      'interactive_quiz', 7, true, 'always_open',
      NULL, 100.00, 'auto', true,
      jsonb_build_object(
        'allowTextResponse', false,
        'allowFileUpload', false
      ),
      '[]'::jsonb,
      v_admin_id
    )
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.activities
  SET evaluation_config = jsonb_build_object(
    'questions', jsonb_build_array(
      jsonb_build_object(
        'id', 'eq1',
        'prompt', 'Solve for x: 3x + 7 = 28',
        'questionType', 'numeric',
        'maxPoints', 50,
        'expected', 7,
        'tolerance', 0
      ),
      jsonb_build_object(
        'id', 'eq2',
        'prompt', 'Evaluate asymptotic complexity of Binary Search on N sorted elements (e.g. O(log N))',
        'questionType', 'text',
        'maxPoints', 50,
        'acceptedAnswers', jsonb_build_array('O(log N)', 'O(log n)', 'O(log2 N)')
      )
    )
  )
  WHERE id = v_act_eq AND (evaluation_config = '{}'::jsonb OR NOT (evaluation_config ? 'questions'));
END
$$;
