# 06 — Dependency Register

**Document ID:** `TEKACE-P1-06`  
**Phase:** Phase 1 — Project Foundation & Engineering Setup  

Every dependency below directly implements an approved Phase 0 architectural decision (`docs/phase-0/05-system-architecture.md` and `docs/phase-0/15-architecture-decision-records.md`). No speculative libraries or Phase 2–6 deferred tools were added.

---

## 1. Runtime Dependencies (`dependencies`)

| Package | Version Range | Architectural Justification |
| :--- | :--- | :--- |
| `react` | `^19.3.1` | Core declarative UI library (`ADR-001`). |
| `react-dom` | `^19.3.1` | Browser DOM renderer paired with `react`. |
| `react-router-dom` | `^7.18.7` | Client-side routing, lazy route segments, and error elements (`10-ui-ux-and-route-specification.md`). |
| `@tanstack/react-query` | `^5.108.4` | Server-state caching, deduplication, and Realtime invalidation foundation (`05-system-architecture.md`). |
| `@supabase/supabase-js` | `^2.119.2` | Official typed client boundary for Supabase Auth, PostgREST RPCs, and Realtime (`ADR-001`). |
| `zod` | `^4.6.7` | Strict runtime schema validation for environment variables and future typed RPC inputs (`NFR-MAINT-01`). |
| `lucide-react` | `^1.83.0` | Lightweight, tree-shakeable SVG icon set (`05-system-architecture.md`). |

---

## 2. Development & Verification Dependencies (`devDependencies`)

| Package | Version Range | Justification |
| :--- | :--- | :--- |
| `vite` | `^8.4.0` | Fast ES module bundler and local dev/preview server (`ADR-001`). |
| `@vitejs/plugin-react` | `^6.3.0` | React JSX transform and Fast Refresh integration for Vite. |
| `typescript` | `~5.9.3` | Strict static type checker; pinned to `5.9.x` for full compatibility with `typescript-eslint@8.74.0` (`>=4.8.4 <6.1.0`). |
| `tailwindcss` | `^4.3.5` | Utility CSS styling framework (`ADR-001`). |
| `@tailwindcss/vite` | `^4.3.5` | Zero-config Tailwind CSS v4 Vite integration. |
| `eslint` | `^10.16.0` | Static code quality and strict rule enforcement. |
| `@eslint/js` | `^10.0.1` | Core ESLint recommended rule preset. |
| `typescript-eslint` | `^8.74.0` | Type-checked TypeScript lint rules (`strictTypeChecked`, `stylisticTypeChecked`). |
| `eslint-plugin-react-hooks` | `^7.1.1` | Enforces Rules of Hooks and exhaustive hook dependencies. |
| `eslint-plugin-react-refresh` | `^0.5.8` | Validates Vite Fast Refresh module boundaries. |
| `eslint-config-prettier` | `^10.1.9` | Disables ESLint formatting rules that conflict with Prettier. |
| `globals` | `^17.14.0` | Standard browser global definitions for ESLint flat config. |
| `prettier` | `^3.10.1` | Deterministic source code formatting. |
| `vitest` | `^5.1.2` | Vite-native test runner for unit and routing smoke tests. |
| `jsdom` | `~28.1.0` | Browser DOM test environment compatible with installed Node `v22.14.0` (avoids `jsdom@31` Node `>=22.22.2` engine mismatch). |
| `@testing-library/react` | `^16.3.3` | Accessible DOM rendering and query assertions for React 19 components. |
| `@testing-library/jest-dom` | `^8.0.0` | Semantic DOM matchers (`toBeVisible`, `toBeInTheDocument`, `toHaveAttribute`). |
| `@testing-library/user-event` | `^14.6.13` | Realistic user interaction simulation (`AppErrorBoundary` recovery tests). |
| `@types/node`, `@types/react`, `@types/react-dom` | `^22.13.0`, `^19.3.3`, `^19.3.0` | Official TypeScript declarations matching Node 22 and React 19. |
