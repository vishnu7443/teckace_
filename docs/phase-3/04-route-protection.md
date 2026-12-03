# 04 — Protected Routing & Guard Architecture

**Document ID:** `TEKACE-P3-04`  
**Phase:** Phase 3 — Team Identity & Authentication Portal  

---

## 1. Approved Team Routes (`src/config/routes.ts` & `src/app/routesConfig.ts`)

| Route Path | Guard Wrapper | Page Component | Behavior |
| :--- | :--- | :--- | :--- |
| `/team/login` (and `/auth/login`) | `RedirectIfAuthenticated` | `TeamLoginPage` | Displays login form for guests; shows `LoadingState` while initializing; redirects authenticated users to sanitized `state.from` or `/team/dashboard`. |
| `/team/dashboard` | `RequireTeamAuth` | `TeamDashboardPage` | Blocks unauthenticated users -> `/team/login`; shows `LoadingState` during session restore; loads server-resolved team context. |
| `/team/submissions` | `RequireTeamAuth` | `TeamSubmissionsPage` | Blocks unauthenticated users -> `/team/login`; displays authorized read-only team submissions and Phase 4 notice. |

---

## 2. Guard Behavior & Anti-Flash Guarantees (`src/features/auth/components/RouteGuards.tsx`)

- **No Content Flash Before Verification**: Both `RequireTeamAuth` and `RedirectIfAuthenticated` render `<LoadingState />` whenever `auth.status === 'initializing'`. Protected `<Outlet />` children never mount until `auth.status === 'authenticated'` and `session !== null`.
- **Open-Redirect Protection**: `RedirectIfAuthenticated` validates `location.state.from` via `sanitizeInternalTarget()`, accepting only relative paths starting with `/` (and rejecting `//`), falling back safely to `/team/dashboard`.
- **Defense in Depth**: Frontend guards exist purely for UX flow. Authoritative data isolation is enforced in PostgreSQL RLS (`20261129000700`) and `SECURITY DEFINER` RPCs (`20261129000800`).
