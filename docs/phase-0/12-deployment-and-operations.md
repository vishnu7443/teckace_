# 12 — Deployment, Monitoring, Backup & Recovery Strategy

**Document ID:** `TEKACE-P0-12`  
**Phase:** Phase 0  
**Scope:** Environments, CI/CD Migration Gates, Observability, Backup/PITR, and Live Event Incident Playbooks  

---

## 1. Environment Topology

| Environment | Purpose | Hosting | Database & Auth |
| :--- | :--- | :--- | :--- |
| **Local Dev** | Developer feature & SQL testing | Vite (`localhost:5173`) | Local Supabase Docker stack (`supabase start`) or isolated dev branch |
| **Staging** | Dry-runs, k6 load testing, Playwright E2E, dress rehearsals | Vercel / Cloudflare Pages / Netlify preview | Dedicated Staging Supabase Project (Pro/Free isolated) |
| **Production** | Live association events & public leaderboards | Static CDN (Vercel / Cloudflare Pages) + Supabase Production Project | Production Supabase (Supabase Pro recommended for PITR & pooled capacity during live fests) |

### 1.1 Environment Variables Contract
- **Frontend Build (`VITE_*` — Publicly Visible)**:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
  - `VITE_APP_ENV` (`development` | `staging` | `production`)
- **Edge Functions & CI Only (Strictly Secret)**:
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `SUPABASE_DB_URL` (CI migration runner only)

---

## 2. CI/CD Pipeline & Deployment Gates

Every Pull Request to `main` executes automated gates before merge:
1. **Static & Security Gate**: `npm run typecheck` (`tsc --noEmit`), `npm run lint`, secret scan, and bundle size check.
2. **Database Migration Reset Gate**: Starts ephemeral Supabase DB (`supabase db reset`), runs all `supabase/migrations/*.sql` sequentially, runs `pgTAP` RLS/constraint/RPC tests (`supabase test db`).
3. **Unit & Integration Tests**: Runs Vitest domain + concurrency suites.
4. **E2E & Accessibility Suite**: Runs Playwright headless browser suite against built preview bundle + local Supabase.
5. **Production Deployment Order**:
   - Step A: Apply forward-only SQL migrations (`supabase db push`) with backward-compatible rollout (never drop live columns mid-event).
   - Step B: Deploy Edge Functions (`supabase functions deploy`).
   - Step C: Verify health smoke checks -> deploy static Vite SPA bundle to CDN.

---

## 3. Monitoring, Alerting & Structured Logging

### 3.1 Observability Signals
- **PostgreSQL / Supabase Metrics**: Connection pool saturation (Supavisor active connections vs pool size), slow query log (>200ms), deadlock count (`deadlocks`), and Realtime concurrent WebSocket connections.
- **Edge Function Structured JSON Logs**: Every invocation emits `{ timestamp, requestId, fnName, eventId, actorUserId, status, durationMs, errorCode }` (zero raw answers, passcodes, or tokens logged!).
- **Application Telemetry**: Client-side global React ErrorBoundary reporting unhandled UI crashes and Realtime disconnect spike counts.

### 3.2 Pre-Event & Live Alerts

| Alert Condition | Threshold | Severity | Immediate Action |
| :--- | :--- | :--- | :--- |
| DB Connection Utilization | > 75% pool limit | Warning | Inspect unpooled client calls; confirm Supavisor transaction mode active. |
| Submission RPC Error Spike | > 5% `5xx` or lock timeout in 1 min | Critical | **Pause Event** if DB degraded; inspect `pg_stat_activity` for blocked locks. |
| Realtime Disconnect Wave | > 20% clients reconnect within 30s | Warning | Post organizer announcement confirming network stability; client auto-resyncs. |
| `score_events` Ledger Mismatch | Any team `snapshot != SUM(ledger)` | Critical | Run reconciliation repair RPC and inspect audit trail immediately. |

---

## 4. Backup, PITR & Recovery Strategy

1. **Automated Daily Backups + Point-in-Time Recovery (PITR)**:
   - Production Supabase project enabled with PITR (allowing second-level restore before accidental corruption).
2. **Pre-Event Golden Backup (Mandatory T-2 Hours Before Live Event)**:
   - Execute `pg_dump` schema + configured event seed snapshot (`events`, `levels`, `challenges`, `challenge_answer_configs`, `hints`, `hint_contents`, `teams`) stored in encrypted backup storage so an event config can be restored in minutes.
3. **Post-Event Immutable Archive**:
   - Immediately after `events.status = 'closed'`, export full JSON/CSV results package (`admin-export-results`) + DB snapshot for association records.

---

## 5. Live Competition Incident Runbooks

### Playbook 1: Venue Network Outage During Live Competition
1. Event Admin clicks **Pause Event** (`rpc_transition_event_state(..., 'paused', 'Venue network outage')`). Timers freeze automatically.
2. Post Urgent Announcement (`"Network disruption detected — timers are frozen safely"`).
3. Once connectivity restores, verify server sync, then click **Resume Event** (`scheduled_end_at` shifts forward automatically by exact paused duration).

### Playbook 2: Flawed / Ambiguous Challenge Answer Key Discovered Mid-Event
1. Optionally pause or post announcement acknowledging challenge review.
2. Update `challenge_answer_configs` via Admin Builder (`rpc_admin_upsert_challenge`).
3. Run `rpc_admin_regrade_challenge(event_id, challenge_id, reason)` — atomically re-evaluates all prior attempts and appends compensating `submission_regrade` entries to `score_events` cleanly.

### Playbook 3: Unauthorized Credential / Team Impersonation Suspected
1. Admin rotates team join code (`rpc_rotate_team_join_code`) or revokes compromised `team_members` row (`status = 'removed'`), taking effect immediately at RLS/RPC checks.
2. Inspect `audit_logs` and `submissions` timestamps for affected team; invalidate compromised submissions if warranted.
