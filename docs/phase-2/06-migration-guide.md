# 06 — Database Migration Guide

**Document ID:** `TEKACE-P2-06`  
**Phase:** Phase 2 — Database Architecture & Security Foundation  

---

## 1. Migration Dependency Order

All migrations reside in `supabase/migrations/` and execute deterministically in lexicographical order:

| Order | File | Dependencies | Objects Created |
| :---: | :--- | :--- | :--- |
| 1 | `20261129000100_extensions_and_enums.sql` | Clean DB | `extensions` schema, `pgcrypto` extension, 26 domain enums |
| 2 | `20261129000200_identity_org_and_events.sql` | `000100` | `profiles`, `organizations`, `organization_members`, `events`, `event_staff`, `event_leaderboard_signals` |
| 3 | `20261129000300_teams_and_membership.sql` | `000200` | `teams`, `team_secrets`, `team_members`, `team_join_attempts` |
| 4 | `20261129000400_levels_challenges_and_secrets.sql` | `000200` | `levels`, `challenges`, `challenge_answer_configs`, `hints`, `hint_contents` |
| 5 | `20261129000500_progression_submissions_ledger_and_audit.sql` | `000300`, `000400` | `team_level_states`, `team_challenge_states`, `team_hint_unlocks`, `submissions`, `score_events`, `team_score_snapshots`, `announcements`, `audit_logs` |
| 6 | `20261129000600_triggers_and_integrity.sql` | `000500` | Timestamps, version bump, immutability, state machine, snapshot sync, signup hook, privilege guards, audit triggers |
| 7 | `20261129000700_rls_and_security_boundaries.sql` | `000600` | `SECURITY DEFINER` helpers, table/column grants, RLS enablement, all 23-table policies |

---

## 2. Applying & Reproducing Migrations

### 2.1 Automated In-Process PostgreSQL Verification (Current Workstation)
Runs every SQL migration from scratch against compiled PostgreSQL (`PGlite` + `pgcrypto`) inside Vitest:
```bash
npm test
```

### 2.2 Local Docker Supabase Workflow (Requires Running Docker Desktop)
```bash
npx supabase start
npx supabase db reset
npx supabase test db
npx supabase gen types typescript --local > src/types/database.ts
```

### 2.3 Hosted Staging / Production Rollout
```bash
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```
Never edit schema or RLS policies manually in the hosted dashboard; all changes must land as forward-only SQL migrations in `supabase/migrations/`.
