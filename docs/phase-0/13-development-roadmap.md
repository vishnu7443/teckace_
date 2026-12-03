# 13 — Phase-Wise Development Roadmap & Dependency Map

**Document ID:** `TEKACE-P0-13`  
**Phase:** Phase 0  
**Scope:** Implementation Phases 1–6, Critical Path Dependencies, Requirement Mapping, and Phase 1 Entry Criteria  

---

## 1. Dependency Map (DAG)

```mermaid
flowchart LR
    P0["Phase 0<br/>Architecture & Blueprint"] --> P1["Phase 1<br/>Repo, Schema, RLS & Core Auth"]
    P1 --> P2["Phase 2<br/>Team Lifecycle, Orgs & Admin Event CRUD"]
    P1 --> P3["Phase 3<br/>Gameplay RPCs: Grading, Ledger, Progression, Timer"]
    P2 --> P4["Phase 4<br/>Team Escape Room Portal & Live Leaderboard UI"]
    P2 --> P5["Phase 5<br/>Admin Command Center, Builder & Grading Console"]
    P3 --> P4
    P3 --> P5
    P4 --> P6["Phase 6<br/>Security Hardening, Load Tests, E2E & Ops Readiness"]
    P5 --> P6
```

---

## 2. Phase Breakdown & Scope

### Phase 1: Foundation, Schema, RLS & Auth Skeleton
- **Objectives**: Initialize Git repository, Vite + React + TypeScript strict workspace, Tailwind CSS, local Supabase project (`supabase init`), migrations for all 23 tables/enums/constraints/triggers, helper functions + RLS policies, `pgTAP` baseline security tests, and Supabase Auth shell (`Login`, `Register`, `profiles`).
- **Requirements Covered**: `FR-AUTH-01`, `FR-AUTH-02`, `FR-AUTH-04`, `FR-AUTH-05`, `NFR-SEC-02`, `NFR-SEC-03`, `NFR-MAINT-01`, `NFR-MAINT-02`.
- **Exit Gate**: `supabase db reset` passes cleanly; `pgTAP` verifies 100% RLS coverage and zero `authenticated` access to `challenge_answer_configs` / `team_secrets`.

### Phase 2: Organization, Event Configuration & Team Provisioning
- **Objectives**: Implement `rpc_admin_upsert_event`, `rpc_admin_run_preflight`, `rpc_create_team`, `rpc_join_team`, `rpc_leave_team`, Edge Functions `admin-provision-team-credentials` & `admin-bulk-import-teams`, public event catalog (`/`, `/events/:slug`), and team lobby (`/events/:slug/join`).
- **Requirements Covered**: `FR-ORG-01`, `FR-EVT-01..05`, `FR-TEAM-01..06`, `FR-AUTH-03`.
- **Exit Gate**: Multi-org isolation verified; single-team-per-event DB constraint and `TEAM_FULL` race lock pass integration tests.

### Phase 3: Gameplay Core Engine (RPCs, Grading, Scoring, Progression, Timers)
- **Objectives**: Implement `rpc_get_server_time`, `rpc_get_team_workspace`, `rpc_submit_answer` (all 7 question types + partial credit + attempt/time decay + row locking + idempotency), `rpc_unlock_hint`, `rpc_get_leaderboard` (live + freeze reconstruction), `rpc_transition_event_state` (pause/resume clock shifts), `rpc_admin_grade_submission`, `rpc_admin_adjust_score`, `rpc_admin_regrade_challenge`, and `rpc_admin_unlock_level`.
- **Requirements Covered**: `FR-LVL-01..05`, `FR-CHG-01..05`, `FR-SUB-01..06`, `FR-SCR-01..05`, `FR-TMR-01..04`, `FR-LDR-01..03`.
- **Exit Gate**: Full Vitest + pgTAP integration suite passing across all formulas, `SEC-TC-01..11`, and 20-way concurrency submission stress test.

### Phase 4: Participant Escape Room Portal & Real-Time Leaderboard UI
- **Objectives**: Build `/play`, `/play/levels/:id`, `/play/challenges/:id`, `/play/submissions`, `/events/:slug/leaderboard`, server-skew synchronized timer bar, paused event blocker overlay, all 7 dynamic challenge input components, hint drawer, live announcements banner, offline draft retention, and Realtime subscriptions (`event_leaderboard_signals` + team channels).
- **Requirements Covered**: `FR-LDR-04`, `FR-ANN-01`, `NFR-PERF-03`, `NFR-REL-04`, `NFR-ACC-01`, `NFR-ACC-02`.
- **Exit Gate**: Playwright E2E Escape Room completion & offline/pause flows pass with 0 axe-core critical accessibility violations.

### Phase 5: Admin Command Center, Escape Room Builder & Manual Grading Console
- **Objectives**: Build lazy-loaded `/admin/*` suite: Event Builder (drag/sort levels, all 7 challenge editors + secret config editor, hint editor, pre-flight checker), Live Command Center (Start/Pause/Resume/Close, timer delta controls, announcements), Team Operations Console (CSV import, credential export, disqualify/reinstate, force-unlock), Manual Grading Queue, Score Adjustment + Audit Viewer, and `admin-export-results` Edge Function.
- **Requirements Covered**: `FR-ADM-01`, `FR-ADM-02`, `FR-AUD-01`, `NFR-OBS-01`, `NFR-OBS-02`.
- **Exit Gate**: Complete organizer-to-participant dress rehearsal executed purely through UI without touching SQL console.

### Phase 6: Security Audit, Load Testing & Production Hardening
- **Objectives**: Run complete `SEC-TC-01..13` penetration suite, `k6` 300-user spike & 150-team sustained simulation, bundle secret/size audit (`<= 250 KB` initial gzipped), staging PITR/backup restore drill, and operational runbook dry-run.
- **Requirements Covered**: `NFR-PERF-01..05`, `NFR-SEC-01..06`, `NFR-CONC-01..03`, all release acceptance gates (`11` §4).
- **Exit Gate**: Zero open P0/P1 defects; sign-off by Engineering, Security, and Event Operations leads.

---

## 3. Phase 1 Entry Criteria (Must All Be Met Before Coding Starts)

1. All 15 Phase 0 blueprint files reviewed and approved without unresolved contradictions.
2. Stakeholder confirmation (or explicit acceptance of safe defaults) on `BD-01` through `BD-08` (`01` §6), especially:
   - Default onboarding emphasis (`BD-01`: Individual Auth + Join Code vs Admin-Provisioned Credentials).
   - Confirmation that v1.0 `code_correction` uses deterministic matching/manual review rather than remote compiler sandboxes (`BD-02`).
3. Development prerequisites resolved on developer workstation (`D:\mac\teckace`):
   - Git repository initialized (`git init`).
   - Docker Desktop started (or dedicated remote Supabase dev project credentials configured) so `supabase db reset` and `pgTAP` tests execute reproducibly.
4. Agreed CI hosting target (GitHub Actions / Vercel / Cloudflare Pages) and Supabase environment provisioning plan.
