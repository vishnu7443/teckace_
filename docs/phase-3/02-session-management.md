# 02 — Session Management & Lifecycle

**Document ID:** `TEKACE-P3-02`  
**Phase:** Phase 3 — Team Identity & Authentication Portal  

---

## 1. Single-Listener Session State (`AuthProvider`)

Session state lives centrally in `src/features/auth/AuthContext.tsx` (with types and hook separated into `src/features/auth/authContextStore.ts` to keep Vite Fast Refresh clean).

### Lifecycle States (`AuthLifecycleStatus`)
1. `'initializing'`: Active on mount when Supabase configuration is valid while `restoreValidatedSession()` runs. Protected routes display `LoadingState` and never flash protected views prematurely.
2. `'authenticated'`: Active session and GoTrue-verified `user` exist.
3. `'unauthenticated'`: No active session (guest, signed out, expired, or disabled).

---

## 2. Session Restoration, Expiry & Cache Isolation Guarantees

- **Single Mount Listener**: `useEffect` uses `AbortController` and `currentUserIdRef` (`[boundaryConfigured, queryClient]` deps only), guaranteeing **exactly one** `onAuthStateChange` subscription per application mount and clean `.unsubscribe()` on unmount.
- **Page Refresh Restoration**: On refresh of `/team/dashboard` or `/team/submissions`, `restoreValidatedSession()` calls `getSession()` followed by `getUser()`. Valid sessions restore `'authenticated'` state immediately; revoked or banned accounts fail `getUser()`, purge local session state, and redirect cleanly to `/team/login`.
- **Mid-Session Token Expiry / Remote Revocation**: When `onAuthStateChange` emits `SIGNED_OUT` with `session === null` while `currentUserIdRef.current !== null` (and not triggered by user `signOut()`), `AuthProvider` clears `queryClient.clear()`, drops user/session state, sets `notice = 'expired'`, and `RequireTeamAuth` redirects to `/team/login`.
- **Cross-User Stale Cache Prevention**: Both `signIn`, `signOut`, and user ID transitions execute `queryClient.clear()`, ensuring cached dashboard or submission data from Account A can never appear to Account B.
