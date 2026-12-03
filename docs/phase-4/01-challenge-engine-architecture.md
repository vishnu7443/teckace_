# 01 — Phase 4 Challenge Engine Architecture

**Document ID:** `TEKACE-P4-01`  
**Phase:** Phase 4 — Dynamic Challenge Engine

---

## 1. End-to-End Architecture

Phase 4 implements a fully database-driven, modular challenge engine integrated with Phase 1's foundation, Phase 2's PostgreSQL security boundaries, and Phase 3's server-resolved team identity layer:

- **Database Authoritative Core (`supabase/migrations/20261129000900`–`001000`)**:
  - Extends `public.question_type` with `'final_password'`.
  - Extends `public.challenges` with non-breaking metadata columns (`difficulty`, `instructions`, `time_limit_seconds`, `challenge_config`) guarded by `chk_challenges_config_no_secrets`.
  - Executes level progression, locked/unpublished isolation, hint unlocking, answer validation, and admin builder actions exclusively through `SECURITY DEFINER` RPCs (`SET search_path = ''`).
- **Frontend Service & State Layer**:
  - `src/services/challenge/challengeService.ts` and `src/services/admin/adminChallengeService.ts` wrap RPC calls and validate payloads cleanly against runtime Zod schemas in `src/schemas/challengeEngine.ts`.
  - `src/hooks/useChallengeEngine.ts` coordinates TanStack Query caching keyed on authenticated user ID cleanly with mutation-triggered invalidation.
- **Modular Challenge Presentation**:
  - `src/features/challenge-engine/ChallengeHost.tsx` separates configuration parsing, registry dispatch, draft input collection, client usability validation, idempotent submission, and hint unlocking.
  - Participant views live at `/team/levels` (`TeamLevelsPage`) and `/team/level/:id` (`TeamLevelDetailPage`) behind `RequireTeamAuth`.
  - Admin builder tools live under lazy-loaded `/admin` (`AdminDashboardPage`) and `/admin/events/:eventId/builder` (`AdminBuilderPage`) guarded on server by `has_event_role(p_event_id, ARRAY['event_admin'])`.
- **Phase 4 Boundaries Maintained**:
  - Scoring calculation deltas (`score_events` ledger writes) remain deferred (`raw_score = 0.00`, `awarded_delta = 0.00`), and public leaderboard views remain deferred per Phase 4 scope rules.

---

## 2. Studio Visual Design System (`src/styles/index.css`)

The Phase 4 visual system pairs Google Fonts (`Google Sans Flex` & `Google Sans Code` via `index.html`) with a warm alabaster, obsidian forest, and botanical meadow sage studio palette tailored for student usability:

- **Typography & Code:** Regular/medium geometric headings (`Google Sans Flex`, tight `-0.025em` tracking) and fixed-width code (`Google Sans Code`), paired with deep forest terminal code frames (`#142119` / `#eaf1eb`).
- **Surfaces & Hero Textures:** Warm cream studio canvas (`#f6f4ef`) and porcelain card surfaces (`#fcfbf8`), hairline structural borders (`#dce0d8`), soft sage hero washes (`.studio-hero-wash`), and radial CSS halftone overlays (`.studio-halftone`).
- **Brand & Status Accents:** Deep obsidian forest green primary actions (`#182b1e`) and soft sage meadow pills (`#e7f3df`), paired with pine (`#165b33`), warm harvest amber (`#9a6700`), and crimson (`#9f2727`) states.
