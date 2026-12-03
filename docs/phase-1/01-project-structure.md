# 01 — Phase 1 Project Structure

**Document ID:** `TEKACE-P1-01`  
**Phase:** Phase 1 — Project Foundation & Engineering Setup  

---

## 1. Repository Layout

```text
D:\mac\teckace\
├── .env.example                 # Public frontend env template + backend secret boundary warning
├── .gitattributes               # Enforces LF line endings for SQL, TS, TSX, CSS, and Markdown
├── .gitignore                   # Excludes node_modules, dist, .env*, coverage, and Supabase temp state
├── .prettierignore              # Paths excluded from Prettier checks
├── .prettierrc                  # Deterministic formatting rules
├── eslint.config.js             # ESLint 10 flat config (strictTypeChecked + React Hooks + Prettier)
├── index.html                   # SPA HTML shell mounting #root
├── package.json                 # Minimal approved dependencies and verification scripts
├── tsconfig.json                # TypeScript solution project references
├── tsconfig.app.json            # Strict browser & test compilation settings (`@/*` alias)
├── tsconfig.node.json           # Strict Vite/ESLint Node tooling compilation settings
├── vite.config.ts               # Vite + React + Tailwind v4 + Vitest configuration
├── docs/
│   ├── phase-0/                 # Approved Phase 0 requirements & architecture blueprint (15 docs)
│   └── phase-1/                 # Phase 1 foundation & QA verification docs (7 docs)
├── src/
│   ├── main.tsx                 # Browser entry point mounting React StrictMode root
│   ├── vite-env.d.ts            # Vite client ambient types
│   ├── app/                     # Root application composition, router tree, and error boundary fallbacks
│   ├── components/              # Reusable UI primitives and feedback states (ErrorBoundary, Loading, Error, Badge)
│   ├── config/                  # Runtime Zod env validation and canonical route registry
│   ├── features/                # Feature-oriented route shells (public, auth, team, escape-room, admin, system)
│   ├── hooks/                   # Reusable presentation hooks (`useDocumentTitle`)
│   ├── layouts/                 # Responsive shell layouts (`AppShellLayout` and lazy `AdminShellLayout`)
│   ├── services/                # External integration boundaries (`supabase/client.ts`, `supabase/health.ts`)
│   ├── styles/                  # Tailwind CSS v4 entry and `@theme` design tokens
│   ├── types/                   # Strict TypeScript domain enums/interfaces and Phase 1 Database stub
│   └── utils/                   # Pure presentation helpers (`cn`, `formatEnvironmentLabel`)
└── tests/                       # Vitest + Testing Library unit and routing smoke suites
```

---

## 2. Directory Responsibility Rules

| Directory | Responsibility | Strict Boundary Constraint |
| :--- | :--- | :--- |
| `src/app/` | Application root, `QueryClientProvider`, router instantiation, lazy chunk definitions, route fallback UI. | Contains zero domain rules, API queries, or raw Supabase calls. |
| `src/config/` | Environment schema parsing (`env.ts`) and canonical route descriptors (`routes.ts`). | Never reads or bundles private `SERVICE_ROLE` or database credentials. |
| `src/services/supabase/` | Centralized browser client factory (`client.ts`) and boundary status inspector (`health.ts`). | Only layer allowed to import `@supabase/supabase-js`. Presentation components must never instantiate Supabase directly. |
| `src/features/*` | Feature-grouped pages and module components (`public`, `auth`, `team`, `escape-room`, `admin`, `system`). | In Phase 1, houses route boundary placeholders only—no auth, scoring, or database mutations. |
| `src/components/` | Pure presentational primitives (`Button`, `Card`) and accessible feedback components (`AppErrorBoundary`, `LoadingState`, `ErrorState`, `StatusBadge`). | Must remain domain-agnostic with no hardcoded event strings or data fetching. |
| `src/layouts/` | Outer responsive landmarks (`header`, `nav`, `main`, `footer`, skip-link) and lazy admin wrapper. | `AdminShellLayout` is intentionally omitted from `src/layouts/index.ts` so Vite isolates it into a lazy chunk. |
| `src/types/` | Explicit strict TypeScript types matching Phase 0 domain contracts (`domain.ts`) and `Database` boundary (`database.ts`). | Zero `any`; `database.ts` awaits Phase 2 `supabase gen types typescript` output. |
| `src/hooks/` & `src/utils/` | Reusable React hooks and stateless formatting utilities. | Presentation helpers only—never compute authoritative scores, ranks, or permissions. |
| `tests/` | Vitest + Testing Library specs verifying env validation, client boundary, error recovery, and all routes. | Tests real application configuration and router trees without mocking away failures. |
