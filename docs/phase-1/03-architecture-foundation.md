# 03 — Architecture Foundation

**Document ID:** `TEKACE-P1-03`  
**Phase:** Phase 1 — Project Foundation & Engineering Setup  

---

## 1. Alignment with Approved Phase 0 Blueprint

Phase 1 implements the client foundation, tooling, and integration boundaries specified in Phase 0 (`05-system-architecture.md`, `10-ui-ux-and-route-specification.md`, `ADR-001`):

- **Frontend Framework**: React 19 + Vite 8 + TypeScript (`strict: true`, `noImplicitAny: true`, `noUncheckedIndexedAccess: true`) + Tailwind CSS v4 (`@tailwindcss/vite`).
- **Routing & Server-State Layer**: `react-router-dom` v7 (`createBrowserRouter` / `createMemoryRouter`) + `@tanstack/react-query` v5 initialized at `App.tsx`.
- **Schema Validation**: `zod` v4 enforcing strict runtime checks on environment variables (`src/config/env.ts`).
- **Supabase Integration Boundary**: Centralized singleton and factory (`src/services/supabase/client.ts`) configured solely via validated public anon credentials.
- **Phase Boundary Clarification**: While Phase 0 `13-development-roadmap.md` initially sketched schema work in Phase 1, the Phase 1 execution directive explicitly defers production tables, RLS policies, RPC functions, and Supabase Auth flows to **Phase 2+**. Phase 1 implements zero database tables or business workflows.

---

## 2. Implemented Foundational Patterns

### 2.1 Centralized Routing & Code Splitting
- `src/config/routes.ts` defines `APP_ROUTES` and `ROUTE_DESCRIPTORS` covering all 19 approved public, auth, team-join, escape-room gameplay, and admin routes.
- `src/app/routesConfig.ts` builds the shared `RouteObject[]` tree consumed by both `createBrowserRouter` (`src/app/App.tsx`) and `createMemoryRouter` (`tests/routes.test.tsx`).
- `src/app/lazyAdmin.ts` + `React.Suspense` lazy-load `AdminShellLayout` and all 7 admin views, verified in `vite build` to emit separate chunks without pulling admin code into the initial participant bundle.

### 2.2 Error Handling & Resilience Shell
- `AppErrorBoundary` (`src/components/feedback/AppErrorBoundary.tsx`) wraps the root `<QueryClientProvider>` and `<RouterProvider>` to catch unexpected render exceptions and present an accessible `ErrorState` with a `Retry` recovery action.
- `RouteErrorFallback` (`src/app/RouteErrorFallback.tsx`) handles router-level navigation exceptions and links safely back to `/`.
- `NotFoundPage` (`src/features/system/pages/NotFoundPage.tsx`) handles `*` wildcard paths cleanly.
- `LoadingState` (`src/components/feedback/LoadingState.tsx`) provides accessible (`role="status"`, `aria-live="polite"`) Suspense fallbacks during lazy chunk resolution.

### 2.3 Design System Tokens (`src/styles/index.css`)
- Uses Tailwind CSS v4 `@theme` CSS custom properties for semantic surface (`--color-surface-950..700`), typography (`--color-ink-50..500`), brand/accent (`--color-brand-*`, `--color-accent-*`), and status (`--color-status-success|warning|danger|info`) tokens, plus global `:focus-visible` keyboard focus outlines.

### 2.4 Centralized Supabase Boundary (`src/services/supabase/`)
- `createSupabaseBrowserClient(config)` binds PKCE auth flow (`flowType: 'pkce'`, `autoRefreshToken: true`, `persistSession: true`) to `Database` (`src/types/database.ts`).
- `getSupabaseClient()` enforces `assertValidEnv()` before creating the client singleton and raises `SupabaseConfigurationError` if required public environment variables are missing or invalid.
- `inspectSupabaseBoundary()` provides a safe, synchronous, zero-network status summary for UI configuration feedback without making premature calls to unmigrated Phase 2 tables.
