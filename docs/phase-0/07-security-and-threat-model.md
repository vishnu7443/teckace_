# 07 — Security, RLS Policy Strategy & Threat Model

**Document ID:** `TEKACE-P0-07`  
**Phase:** Phase 0  
**Scope:** Authentication Architecture, Authorization Matrix, Row-Level Security (RLS), Trusted Backend Design, and STRIDE Threat Model  

---

## 1. Authentication & Credential Architecture

### 1.1 Supported Identity Modes (Unified under Supabase Auth)
Every non-public action verifies a cryptographic JWT issued by Supabase Auth (`auth.uid()`).

1. **Individual Participant & Staff Auth (`open_join_code` / `hybrid`)**:
   - Email + password or magic link via Supabase Auth.
   - Database trigger on `auth.users` creates a row in `public.profiles` with `is_platform_superadmin = false`.
   - Participant joins or creates a team inside an event via `rpc_create_team` / `rpc_join_team` (verifying `join_code_hash` with `pgcrypto` `crypt(code, join_code_hash)`).
2. **Admin-Provisioned Team Credentials (`admin_provisioned` / `hybrid`)**:
   - Executed strictly via Edge Function `admin-provision-team-credentials` using `SUPABASE_SERVICE_ROLE_KEY`.
   - Generates a deterministic synthetic or org-formatted login identity (e.g., `<team_code>@teams.<event_slug>.tekace.local` or participant email) + high-entropy passcode via `supabase.auth.admin.createUser({ email_confirm: true })`.
   - Stores only the bcrypt/scrypt join hash and `provisioned_auth_user_id` inside `team_secrets`, inserts `team_members` (`captain`), and outputs credentials once in the admin export response.
   - **Never** stores plaintext passcodes in PostgreSQL.

### 1.2 Session & Token Security Controls
- Frontend stores only the standard `@supabase/supabase-js` user session token (`anon` key only in `VITE_SUPABASE_ANON_KEY`).
- `SUPABASE_SERVICE_ROLE_KEY` exists **exclusively** in Supabase Edge Function secrets (`Deno.env.get`) and CI migration runner secrets—never in `VITE_*` variables or client builds.
- Revoking a member (`team_members.status = 'removed'`) or disqualifying a team (`teams.status = 'disqualified'`) takes effect **immediately** at the database boundary (RLS + RPC checks) even if the user's JWT has not yet expired!

---

## 2. Authorization & Role Matrix

| Capability | Public (`anon`) | Participant (`member`/`captain`) | `viewer` / `proctor` | `grader` | `event_admin` | `org_admin` / `org_owner` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| View `public_listed` event metadata | Yes | Yes | Yes | Yes | Yes | Yes |
| View `invite_only` event metadata | No | If team member | Yes (event) | Yes (event) | Yes (event) | Yes (org) |
| View leaderboard (`visibility` & `freeze` gated) | Public only | Participants+ | Yes (live) | Yes (live) | Yes (live) | Yes (org) |
| Create/join team (`open_join_code`) | No | Yes | Yes | Yes | Yes | Yes |
| View unlocked level & published challenge prompts | No | Own event unlocked | Yes (event) | Yes (event) | Yes (event) | Yes (org) |
| View `challenge_answer_configs` (solutions) | **NEVER** | **NEVER** | **NEVER** | Read via RPC/staff | Read/Write | Read/Write |
| View `hint_contents` | **NEVER** | Unlocked hints only | Yes (event) | Yes (event) | Yes (event) | Yes (org) |
| Submit answer / Unlock hint | No | Active team only | No | No | No | No |
| Grade `pending_manual` submissions | No | No | No | Yes (event) | Yes (event) | Yes (org) |
| Adjust scores / Force unlock / Pause event | No | No | No | No | Yes (event) | Yes (org) |
| Manage `event_staff` / Create events | No | No | No | No | Limited (`event_staff` if allowed) | Yes (org) |
| Read `audit_logs` | **NEVER** | **NEVER** | Proctor: No / Viewer: No | No | Yes (event) | Yes (org) |

---

## 3. Trusted Helper Functions for RLS (Zero Recursion & High Performance)

To prevent circular RLS recursion and keep query plans index-friendly, RLS policies delegate membership checks to `SECURITY DEFINER` helper functions configured with `SET search_path = ''` and `STABLE`:

1. `public.is_platform_superadmin()` -> checks `profiles.is_platform_superadmin` for `auth.uid()`.
2. `public.is_org_admin(p_org_id uuid)` -> `EXISTS (SELECT 1 FROM public.organization_members WHERE organization_id = p_org_id AND user_id = auth.uid())` OR `is_platform_superadmin()`.
3. `public.has_event_role(p_event_id uuid, p_roles public.event_staff_role[])` -> checks `event_staff` for `(p_event_id, auth.uid())` OR `events.organization_id` membership in `organization_members` OR `is_platform_superadmin()`.
4. `public.my_active_team_id(p_event_id uuid)` -> returns `team_id` from `team_members` WHERE `event_id = p_event_id AND user_id = auth.uid() AND status = 'active'`.
5. `public.is_level_unlocked_for_user(p_event_id uuid, p_level_id uuid)` -> checks `team_level_states` WHERE `team_id = my_active_team_id(p_event_id)` AND `level_id = p_level_id` AND `status IN ('unlocked', 'completed')`.

---

## 4. Comprehensive RLS Policy & Privilege Matrix

**Baseline Rule:** `ALTER TABLE public.<table> ENABLE ROW LEVEL SECURITY;` on all 23 tables.  
**Direct Client Write Policy:** `REVOKE INSERT, UPDATE, DELETE ON <gameplay/ledger tables> FROM anon, authenticated;` so no client can bypass RPC validation or forge timestamps/scores.

| Table | `SELECT` Policy | `INSERT` | `UPDATE` | `DELETE` |
| :--- | :--- | :--- | :--- | :--- |
| `profiles` | Own row (`id = auth.uid()`), teammates in same team, or event/org admin | Trigger on `auth.users` only | Own row `display_name` ONLY (column grant revokes `is_platform_superadmin`) | Revoked |
| `organizations` | Active orgs readable by authenticated/members; public if owning `public_listed` event | Superadmin / RPC | `org_owner`/`org_admin` | Revoked |
| `organization_members` | Own membership OR `is_org_admin(organization_id)` | `org_owner` / Superadmin | `org_owner` / Superadmin | `org_owner` / Superadmin |
| `events` | `(visibility = 'public_listed' AND status != 'draft')` OR `my_active_team_id(id) IS NOT NULL` OR `has_event_role(id, ALL)` | `is_org_admin(organization_id)` | `has_event_role(id, {'event_admin'})` via RPC/staff | Draft only by `org_admin` |
| `event_staff` | Own rows OR `has_event_role(event_id, {'event_admin'})` | `event_admin` / `org_admin` | `event_admin` / `org_admin` | `event_admin` / `org_admin` |
| `teams` | Own team OR `has_event_role(event_id, ALL)` *(public sees sanitized team names ONLY via `rpc_get_leaderboard`)* | RPC `rpc_create_team` / Admin | Admin RPC only | Draft/Admin RPC only |
| `team_secrets` | **REVOKED from `anon, authenticated` (0 client rows)** | RPC / Edge Function | RPC / Edge Function | Cascade only |
| `team_members` | Same `team_id` (active members) OR `has_event_role(event_id, ALL)` | RPC `rpc_create_team` / `rpc_join_team` / Admin | Admin / Captain RPC only | Revoked (`status='removed'`) |
| `levels` | `has_event_role(event_id, ALL)` OR (`is_published = true` AND event `status IN ('live','paused','closed')` AND active team member) | `event_admin` | `event_admin` | `event_admin` (if 0 submissions) |
| `challenges` | `has_event_role(event_id, ALL)` OR (`is_published = true` AND event `status IN ('live','paused','closed')` AND `is_level_unlocked_for_user(event_id, level_id)`) | `event_admin` | `event_admin` | `event_admin` (if 0 submissions) |
| `challenge_answer_configs` | **REVOKED from `anon, authenticated`** (Admin/Grader read/write via `rpc_admin_upsert_challenge` / `rpc_admin_get_challenge_config`!) | RPC only | RPC only | Cascade only |
| `hints` | `has_event_role(event_id, ALL)` OR (`is_published = true` AND parent `challenges.is_published = true` AND `is_level_unlocked_for_user(...)`) | `event_admin` | `event_admin` | `event_admin` |
| `hint_contents` | `has_event_role(event_id, {'event_admin','grader'})` OR `EXISTS (team_hint_unlocks WHERE hint_id = id AND team_id = my_active_team_id(event_id))` | `event_admin` | `event_admin` | Cascade only |
| `team_level_states` | `team_id = my_active_team_id(event_id)` OR `has_event_role(event_id, ALL)` | RPC only | RPC only | Cascade only |
| `team_challenge_states` | `team_id = my_active_team_id(event_id)` OR `has_event_role(event_id, ALL)` | RPC only | RPC only | Cascade only |
| `team_hint_unlocks` | `team_id = my_active_team_id(event_id)` OR `has_event_role(event_id, ALL)` | RPC only | Revoked | Revoked |
| `submissions` | `team_id = my_active_team_id(event_id)` OR `has_event_role(event_id, ALL)` | RPC only (`rpc_submit_answer`) | RPC only (`rpc_admin_grade_submission`) | Revoked |
| `score_events` | `team_id = my_active_team_id(event_id)` OR `has_event_role(event_id, ALL)` | RPC only | **Trigger BLOCKED** | **Trigger BLOCKED** |
| `team_score_snapshots` | `team_id = my_active_team_id(event_id)` OR `has_event_role(event_id, ALL)` *(Public/participant board reads via `rpc_get_leaderboard` to respect visibility & freeze!)* | Trigger / RPC only | Trigger / RPC only | Cascade only |
| `announcements` | `has_event_role(event_id, ALL)` OR (`target_audience = 'all_participants'` AND active team member) OR (`target_audience = 'specific_team'` AND `target_team_id = my_active_team_id(event_id)`) | `event_admin` | `event_admin` | `event_admin` |
| `event_leaderboard_signals` | Readable if event leaderboard is visible to caller (Realtime tick only; increments suppressed while frozen) | Trigger / RPC only | Trigger / RPC only | Cascade only |
| `team_join_attempts` | **REVOKED from `anon, authenticated`** (RPC-only throttling audit) | RPC only | Revoked | Cascade / Retention cleanup |
| `audit_logs` | `has_event_role(event_id, {'event_admin'})` OR `is_org_admin(organization_id)` | RPC / Trigger only | **Trigger BLOCKED** | **Trigger BLOCKED** |

> **Security Highlight:** Even for `event_admin` or `grader`, storing `challenge_answer_configs` behind `REVOKE ALL ON challenge_answer_configs FROM anon, authenticated` + explicit `rpc_admin_get_challenge_secret(challenge_id)` ensures a `proctor` or `viewer` (or an accidental `SELECT *` in an admin table widget) NEVER retrieves answer keys unless the privileged RPC specifically authorizes `event_admin`/`grader`.

---

## 5. Trusted Backend Operation Rules (`SECURITY DEFINER` RPC Hygiene)

Every `SECURITY DEFINER` function MUST conform to these 6 mandatory security invariants:
1. `SET search_path = ''` on the function header (blocks search-path shadowing attacks).
2. Schema-qualify every table, type, and function call (`public.submissions`, `pg_catalog.now()`).
3. Explicitly verify `auth.uid() IS NOT NULL` (except intentionally public `rpc_get_leaderboard` / `rpc_get_server_time`).
4. Derive `team_id` from `(auth.uid(), p_event_id)` inside the DB—never trust client-supplied `team_id` for participant actions.
5. Check `events.status`, `teams.status`, `team_level_states.status`, and time gates **inside the transaction after acquiring locks**.
6. `REVOKE EXECUTE ON FUNCTION ... FROM PUBLIC;` followed by `GRANT EXECUTE ON FUNCTION ... TO authenticated;` (and `anon` ONLY for public-safe read functions).

---

## 6. STRIDE Threat Model & Competition Abuse Cases

| Threat Category | Concrete Attack / Abuse Vector | Impact | Implemented Mitigation |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Participant sends forged `team_id` or `user_id` to `rpc_submit_answer` to burn a rival team's `attempt_limit` or poison their score. | Critical | `rpc_submit_answer` takes NO `team_id` parameter (or validates against `my_active_team_id(p_event_id)` derived strictly from `auth.uid()`). |
| **Tampering** | Player modifies client JS or intercepts PostgREST request to `INSERT` into `score_events` / `submissions` with `raw_score = 9999`. | Critical | `REVOKE INSERT, UPDATE, DELETE` from `authenticated`/`anon` + RLS blocks all direct client writes; triggers enforce ledger immutability. |
| **Tampering (Race)** | Two teammates click Submit on a `1`-attempt-remaining or `attempt_decay` challenge simultaneously to bypass `attempt_limit` or earn double points. | High | `SELECT ... FOR UPDATE` on `team_challenge_states` row serializes both requests; `UNIQUE(team_id, challenge_id, attempt_number)` and `idempotency_key` guarantee 1 execution per attempt. |
| **Tampering (Zero-Score Exploit)** | Team at `0` points unlocks a `20`-pt hint hoping clamping keeps them at `0` before solving a `100`-pt challenge for full `+100`. | High | Negative ledger delta `-20` is preserved in `score_events`; clamping `GREATEST(0, sum)` applies only when projecting `effective_score` (`BD-03`). |
| **Repudiation** | Disgruntled Event Admin silently adjusts a friend's score or unlocks a level without accountability. | High | Every admin mutation requires a non-empty `reason` and atomically writes an immutable `audit_logs` record (`before_state`, `after_state`, `actor_user_id`). |
| **Information Disclosure (Answers)** | Player inspects Network tab, Supabase PostgREST `/rest/v1/challenges?select=*`, or Realtime payloads to extract correct answers or `hint_contents`. | Critical | Answers live exclusively in `challenge_answer_configs` (0 `authenticated` SELECT access); hints split metadata (`hints`) from secret body (`hint_contents` unlocked-only RLS); locked levels filter out unpublished/locked challenges. |
| **Information Disclosure (Freeze)** | Player queries `team_score_snapshots` directly via Supabase REST during `leaderboard_freeze_at` to see hidden late-game rank changes. | Medium | `team_score_snapshots` RLS restricts `SELECT` to **own team** and **event staff** only; public/participant leaderboard reads go exclusively through `rpc_get_leaderboard` which computes snapshot as of `<= leaderboard_freeze_at`. |
| **Information Disclosure (PII)** | Public spectator scrapes participant email addresses or auth UUIDs from public leaderboard API. | Medium | `rpc_get_leaderboard` returns strictly `{rank, team_id, team_name, effective_score, solved_count, levels_completed_count, last_scoring_elapsed_ms, status}`—zero emails or user IDs. |
| **Denial of Service (Brute Force / Campus NAT)** | Scripted participant hammers `rpc_submit_answer` with 1,000 guesses/sec; OR naive IP rate-limiting blocks an entire college Wi-Fi NAT. | High | Enforce per-`(team_id, challenge_id)` `cooldown_seconds` + `attempt_limit` atomically in DB; avoid aggressive global IP bans on authenticated competition endpoints while placing strict throttling on `join_team` (per-user failed join attempt cooldown) and Edge provisioning endpoints. |
| **Denial of Service (ReDoS)** | Admin writes a catastrophic regex `(a+)+$` in a `text`/`code_output` challenge and player submits `"aaaaaaaaaaaaaaaaaaaa!"` to hang the backend. | Medium | Validation executes inside PostgreSQL regex engine (`~` / `~*`), which uses Thompson NFA (non-backtracking, guaranteed linear time—immune to catastrophic ReDoS), plus input payload byte length caps (`CHECK (octet_length(payload::text) <= 32768)`). |
| **Elevation of Privilege** | Participant signs up with raw metadata `{ "is_platform_superadmin": true }` or sends `PATCH /profiles` setting `is_platform_superadmin = true`. | Critical | Signup trigger ignores user metadata privilege flags; `REVOKE UPDATE (is_platform_superadmin) ON public.profiles FROM authenticated`. |
| **XSS / Content Injection** | Malicious team registers team name `<img src=x onerror=fetch(...)>` to steal Admin session tokens when Admin views the dashboard. | High | All Markdown rendered through strict sanitization (`rehype-sanitize`, no inline JS/event handlers); team names rendered exclusively as escaped React text nodes. |
