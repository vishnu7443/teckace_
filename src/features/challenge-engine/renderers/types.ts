import type { ParsedChallengeSpec } from '@/types/challengeEngine';

export interface ChallengeRendererProps<TSpec extends ParsedChallengeSpec = ParsedChallengeSpec> {
  spec: TSpec;
  draft: unknown;
  onDraftChange: (nextDraft: unknown) => void;
  disabled: boolean;
  validationError: string | null;
}
