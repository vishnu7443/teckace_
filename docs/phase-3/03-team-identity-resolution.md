# 03 — Team Identity Resolution

**Document ID:** `TEKACE-P3-03`  
**Phase:** Phase 3 — Team Identity & Authentication Portal  

---

## 1. Server-Authoritative Resolution Flow

Team identity is NEVER resolved from URL parameters (`?team_id=...`), browser storage, or client-editable state. Instead, resolution occurs inside PostgreSQL (`supabase/migrations/20261129000800_team_identity_and_clock_rpc.sql`):

1. Browser calls `fetchTeamPortalContext(selectedEventId?)` (`src/services/team/teamPortalService.ts`), invoking `rpc_resolve_team_portal_context(p_event_id)`.
2. Inside `rpc_resolve_team_portal_context`:
   - Reads `v_user_id := auth.uid()` directly from the verified Supabase JWT (`42501 UNAUTHORIZED` if null).
   - Queries `public.team_members` joined with `public.teams`, `public.events`, and `public.organizations` where `tm.user_id = auth.uid()` AND `tm.status = 'active'` AND `o.status = 'active'`.
   - If `p_event_id` is passed (solely to switch among events where the caller already belongs), verifies membership against `tm.user_id = auth.uid()`. Requesting an event where the user has no active membership returns `resolutionStatus: 'unauthorized_event'` with `activeContext: null`.
3. Validates eligibility states server-side:
   - No active `team_members` row (including `status = 'removed'`) -> `'no_team_membership'`.
   - `teams.status IN ('disqualified', 'withdrawn')` -> `'team_disabled'` (returns reason only; withholds levels, scores, announcements, and submissions).
   - `events.status IN ('draft', 'archived')` -> `'event_unavailable'`.
   - Eligible (`teams.status IN ('registered', 'active')` and `events.status IN ('published', 'live', 'paused', 'closed')`) -> `'eligible'`.

---

## 2. Multi-Event Account Handling

Following the Phase 0/Phase 2 model (`uq_team_members_active_per_event`), one user account may hold at most one active team per event while belonging to different teams across different events:
- `rpc_resolve_team_portal_context` returns `registrations[]` containing all active event registrations for `auth.uid()`, prioritized by `'live'`, `'paused'`, `'published'`, `'closed'`.
- When `registrations.length > 1`, `TeamDashboardPage` exposes a switcher scoped exclusively to those backend-returned `eventId` entries; selecting an event re-queries `rpc_resolve_team_portal_context(eventId)` while still deriving `team_id` exclusively on the server.
- All RPC responses are validated at runtime with Zod (`TeamPortalContextResponseSchema`, `TeamSubmissionsOverviewResponseSchema`) before rendering.
