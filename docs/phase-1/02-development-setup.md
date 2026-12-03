# 02 — Development Setup Guide

**Document ID:** `TEKACE-P1-02`  
**Phase:** Phase 1 — Project Foundation & Engineering Setup  

---

## 1. Workstation Prerequisites

| Tool | Required Baseline | Observed Local Version | Notes |
| :--- | :--- | :--- | :--- |
| **Node.js** | `^20.19.0 \|\| ^22.12.0 \|\| >=24.0.0` | `v22.14.0` | Required by Vite 8, ESLint 10, and `jsdom@~28.1.0`. |
| **npm** | `>=10.x` | `11.11.0` | Standard package manager for this repository (`package-lock.json`). |
| **Git** | `>=2.30` | `2.49.0.windows.1` | Repository initialized on `main` with LF normalization via `.gitattributes`. |
| **Docker Desktop / Supabase CLI** | Optional in Phase 1; **Required in Phase 2+** | Docker CLI `29.8.0` (daemon stopped) | Not required for Phase 1 frontend foundation; required before Phase 2 local database migrations (`supabase start`). |

---

## 2. First-Time Local Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Create local public environment file** (when connecting to a Supabase project in Phase 2+):
   ```bash
   cp .env.example .env.local
   ```
   Populate `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` with your local or staging Supabase project's **public anon** values. Never commit `.env.local`.
3. **Start the Vite development server**:
   ```bash
   npm run dev
   ```
   The Phase 1 shell runs cleanly even before `.env.local` is populated, rendering a non-blocking boundary status notice (`Awaiting .env.local`) on the overview page and header badge.

---

## 3. Available npm Scripts

| Script | Underlying Command | Purpose |
| :--- | :--- | :--- |
| `npm run dev` | `vite` | Starts HMR development server. |
| `npm run typecheck` | `tsc --noEmit -p tsconfig.app.json && tsc --noEmit -p tsconfig.node.json` | Verifies strict TypeScript compilation across app, tests, and tooling configs. |
| `npm run lint` | `eslint .` | Runs ESLint 10 (`strictTypeChecked`, `stylisticTypeChecked`, React Hooks, React Refresh, Prettier compat). |
| `npm run format` | `prettier --write .` | Formats repository source files per `.prettierrc`. |
| `npm run format:check` | `prettier --check .` | Verifies formatting without modifying files (CI gate). |
| `npm test` | `vitest run` | Executes all unit and routing smoke tests in `jsdom`. |
| `npm run test:watch` | `vitest` | Runs Vitest in interactive watch mode. |
| `npm run build` | `npm run typecheck && vite build` | Enforces strict typechecking before producing the production `dist/` bundle. |
| `npm run preview` | `vite preview` | Serves the compiled production `dist/` bundle locally for smoke verification. |
