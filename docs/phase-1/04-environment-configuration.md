# 04 — Environment Configuration & Secret Boundaries

**Document ID:** `TEKACE-P1-04`  
**Phase:** Phase 1 — Project Foundation & Engineering Setup  

---

## 1. Environment Separation Policy

Vite exposes **every** variable prefixed with `VITE_` into static client-side JavaScript bundles during `vite build`. Therefore:

1. **Public Frontend Variables (`VITE_*`)**: Limited strictly to public project identifiers safe for browser delivery under PostgreSQL RLS.
2. **Backend / CI Secrets (No `VITE_` Prefix)**: `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_DB_URL` are strictly restricted to Edge Function secrets (`supabase secrets set`) and CI/CD migration runners.
3. **Git Exclusion**: `.gitignore` blocks `.env`, `.env.local`, `.env.*.local`, and `*.local` while allowing `.env.example`.

---

## 2. Variable Contract (`.env.example`)

| Variable | Scope | Required | Validation Rule (`src/config/env.ts`) |
| :--- | :--- | :--- | :--- |
| `VITE_APP_ENV` | Public Frontend | Optional (defaults `'development'`) | Enum: `'development' \| 'staging' \| 'production'` |
| `VITE_APP_NAME` | Public Frontend | Optional (defaults `'TEKACE Event Engine'`) | Non-empty trimmed string (`1..80` chars) |
| `VITE_SUPABASE_URL` | Public Frontend | Yes (for Supabase calls) | Valid URL starting with `http://` or `https://` |
| `VITE_SUPABASE_ANON_KEY` | Public Frontend | Yes (for Supabase calls) | Non-empty trimmed string (`>= 20` chars), rejects `.env.example` placeholder |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge Functions / CI ONLY | Phase 2+ Server | **NEVER** prefixed with `VITE_`; explicitly rejected if present in `VITE_*` |
| `SUPABASE_DB_URL` | CI Migrations ONLY | Phase 2+ CI | **NEVER** prefixed with `VITE_`; explicitly rejected if present in `VITE_*` |

---

## 3. Runtime Validation & Secret-Leak Guard (`src/config/env.ts`)

`parseEnv(rawEnv)` enforces two protections before returning typed configuration:

1. **Secret Pattern Blocking**: Scans all `VITE_*` keys against `/SERVICE_ROLE/i`, `/DB_URL/i`, and `/SECRET/i`. If any matching key has a non-empty string value, `parseEnv` returns `{ ok: false, issues }` immediately—preventing accidental developer misconfiguration from silently accepting exposed service-role keys.
2. **Zod Schema Validation**: Validates URL syntax, protocol (`http://` or `https://`), anon key length/non-placeholder value, and environment enum.

### Local vs Hosted Usage
- **Local Supabase (Phase 2+)**: Set `VITE_SUPABASE_URL=http://127.0.0.1:54321` and `VITE_SUPABASE_ANON_KEY=<local anon key from supabase status>` inside `.env.local`.
- **Hosted Supabase (Staging/Production)**: Configure `VITE_SUPABASE_URL=https://<project-ref>.supabase.co` and `VITE_SUPABASE_ANON_KEY=<project anon key>` in the static host environment (e.g., Vercel / Cloudflare Pages) without checking `.env` files into Git.
