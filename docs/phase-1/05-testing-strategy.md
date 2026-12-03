# 05 — Phase 1 Testing Strategy

**Document ID:** `TEKACE-P1-05`  
**Phase:** Phase 1 — Project Foundation & Engineering Setup  

---

## 1. Phase 1 Testing Scope

Phase 1 establishes the Vitest + Testing Library (`jsdom`) testing infrastructure and validates every foundational boundary implemented in this phase without mocking away real configurations or testing unimplemented Phase 2+ features.

---

## 2. Implemented Test Suites (`tests/`)

| Test File | Coverage & Assertions |
| :--- | :--- |
| `tests/setup.ts` | Registers `@testing-library/jest-dom/vitest`, runs DOM `cleanup()`, and resets cached Supabase client state via `resetSupabaseClientForTests()` after every test. |
| `tests/env.test.ts` | Verifies `parseEnv()` and `assertValidEnv()` across valid configs, invalid/missing `VITE_SUPABASE_URL` protocols, placeholder/missing `VITE_SUPABASE_ANON_KEY`, and forbidden `VITE_*SERVICE_ROLE*` / `VITE_*DB_URL*` exposure blocking. |
| `tests/supabase-boundary.test.ts` | Verifies `createSupabaseBrowserClient()` instantiates a valid typed client from public anon configuration, `getSupabaseClient()` throws `SupabaseConfigurationError` when runtime env is absent, and `inspectSupabaseBoundary()` returns non-crashing diagnostic state without network calls. |
| `tests/app.test.tsx` | Renders root `<App />` with layout landmarks (`banner`, `navigation`, `main`, `contentinfo`), verifies `AppErrorBoundary` catches render failures and recovers on retry, tests `<LoadingState />` status accessibility, and verifies `<RouteErrorFallback />` catches router loader/element errors. |
| `tests/routes.test.tsx` | Validates that `CONCRETE_ROUTE_CASES` matches every entry in `ROUTE_DESCRIPTORS` (19 routes), confirms every public, auth, team-join, escape-room, and lazy-loaded admin route resolves cleanly with dynamic param capture, and verifies unknown paths render `NotFoundPage` (`404`). |

---

## 3. Verification Gates Executed

Every Phase 1 change is verified sequentially against:
1. `npm run typecheck` — Strict TypeScript (`tsconfig.app.json` + `tsconfig.node.json`) with zero errors.
2. `npm run lint` — ESLint 10 (`strictTypeChecked`, `stylisticTypeChecked`, React Hooks, React Refresh) with zero errors and zero warnings.
3. `npm run format:check` — Prettier validation across all source, config, and test files.
4. `npm test` — Full Vitest suite in `jsdom`.
5. `npm run build` — Production Vite bundle verifying code-splitting and zero build errors.

---

## 4. Deferred Testing (Phases 2–6)

The following test layers specified in Phase 0 (`docs/phase-0/11-testing-and-acceptance-criteria.md`) intentionally activate when their underlying subsystems are built:
- `pgTAP` database constraint, composite FK, trigger, and RLS tests (Phase 2/3).
- Concurrency `SELECT ... FOR UPDATE` and scoring formula integration tests against local Supabase (Phase 3).
- Playwright E2E browser journeys and `@axe-core/playwright` accessibility scans (Phase 4/5).
- `k6` 300-user load & start-spike simulations (Phase 6).
