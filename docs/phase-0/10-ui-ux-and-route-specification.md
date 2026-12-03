# 10 — UI/UX & Frontend Route Specification

**Document ID:** `TEKACE-P0-10`  
**Phase:** Phase 0  
**Stack:** React + Vite + TypeScript (Strict) + Tailwind CSS + React Router + TanStack Query + Zod  

---

## 1. Frontend Architecture Principles

1. **Zero Authoritative Calculations on Client**: Frontend derives *presentation formatting only* (e.g., formatting `remainingMs` into `MM:SS` using server clock offset, progress bar CSS width from server-supplied totals). Scores, unlocks, ranks, and eligibility ALWAYS come from server responses.
2. **Strict TypeScript Domain Boundary**:
   - `src/types/database.generated.ts`: Auto-generated Supabase schema types (`supabase gen types typescript`).
   - `src/types/domain.ts`: Explicit strict domain models (`EventConfig`, `TeamWorkspaceSnapshot`, `LevelNode`, `ChallengePublicView`, `SubmissionFeedback`, `LeaderboardEntry`).
   - `src/schemas/*.ts`: Zod schemas validating form inputs and RPC payloads at runtime.
3. **Code-Splitting**: Admin & Grader console routes (`src/features/admin/**`) are lazy-loaded via `React.lazy` + `Suspense` so participant initial load stays lean (`NFR-PERF-04`).

---

## 2. Route Map & Access Guards

| Route Path | Access Guard | Page / Responsibility |
| :--- | :--- | :--- |
| `/` | Public | Landing & active `public_listed` events directory |
| `/events/:eventSlug` | Public (if `public_listed`) or Authenticated | Event overview, schedule, rules summary, registration CTA |
| `/events/:eventSlug/leaderboard` | Visibility-Gated (`rpc_get_leaderboard`) | Live/frozen leaderboard + projector/kiosk fullscreen mode (`?kiosk=1`) |
| `/auth/login` | Guest-Preferred | Sign in (Email/Password, Magic Link, or Provisioned Team Credentials). Post-login routing redirects `event_staff`/`org_admin` to `/admin`, users with 1 active event team directly to `/events/:slug/play`, or `/events` catalog otherwise. |
| `/auth/register` | Guest-Preferred | Self-service participant account registration |
| `/auth/callback` | Public | Supabase Auth OAuth/Magic-Link PKCE callback handler |
| `/events/:eventSlug/join` | `RequireAuth` | Create Team (generates join code) or Join Team via Join Code |
| `/events/:eventSlug/play` | `RequireAuth` + `RequireEventTeam` | Escape Room Team Portal root (Level Progression Map, active level workspace, live timer, announcements, team score summary) |
| `/events/:eventSlug/play/levels/:levelId` | `RequireAuth` + `RequireEventTeam` | Focused Level view listing unlocked challenges, story narrative, and challenge solver panel |
| `/events/:eventSlug/play/challenges/:challengeId` | `RequireAuth` + `RequireEventTeam` | Dedicated deep-link Challenge view (auto-redirects/blocks if level locked) |
| `/events/:eventSlug/play/submissions` | `RequireAuth` + `RequireEventTeam` | Team's complete submission timeline, status badges, grader feedback |
| `/admin` | `RequireAuth` + `RequireAnyStaffOrOrg` | Organization & Event selector dashboard |
| `/admin/events/:eventId` | `RequireEventStaff(ALL)` | Live Command Center (state transitions, pause/resume, timer controls, live stats, announcements) |
| `/admin/events/:eventId/builder` | `RequireEventStaff(['event_admin'])` | Level ordering, challenge editor (all 7 types), answer secret editor, hint manager, pre-flight validator |
| `/admin/events/:eventId/teams` | `RequireEventStaff(['event_admin','proctor'])` | Team roster, CSV bulk import, credential provisioning, join-code rotation, bonus time, disqualify/reinstate |
| `/admin/events/:eventId/grading` | `RequireEventStaff(['event_admin','grader'])` | Manual Grading Queue (`pending_manual` filter), rubric side-by-side view, score assignment & regrade triggers |
| `/admin/events/:eventId/scores` | `RequireEventStaff(['event_admin'])` | Score ledger explorer, manual adjustment form (mandatory reason), audit log trail |
| `/admin/events/:eventId/audit` | `RequireEventStaff(['event_admin'])` | Filterable immutable `audit_logs` inspector with JSON before/after diff viewer |

---

## 3. Proposed Frontend Module Directory Layout

```text
src/
  app/              # Router, AuthProvider, QueryClient, ErrorBoundary
  lib/
    supabase.ts     # Anon client singleton (strictly NO service_role)
    clock.ts        # Server time offset estimator & pause-aware countdown hook
    idempotency.ts  # Per-draft UUID generator/retainer for safe retries
    sanitize.ts     # Markdown rendering pipeline with rehype-sanitize
  types/            # database.generated.ts + explicit strict domain.ts
  schemas/          # Zod schemas for all 7 question payloads & admin configs
  features/
    auth/           # Login, Register, Provisioned Team Login, Route Guards
    events/         # Event catalog, registration lobby, team create/join
    escape-room/    # Level map, ChallengeSolver (7 sub-renderers), HintDrawer, SubmissionHistory
    leaderboard/    # Live standings table, Tie-break tooltip, Freeze banner, Kiosk view
    announcements/  # Toast alerts + pinned banner drawer
    admin/          # Command Center, Builder, Grading Queue, Team Provisioning, Audit Viewer
```

---

## 4. Dynamic Challenge Renderers (All 7 Question Types)

`ChallengeSolver` dispatches strictly by `challenge.questionType`:
1. **`numeric`**: Controlled numeric input supporting decimals/negatives; client Zod check prevents empty/`NaN` submits; displays unit/precision hints from prompt.
2. **`text`**: Single-line text input with character counter; whitespace preserved accurately before server normalization.
3. **`multiple_choice`**: Accessible `radiogroup` rendered strictly from `challenge.optionsJson` sorted by `sort_order`.
4. **`multi_select`**: Accessible `checkbox` group rendered from `optionsJson`, displaying partial-credit eligibility notice derived from `challenge.scoringMode`.
5. **`code_output`**: Read-only syntax-highlighted `code_snippet` block (`code_language`) + monospace `<textarea>` for predicted stdout.
6. **`code_correction`**: Read-only broken `code_snippet` reference + monospace code editor `<textarea>` (pre-populated optionally from starter snippet or blank, supporting Tab indentation) + clear indicator whether auto-matched or manual-reviewed.
7. **`long_form`**: Rich accessible `<textarea>` with live character count against dynamic `maxLength`, autosaved locally in `sessionStorage` draft keyed by `(teamId, challengeId)` so accidental refresh never loses essay progress.

---

## 5. Critical UX States & Operational Resilience

| UI State | Trigger | Required User Experience |
| :--- | :--- | :--- |
| **Event Paused Overlay** | `events.status === 'paused'` | Non-dismissible status banner/modal across workspace: *"Competition Paused by Organizers"* + frozen timer display; Submit & Hint Unlock buttons disabled gracefully while preserving any unsaved draft text. |
| **Locked Level Card** | `team_level_states.status === 'locked'` | Displays level title, lock icon, and dynamic unlock rule explanation (e.g., *"Complete Level 1 to unlock"* or *"Requires 250 pts"*). Zero challenge data rendered or fetched. |
| **Cooldown Countdown** | `cooldownUntil > serverNow` | Submit button displays live remaining cooldown (`Retry in 12s`) computed against `clock.ts` offset. |
| **Pending Manual Review** | `challenge.status === 'pending_manual_review'` | Displays badge *"Submitted — Awaiting Grader Review"* with timestamp and read-only view of submitted answer. |
| **Frozen Leaderboard** | `leaderboard.isFrozen === true` | Prominent top banner: *"Standings Frozen as of HH:MM — Final results revealed at event close."* |
| **Network Offline / Reconnect** | `navigator.onLine === false` or Realtime `CHANNEL_ERROR` | Top amber status strip *"Connection lost — retaining your answer draft and syncing once reconnected"*. Retry button preserves exact `idempotency_key` until server acknowledges. |
| **Accessibility (`NFR-ACC`)** | All interactive views | `aria-live="polite"` for announcements and submission outcomes; `aria-live="off"` on tick-every-second countdowns (announcing only at 5m, 1m, 30s milestones so screen readers aren't flooded). |
