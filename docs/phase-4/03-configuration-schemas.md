# 03 — Dynamic Configuration Schemas

**Document ID:** `TEKACE-P4-03`  
**Phase:** Phase 4 — Dynamic Challenge Engine  
**Source:** `src/schemas/challengeEngine.ts`, `src/types/challengeEngine.ts`

---

## 1. Per-Type Public Configuration Schemas (Zod)

Challenge UI parameters are stored in `challenges.challenge_config` (`jsonb`) and validated runtime-strictly before rendering:

1. **`NumericConfigSchema`**: `{ allowDecimal, unitLabel?, placeholder?, minValue?, maxValue? }`; rejects `minValue > maxValue`.
2. **`TextOutputConfigSchema`**: `{ caseSensitive, trimWhitespace, multiline, placeholder?, maxLength }`; `code_output` additionally enforces non-empty `codeSnippet`.
3. **`CodeCorrectionConfigSchema`**: `{ starterCode?, expectedBehaviorHint?, preserveIndentation, maxLength }`; requires non-empty `codeSnippet`.
4. **`ChoiceScenarioConfigSchema` + `ChallengeOptionSchema`**: Requires at least 2 valid options (`id`, `label`, optional `description`, `sortOrder`) and optional `{ scenarioBrief, evidenceItems[], minSelections, maxSelections }`; rejects `maxSelections < minSelections`.
5. **`LongFormConfigSchema`**: `{ minChars, maxChars, rubricSummary? }`; rejects `minChars > maxChars`.
6. **`FinalPasswordConfigSchema`**: `{ dependencySummary?, requireCompletionNotice, placeholder?, minChars }`.

---

## 2. Database & Client Boundary Separation

- **`parseChallengeDefinition(raw)`**: Narrows an untrusted database payload into a discriminated `ParsedChallengeSpec` union (`kind: ...`), returning `{ ok: false, reason, rawType, rawTitle }` whenever required fields are invalid or unknown.
- **`validateChallengeDraft(spec, draft)`**: Validates participant form drafts on the client strictly for instant usability feedback and produces normalized RPC payloads (`{ value }`, `{ text }`, `{ output }`, `{ code }`, `{ optionId }`, `{ optionIds }`, `{ password }`).
- **RPC Response Validation**: `TeamLevelsResponseSchema`, `TeamLevelDetailResponseSchema`, `ValidateChallengeResponseResultSchema`, `UnlockHintResultSchema`, `AdminManageableEventsResponseSchema`, and `AdminBuilderWorkspaceSchema` validate every backend response via `.parse()`.
