import type { ImportedQuestionDraft } from './importParser.ts';

export interface AiDraftResult {
  configured: boolean;
  provider: 'gemini' | 'offline-template';
  needsAnswerVerification: true;
  notice: string;
  drafts: Array<ImportedQuestionDraft>;
}

export function getAiDraftStatus(): { configured: boolean; provider: string } {
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  return {
    configured: hasGemini,
    provider: hasGemini ? 'gemini' : 'unconfigured',
  };
}

export async function generateOptionalAiDrafts(
  topic: string,
  count: number,
  sourceExcerpt: string,
): Promise<AiDraftResult> {
  const safeCount = Math.max(1, Math.min(10, Math.floor(count)));
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (apiKey) {
    try {
      const prompt = [
        `Generate ${String(safeCount)} university technical competition draft questions on topic: "${topic}".`,
        sourceExcerpt ? `Reference excerpt:\n${sourceExcerpt.slice(0, 2000)}` : '',
        'Return ONLY valid JSON array of objects with keys: title, questionType (numeric|text|multiple_choice|code_output|long_form), promptMarkdown, instructions, options (string[] or null), suggestedAnswer, maxPoints.',
      ]
        .filter(Boolean)
        .join('\n\n');

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
          }),
        },
      );

      if (response.ok) {
        const body = (await response.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const rawText = body.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        const jsonMatch = /\[[\s\S]*\]/.exec(rawText);
        if (jsonMatch) {
          const items = JSON.parse(jsonMatch[0]) as Array<Record<string, unknown>>;
          const drafts: Array<ImportedQuestionDraft> = items.map((item, idx) => ({
            title:
              typeof item.title === 'string' && item.title.trim()
                ? item.title.trim()
                : `${topic} Draft ${String(idx + 1)}`,
            questionType: 'text',
            promptMarkdown:
              typeof item.promptMarkdown === 'string'
                ? item.promptMarkdown
                : `Draft prompt ${String(idx + 1)}`,
            instructions:
              typeof item.instructions === 'string'
                ? item.instructions
                : 'AI-generated draft — review before publishing.',
            optionsJson: null,
            validationConfig: {
              acceptedAnswers: [
                typeof item.suggestedAnswer === 'string' ? item.suggestedAnswer : '',
              ],
              caseSensitive: false,
              trimWhitespace: true,
            },
            maxPoints: typeof item.maxPoints === 'number' ? item.maxPoints : 100,
            difficulty: 'standard',
            warnings: ['AI-generated draft — organizer MUST verify accuracy before publishing.'],
          }));

          return {
            configured: true,
            provider: 'gemini',
            needsAnswerVerification: true,
            notice:
              'Generated unverified AI question drafts. All suggested answers MUST be manually checked and confirmed before saving or publishing.',
            drafts,
          };
        }
      }
    } catch {
      // Fall through cleanly to honest offline starter template
    }
  }

  // Deterministic offline template when no external AI provider key is configured
  const drafts: Array<ImportedQuestionDraft> = Array.from({ length: safeCount }, (_v, idx) => ({
    title: `${topic || 'Technical Activity'} — Draft Task ${String(idx + 1)}`,
    questionType: idx === safeCount - 1 ? 'long_form' : 'text',
    promptMarkdown: sourceExcerpt
      ? `Based on reference brief ("${sourceExcerpt.slice(0, 120)}..."), solve part ${String(idx + 1)}.`
      : `Draft problem statement for ${topic || 'competition module'} (item ${String(idx + 1)}).`,
    instructions: 'Replace draft prompt and enter verified answer criteria before publishing.',
    optionsJson: null,
    validationConfig: {},
    maxPoints: 100,
    difficulty: 'standard',
    warnings: [
      'Offline template draft — answer key empty and unverified. Complete manually before publishing.',
    ],
  }));

  return {
    configured: false,
    provider: 'offline-template',
    needsAnswerVerification: true,
    notice:
      'External AI drafting key (GEMINI_API_KEY) is not configured on the server; generated deterministic starter templates for manual editing.',
    drafts,
  };
}
