# 06 — Admin Challenge Management

**Document ID:** `TEKACE-P4-06`  
**Phase:** Phase 4 — Dynamic Challenge Engine  
**Source:** `src/features/admin/`, `src/services/admin/adminChallengeService.ts`

---

## 1. Server-Authorized Admin Access Boundary

Every admin route (`/admin`, `/admin/events/:eventId/builder`) sits behind Supabase session authentication (`RequireTeamAuth`) AND enforces role verification inside PostgreSQL `SECURITY DEFINER` RPCs using `public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[])`:

- Participants (`team_members`), `grader`, `proctor`, and `viewer` accounts cannot read builder secrets (`challenge_answer_configs`) or invoke builder write RPCs (PostgreSQL raises `42501 FORBIDDEN`).
- Non-admin authenticated users attempting to load `/admin` receive an explicit server-enforced restriction view (`Admin Console Access Restricted`).

---

## 2. Builder Capabilities Implemented

1. **Event Selection (`AdminDashboardPage.tsx`)**: Lists only events authorized for `event_admin` / `org_admin` / `superadmin` via `rpc_admin_list_manageable_events()`.
2. **Level Management (`rpc_admin_upsert_level`, `rpc_admin_reorder_levels`)**:
   - Create and edit levels (`code`, `title`, `description`, `unlockPolicy`, `completionRule`, publication toggle).
   - Move levels up/down atomically using deferrable `uq_levels_event_sort_order` constraints.
3. **Challenge Authoring (`rpc_admin_upsert_challenge`, `rpc_admin_reorder_challenges`, `rpc_admin_set_challenge_published`)**:
   - Create, edit, and reorder challenges inside any level.
   - Switch dynamically across all 8 supported question types, configure difficulty, points, attempts, time caps, prompts, instructions, snippets, choice options, and isolated `validationConfig` secrets.
   - Validates server-side that MCQ/multi-select `correctOptionId` / `correctOptionIds` reference real options and numeric expected answers are valid numbers.
   - Toggle challenge publication state without leaving the builder.
4. **Hint Authoring & Challenge Preview**:
   - Create/update hints with secret markdown content via `rpc_admin_upsert_hint`.
   - Toggle **Preview Challenge** inside `ChallengeBuilderEditor.tsx` to execute the exact team renderer (`ChallengeHost previewMode`) before publishing.
