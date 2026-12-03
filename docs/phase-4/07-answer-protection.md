# 07 — Answer & Secret Protection Design

**Document ID:** `TEKACE-P4-07`  
**Phase:** Phase 4 — Dynamic Challenge Engine

---

## 1. Secret Isolation Architecture

Answer keys, validation passphrases, and un-unlocked hint bodies never leave trusted database execution paths toward team clients:

- **Physical Table Separation**:
  - `public.challenge_answer_configs` holds expected numeric values, accepted text/code arrays, correct MCQ/multi-select option IDs, final challenge password hashes/secrets, and challenge/level dependencies. Direct client table access remains `100% REVOKED` from `anon` and `authenticated`.
  - `public.challenges` stores strictly public metadata (`prompt_markdown`, `instructions`, `code_snippet`, `options_json` without correctness markers, and `challenge_config` constrained by `chk_challenges_config_no_secrets`).
  - `public.hint_contents` is readable only when a matching row exists in `public.team_hint_unlocks` (or by `event_admin`/`grader`).
- **Locked Level Enforcement**:
  - `rpc_get_team_levels` omits `storyNarrative` (`NULL`) and never includes challenges for locked levels.
  - `rpc_get_team_level_detail` returns `challenges: []` whenever `team_level_states.status = 'locked'`.
- **Unpublished & Cross-Tenant Isolation**:
  - `rpc_get_team_levels` filters strictly by `is_published = true` and caller's resolved `my_active_team_id`.
  - `rpc_get_team_level_detail` rejects unpublished levels (`CHALLENGE_UNPUBLISHED`), unpublished challenges (`excluded from array`), and cross-event/cross-team access (`FORBIDDEN`).
- **Password / Final Challenge Dependency Guard**:
  - Within `rpc_validate_challenge_response`, `final_password` checks `requiredLevelIds` (`team_level_states.status = 'completed'`) and `requiredChallengeIds` (`team_challenge_states.status = 'solved'`) server-side before checking `expectedHash` (`extensions.crypt`) or normalized `expectedPassword`, returning generic status feedback without leaking target keys or hidden dependencies.
- **No Frontend Trust**: Client-side Zod validation checks syntax and required fields solely for UX feedback; only `rpc_validate_challenge_response` evaluates correctness and records submissions.
