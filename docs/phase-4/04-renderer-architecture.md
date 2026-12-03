# 04 — Modular Challenge Renderer Architecture

**Document ID:** `TEKACE-P4-04`  
**Phase:** Phase 4 — Dynamic Challenge Engine  
**Source:** `src/features/challenge-engine/`

---

## 1. Separation of Responsibilities

Rather than mixing form state, networking, and per-type UI logic inside one large switch statement, the challenge frontend separates five distinct layers:

1. **Configuration Parsing (`parseChallengeDefinition`)**: Validates challenge metadata and public config JSON before component dispatch.
2. **Renderer Registry (`CHALLENGE_RENDERER_REGISTRY`)**: Maps verified `kind` values to single-purpose UI components receiving uniform `ChallengeRendererProps`.
3. **Host Orchestration (`ChallengeHost.tsx`)**:
   - Mounts with `key={challenge.id}` so per-challenge draft state resets automatically on switch without cascading effects.
   - Tracks sticky `idempotencyKey` (`crypto.randomUUID()`) per pending submission so retries remain idempotent across transient network failures.
   - Displays attempt counters, cooldown status, event pause/closed lockouts, server verification feedback, and expandable hint panels.
4. **Client Usability Validation (`validateChallengeDraft`)**: Surfaces clear field-level `role="alert"` messages before network dispatch without ever claiming authoritative grading.
5. **Server Submission Boundary (`challengeService.ts`)**: Sends only user response payloads to `rpc_validate_challenge_response`.

---

## 2. Reusable Subcomponents & Accessibility

- **`CodeSnippetFrame.tsx`**: Dark-surface monospace block with line numbers, language pill, and non-blocking clipboard copy helper shared by `code_output`, `code_correction`, and optional `text` challenges.
- **No Keyboard Trap**: `CodeCorrectionChallengeRenderer.tsx` leaves `<kbd>Tab</kbd>` navigation intact across controls to comply with WCAG keyboard exit guidelines.
- **Preview Mode Support**: `ChallengeHost` supports `previewMode = true` for `AdminBuilderPage`, sharing 100% of parsing and rendering code without issuing submission RPCs.
