-- ============================================================================
-- TEKACE Event Engine — Idempotent Backfill for Visual Puzzle Configs
-- Restores built-in visualPuzzle payloads on existing starter challenges if an
-- earlier Builder save or pre-visual event record stripped challenge_config.
-- Safe & non-destructive: only touches rows lacking 'visualPuzzle'.
-- ============================================================================

UPDATE public.challenges
SET challenge_config = jsonb_set(
  CASE
    WHEN challenge_config IS NULL OR jsonb_typeof(challenge_config) <> 'object' THEN '{}'::jsonb
    ELSE challenge_config
  END,
  '{visualPuzzle}',
  jsonb_build_object(
    'kind', 'logo_badge',
    'logoKey', 'docker',
    'title', 'Identify Software Logo #1',
    'caption', 'Hint: Packs applications + dependencies into portable containers'
  ),
  true
)
WHERE title = 'Logo #1 · Container Orchestration Whale'
  AND NOT (COALESCE(challenge_config, '{}'::jsonb) ? 'visualPuzzle');

UPDATE public.challenges
SET challenge_config = jsonb_set(
  CASE
    WHEN challenge_config IS NULL OR jsonb_typeof(challenge_config) <> 'object' THEN '{}'::jsonb
    ELSE challenge_config
  END,
  '{visualPuzzle}',
  jsonb_build_object(
    'kind', 'logo_badge',
    'logoKey', 'python',
    'title', 'Identify Language Logo #2',
    'caption', 'Hint: Created by Guido van Rossum'
  ),
  true
)
WHERE title = 'Logo #2 · Dual Serpent Scripting Language'
  AND NOT (COALESCE(challenge_config, '{}'::jsonb) ? 'visualPuzzle');

UPDATE public.challenges
SET challenge_config = jsonb_set(
  CASE
    WHEN challenge_config IS NULL OR jsonb_typeof(challenge_config) <> 'object' THEN '{}'::jsonb
    ELSE challenge_config
  END,
  '{visualPuzzle}',
  jsonb_build_object(
    'kind', 'logo_badge',
    'logoKey', 'postgres',
    'title', 'Identify Database Logo #3',
    'caption', 'Hint: Powering TEKACE Event Engine under the hood'
  ),
  true
)
WHERE title = 'Logo #3 · Enterprise Relational Database'
  AND NOT (COALESCE(challenge_config, '{}'::jsonb) ? 'visualPuzzle');

UPDATE public.challenges
SET challenge_config = jsonb_set(
  CASE
    WHEN challenge_config IS NULL OR jsonb_typeof(challenge_config) <> 'object' THEN '{}'::jsonb
    ELSE challenge_config
  END,
  '{visualPuzzle}',
  jsonb_build_object(
    'kind', 'connection_tiles',
    'title', 'Find the Common Technical Link',
    'subtitle', 'Four clues below share one exact core CS / OS concept',
    'tiles', jsonb_build_array(
      jsonb_build_object('label', 'PID & PCB', 'badge', 'Clue 1'),
      jsonb_build_object('label', 'Ready -> Running', 'badge', 'Clue 2'),
      jsonb_build_object('label', 'Time Quantum (ms)', 'badge', 'Clue 3'),
      jsonb_build_object('label', 'Preemptive Switch', 'badge', 'Clue 4')
    )
  ),
  true
)
WHERE title = 'Connection #1 · Operating Systems'
  AND NOT (COALESCE(challenge_config, '{}'::jsonb) ? 'visualPuzzle');

UPDATE public.challenges
SET challenge_config = jsonb_set(
  CASE
    WHEN challenge_config IS NULL OR jsonb_typeof(challenge_config) <> 'object' THEN '{}'::jsonb
    ELSE challenge_config
  END,
  '{visualPuzzle}',
  jsonb_build_object(
    'kind', 'mystery_box',
    'title', 'Mystery Box #1 — Tactile Hardware Verification',
    'subtitle', 'Touch compartment A without visual aid',
    'clueCode', 'KEYWORDS CHECKED AUTOMATICALLY BY SERVER'
  ),
  true
)
WHERE title = 'Mystery Box #1 · Identify Blindfolded Hardware Items'
  AND NOT (COALESCE(challenge_config, '{}'::jsonb) ? 'visualPuzzle');
