# 02 — Challenge Type Registry

**Document ID:** `TEKACE-P4-02`  
**Phase:** Phase 4 — Dynamic Challenge Engine  
**Source:** `src/features/challenge-engine/registry.tsx`

---

## 1. Registered Challenge Types

Every challenge type accepted by the database enum `public.question_type` maps deterministically in `CHALLENGE_RENDERER_REGISTRY` to its metadata, initial draft builder, and isolated UI renderer:

| `question_type` | Category / Label | UI Renderer Component | Server Validation Strategy |
| :--- | :--- | :--- | :--- |
| `numeric` | Numeric Answer | `NumericChallengeRenderer.tsx` | Parses numeric input and verifies `ABS(submitted - expected) <= tolerance`. |
| `text` | Text Response | `TextOutputChallengeRenderer.tsx` | Normalizes trim/case/whitespace rules via `fn_normalize_text_for_compare` against `expected` or `acceptedAnswers`. |
| `code_output` | Code Output | `TextOutputChallengeRenderer.tsx` | Displays `CodeSnippetFrame` and normalizes predicted output against `expected` or `acceptedAnswers`. |
| `code_correction` | Code Correction | `CodeCorrectionChallengeRenderer.tsx` | Shows broken snippet + monospace editor; supports `auto`, `hybrid`, or `manual` verification against `expectedCode` / `acceptedCodes`. |
| `multiple_choice` | Multiple Choice | `ChoiceDetectiveChallengeRenderer.tsx` | Renders accessible `radiogroup` from `optionsJson` sorted by `sortOrder`; verifies `correctOptionId`. |
| `multi_select` | Cyber Detective / Multi-Select | `ChoiceDetectiveChallengeRenderer.tsx` | Renders scenario brief, evidence grid, and `checkbox` group; verifies distinct selected set equals `correctOptionIds`. |
| `long_form` | Long-Form Engineering Response | `LongFormChallengeRenderer.tsx` | Retains `sessionStorage` drafts cleanly; enforces char limits and queues `pending_manual` for organizer grading. |
| `final_password` | Password / Final Challenge | `FinalPasswordChallengeRenderer.tsx` | Verifies server-configured prerequisite levels/challenges first, then validates passphrase against `expectedHash` (`pgcrypto` `crypt`) or `expectedPassword`. |

---

## 2. Safe Unknown Type Handling

- `getRegisteredChallengeRenderer(questionType)` checks own property ownership against `CHALLENGE_RENDERER_REGISTRY` (rejecting arbitrary or prototype-inherited keys).
- Unknown `questionType` strings or invalid configurations fail parsing cleanly in `parseChallengeDefinition()` and render `UnsupportedChallengeRenderer.tsx` instead of crashing the level workspace.
