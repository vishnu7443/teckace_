# 01 — Authentication Implementation

**Document ID:** `TEKACE-P3-01`  
**Phase:** Phase 3 — Team Identity & Authentication Portal  

---

## 1. Authentication Stack & Design Rules

Authentication integrates exclusively with **Supabase Auth** (`@supabase/supabase-js`) configured with PKCE flow (`flowType: 'pkce'`, `persistSession: true`, `autoRefreshToken: true`) in `src/services/supabase/client.ts`.

- **No Custom Password Hashing or Token Storage**: Passwords are submitted solely to `supabase.auth.signInWithPassword` and never stored, cached, or logged on the client. Tokens are managed strictly by Supabase Auth's internal session manager rather than custom `localStorage` keys.
- **No Service-Role Exposure**: Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are validated and consumed by browser code (`src/config/env.ts`).

---

## 2. Implemented Authentication Services (`src/services/auth/authService.ts`)

| Function | Responsibility | Error & Security Handling |
| :--- | :--- | :--- |
| `signInWithEmailPassword(email, password)` | Authenticates via Supabase Auth `signInWithPassword` using trimmed email. | Rejects invalid credentials, unconfirmed email, disabled/banned accounts, or network failures via `normalizeAuthError()`. |
| `signOutCurrentUser()` | Executes `supabase.auth.signOut()` to terminate session and clear local auth tokens. | Always resets local state and clears React Query cache even if offline. |
| `restoreValidatedSession()` | Reads cached session via `getSession()`, then validates live user status via `getUser()`. | If `getUser()` fails (expired/revoked JWT or disabled account), forces `signOut({ scope: 'local' })` and surfaces `'expired'` or `'disabled'` notice. |
| `subscribeToAuthStateChanges(handler)` | Registers Supabase `onAuthStateChange` callback and returns its unsubscribe cleanup function. | Consumed in a single mount-scoped `useEffect` inside `AuthProvider`. |
| `normalizeAuthError(error)` | Maps GoTrue/config errors to typed `AuthServiceError` codes (`INVALID_CREDENTIALS`, `ACCOUNT_DISABLED`, `EMAIL_UNCONFIRMED`, `SESSION_EXPIRED`, `CONFIG_ERROR`, `NETWORK_ERROR`, `UNKNOWN_ERROR`). | Prevents raw backend stack or internal metadata leaks in UI alerts. |

---

## 3. Team Login UI (`src/features/team/pages/TeamLoginPage.tsx`)

- Served on `/team/login` (and `/auth/login`).
- Client-side Zod validation (`TeamLoginFormSchema` using `z.email()` and required password) provides accessible inline error feedback (`aria-invalid`, `aria-describedby`) before submission.
- Includes show/hide password toggle, disabled submit state while authenticating or when `.env.local` is unconfigured, and clear banners for session expiry, account suspension, or sign-out notices.
