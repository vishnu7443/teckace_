import type { ReactElement } from 'react';
import type { ParsedChallengeSpec } from '@/types/challengeEngine';
import type { QuestionType } from '@/types/domain';
import { ChoiceDetectiveChallengeRenderer } from './renderers/ChoiceDetectiveChallengeRenderer';
import { CodeCorrectionChallengeRenderer } from './renderers/CodeCorrectionChallengeRenderer';
import { FinalPasswordChallengeRenderer } from './renderers/FinalPasswordChallengeRenderer';
import { LongFormChallengeRenderer } from './renderers/LongFormChallengeRenderer';
import { NumericChallengeRenderer } from './renderers/NumericChallengeRenderer';
import { TextOutputChallengeRenderer } from './renderers/TextOutputChallengeRenderer';

export interface RendererRenderInput {
  spec: ParsedChallengeSpec;
  draft: unknown;
  onDraftChange: (nextDraft: unknown) => void;
  disabled: boolean;
  validationError: string | null;
}

export interface ChallengeRegistryEntry {
  kind: QuestionType;
  label: string;
  shortTag: string;
  createInitialDraft: (spec: ParsedChallengeSpec) => unknown;
  render: (input: RendererRenderInput) => ReactElement;
}

export const CHALLENGE_RENDERER_REGISTRY: Readonly<Record<QuestionType, ChallengeRegistryEntry>> = {
  numeric: {
    kind: 'numeric',
    label: 'Numeric Answer',
    shortTag: 'NUMERIC',
    createInitialDraft: () => '',
    render: (input) => (
      <NumericChallengeRenderer
        spec={input.spec as Extract<ParsedChallengeSpec, { kind: 'numeric' }>}
        draft={input.draft}
        onDraftChange={input.onDraftChange}
        disabled={input.disabled}
        validationError={input.validationError}
      />
    ),
  },
  text: {
    kind: 'text',
    label: 'Text Response',
    shortTag: 'TEXT',
    createInitialDraft: () => '',
    render: (input) => (
      <TextOutputChallengeRenderer
        spec={input.spec as Extract<ParsedChallengeSpec, { kind: 'text' | 'code_output' }>}
        draft={input.draft}
        onDraftChange={input.onDraftChange}
        disabled={input.disabled}
        validationError={input.validationError}
      />
    ),
  },
  code_output: {
    kind: 'code_output',
    label: 'Code Output',
    shortTag: 'CODE OUTPUT',
    createInitialDraft: () => '',
    render: (input) => (
      <TextOutputChallengeRenderer
        spec={input.spec as Extract<ParsedChallengeSpec, { kind: 'text' | 'code_output' }>}
        draft={input.draft}
        onDraftChange={input.onDraftChange}
        disabled={input.disabled}
        validationError={input.validationError}
      />
    ),
  },
  code_correction: {
    kind: 'code_correction',
    label: 'Code Correction',
    shortTag: 'CODE FIX',
    createInitialDraft: (spec) => {
      if (spec.kind === 'code_correction') {
        return spec.typedConfig.starterCode ?? '';
      }
      return '';
    },
    render: (input) => (
      <CodeCorrectionChallengeRenderer
        spec={input.spec as Extract<ParsedChallengeSpec, { kind: 'code_correction' }>}
        draft={input.draft}
        onDraftChange={input.onDraftChange}
        disabled={input.disabled}
        validationError={input.validationError}
      />
    ),
  },
  multiple_choice: {
    kind: 'multiple_choice',
    label: 'Multiple Choice',
    shortTag: 'SINGLE CHOICE',
    createInitialDraft: () => '',
    render: (input) => (
      <ChoiceDetectiveChallengeRenderer
        spec={
          input.spec as Extract<ParsedChallengeSpec, { kind: 'multiple_choice' | 'multi_select' }>
        }
        draft={input.draft}
        onDraftChange={input.onDraftChange}
        disabled={input.disabled}
        validationError={input.validationError}
      />
    ),
  },
  multi_select: {
    kind: 'multi_select',
    label: 'Cyber Detective / Multi-Select',
    shortTag: 'MULTI SELECT',
    createInitialDraft: () => [],
    render: (input) => (
      <ChoiceDetectiveChallengeRenderer
        spec={
          input.spec as Extract<ParsedChallengeSpec, { kind: 'multiple_choice' | 'multi_select' }>
        }
        draft={input.draft}
        onDraftChange={input.onDraftChange}
        disabled={input.disabled}
        validationError={input.validationError}
      />
    ),
  },
  long_form: {
    kind: 'long_form',
    label: 'Long-Form Engineering Response',
    shortTag: 'LONG FORM',
    createInitialDraft: () => '',
    render: (input) => (
      <LongFormChallengeRenderer
        spec={input.spec as Extract<ParsedChallengeSpec, { kind: 'long_form' }>}
        draft={input.draft}
        onDraftChange={input.onDraftChange}
        disabled={input.disabled}
        validationError={input.validationError}
      />
    ),
  },
  final_password: {
    kind: 'final_password',
    label: 'Password / Final Challenge',
    shortTag: 'FINAL GATE',
    createInitialDraft: () => '',
    render: (input) => (
      <FinalPasswordChallengeRenderer
        spec={input.spec as Extract<ParsedChallengeSpec, { kind: 'final_password' }>}
        draft={input.draft}
        onDraftChange={input.onDraftChange}
        disabled={input.disabled}
        validationError={input.validationError}
      />
    ),
  },
};

export function getRegisteredChallengeRenderer(
  questionType: string,
): ChallengeRegistryEntry | null {
  if (Object.hasOwn(CHALLENGE_RENDERER_REGISTRY, questionType)) {
    return CHALLENGE_RENDERER_REGISTRY[questionType as QuestionType];
  }
  return null;
}
