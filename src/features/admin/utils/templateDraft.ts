import {
  type BuiltInLogoKey,
  type EventFormatDefinition,
  parseVisualPuzzleConfig,
  type TemplateActivitySpec,
  type TemplateChallengeSpec,
  type TemplateLevelSpec,
  type VisualPuzzleSpec,
} from '@/config/eventFormatCatalog';
import {
  createDefaultSimulationForKind,
  parseSimulationConfig,
  sanitizeSimulationForDb,
} from '@/config/simulationSpecs';

export const BUILTIN_LOGO_CHOICES: ReadonlyArray<{ value: BuiltInLogoKey; label: string }> = [
  { value: 'docker', label: 'Docker (Container Whale)' },
  { value: 'python', label: 'Python (Dual Serpents)' },
  { value: 'postgres', label: 'PostgreSQL (Elephant)' },
  { value: 'linux', label: 'Linux / Tux Kernel' },
  { value: 'github', label: 'GitHub / Octo Code Host' },
  { value: 'kubernetes', label: 'Kubernetes / Orchestrator' },
  { value: 'react', label: 'React / UI Atomic Orbit' },
  { value: 'rust', label: 'Rust / Systems Gear' },
  { value: 'git', label: 'Git / Version Tree' },
  { value: 'terminal', label: 'Shell / CLI Prompt' },
];

const MAX_VISUAL_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB crisp logo / clue upload cap
const ALLOWED_IMAGE_EXT_REGEX = /\.(png|jpg|jpeg|webp)$/i;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PendingUploadEntry {
  file: File;
  previewUrl: string;
}

export interface EditableTemplateDraft {
  levels: Array<TemplateLevelSpec>;
  activities: Array<TemplateActivitySpec>;
  pendingUploads: Record<string, PendingUploadEntry>;
}

export function validateClientVisualImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_EXT_REGEX.test(file.name)) {
    return 'Only PNG, JPG/JPEG, or WebP raster images are permitted for visual logos and clues.';
  }
  if (file.size <= 0) {
    return 'Selected image file is empty.';
  }
  if (file.size > MAX_VISUAL_IMAGE_BYTES) {
    return 'Image exceeds the 5 MB quick-load limit. Please pick a smaller image.';
  }
  return null;
}

/**
 * Strips client-only `blob:` object URLs before persisting to PostgreSQL, preserving
 * verified `assetFileId`, SVG `logoKey`, and Connection tiles cleanly.
 */
export function sanitizeVisualPuzzleForDb(
  visual: VisualPuzzleSpec | null | undefined,
): Record<string, unknown> | undefined {
  if (!visual) {
    return undefined;
  }

  const sanitized: Record<string, unknown> = { kind: visual.kind };
  if (visual.title?.trim()) sanitized.title = visual.title.trim();
  if (visual.subtitle?.trim()) sanitized.subtitle = visual.subtitle.trim();
  if (visual.caption?.trim()) sanitized.caption = visual.caption.trim();
  if (visual.logoKey) sanitized.logoKey = visual.logoKey;
  if (visual.assetFileId && UUID_REGEX.test(visual.assetFileId.trim())) {
    sanitized.assetFileId = visual.assetFileId.trim();
  }
  if (visual.imageUrl?.startsWith('/api/storage/asset/')) {
    sanitized.imageUrl = visual.imageUrl;
  }
  if (visual.alt?.trim()) sanitized.alt = visual.alt.trim();
  if (visual.clueCode?.trim()) sanitized.clueCode = visual.clueCode.trim();
  if (visual.tiles && visual.tiles.length > 0) {
    const cleanTiles = visual.tiles
      .map((tile) => {
        const nextTile: Record<string, unknown> = {
          label: tile.label.trim(),
        };
        if (tile.badge?.trim()) nextTile.badge = tile.badge.trim();
        if (tile.assetFileId && UUID_REGEX.test(tile.assetFileId.trim())) {
          nextTile.assetFileId = tile.assetFileId.trim();
        }
        if (tile.imageUrl?.startsWith('/api/storage/asset/')) {
          nextTile.imageUrl = tile.imageUrl;
        }
        return nextTile;
      })
      .filter((t) => {
        const hasLabel = typeof t.label === 'string' && t.label.length > 0;
        const hasAsset = typeof t.assetFileId === 'string' && t.assetFileId.length > 0;
        return hasLabel || hasAsset;
      });
    if (cleanTiles.length > 0) {
      sanitized.tiles = cleanTiles;
    }
  }
  return sanitized;
}

export function buildInitialTemplateDraft(spec: EventFormatDefinition): EditableTemplateDraft {
  return {
    levels: structuredClone(spec.starterLevels),
    activities: structuredClone(spec.starterActivities),
    pendingUploads: {},
  };
}

export function revokeDraftPreviewUrls(draft: EditableTemplateDraft): void {
  for (const entry of Object.values(draft.pendingUploads)) {
    if (entry.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(entry.previewUrl);
    }
  }
}

export function createEmptyRoundForFormat(
  spec: EventFormatDefinition,
  roundNumber: number,
): TemplateChallengeSpec {
  const numStr = String(roundNumber);
  switch (spec.type) {
    case 'guess_the_logo':
      return {
        title: `Logo #${numStr} · Custom Tech Brand`,
        instructions: 'Inspect the logo and enter the software, tool, or IT company name.',
        promptMarkdown: 'Identify the software or technology represented by this logo.',
        questionType: 'text',
        evaluationMode: 'auto',
        difficulty: 'standard',
        maxPoints: 100,
        questionConfig: {
          placeholder: 'Type logo name...',
          visualPuzzle: {
            kind: 'logo_badge',
            logoKey: 'kubernetes',
            title: `Identify Tech Logo #${numStr}`,
            caption: 'Upload your custom logo image or choose a built-in tech icon.',
          } satisfies VisualPuzzleSpec,
          simulation: createDefaultSimulationForKind('logo_spotlight'),
        },
        answerConfig: {
          acceptedAnswers: ['Kubernetes', 'K8s'],
          trimWhitespace: true,
          caseSensitive: false,
        },
      };
    case 'connection_game':
      return {
        title: `Connection #${numStr} · Common Concept`,
        instructions: 'Study the four word or picture clues and enter the common CSE link.',
        promptMarkdown: 'What single technical concept connects all four clues below?',
        questionType: 'text',
        evaluationMode: 'auto',
        difficulty: 'standard',
        maxPoints: 100,
        questionConfig: {
          placeholder: 'Enter common connection...',
          visualPuzzle: {
            kind: 'connection_tiles',
            title: `Connection Puzzle #${numStr}`,
            subtitle: 'Identify the shared concept behind these words or pictures',
            tiles: [
              { badge: 'Clue 1', label: 'Cue A' },
              { badge: 'Clue 2', label: 'Cue B' },
              { badge: 'Clue 3', label: 'Cue C' },
              { badge: 'Clue 4', label: 'Cue D' },
            ],
          } satisfies VisualPuzzleSpec,
          simulation: createDefaultSimulationForKind('connection_board'),
        },
        answerConfig: {
          acceptedAnswers: ['Binary Search'],
          trimWhitespace: true,
          caseSensitive: false,
        },
      };
    case 'minute_to_win_it':
      return {
        title: `Sprint #${numStr} · 60s Challenge`,
        instructions: 'Reorder blocks or submit within 60 seconds for automatic scoring.',
        promptMarkdown: 'Solve this 60-second CSE challenge before the timer hits zero.',
        questionType: 'text',
        evaluationMode: 'auto',
        difficulty: 'standard',
        maxPoints: 100,
        timeLimitSeconds: 60,
        questionConfig: {
          placeholder: 'Step A -> Step B -> Step C',
          simulation: createDefaultSimulationForKind('minute_sprint_arrange'),
        },
        answerConfig: {
          acceptedAnswers: ['Step A -> Step B -> Step C'],
          trimWhitespace: true,
          caseSensitive: false,
        },
      };
    case 'mystery_box':
      return {
        title: `Mystery Box #${numStr} · Hidden Accessory`,
        instructions: 'Feel the hardware component inside the box and list what it is.',
        promptMarkdown: 'Enter the exact computer accessory name(s) detected by touch.',
        questionType: 'text',
        evaluationMode: 'auto',
        difficulty: 'standard',
        maxPoints: 100,
        questionConfig: {
          placeholder: 'e.g. Ethernet RJ45 Connector',
          visualPuzzle: {
            kind: 'mystery_box',
            title: `Mystery Box #${numStr}`,
            subtitle: 'Tactile hardware challenge',
            clueCode: 'BLINDFOLD INSPECTION ACTIVE',
          } satisfies VisualPuzzleSpec,
          simulation: createDefaultSimulationForKind('mystery_box_tactile'),
        },
        answerConfig: {
          requiredKeywords: ['ethernet', 'rj45'],
          trimWhitespace: true,
          caseSensitive: false,
        },
      };
    case 'treasure_hunt':
      return {
        title: `Clue #${numStr} · Campus Checkpoint`,
        instructions: 'Find the campus checkpoint and submit the verification passphrase.',
        promptMarkdown: 'Decode the tech riddle and enter the checkpoint token found there.',
        questionType: 'text',
        evaluationMode: 'auto',
        difficulty: 'standard',
        maxPoints: 100,
        questionConfig: {
          placeholder: 'Enter checkpoint code...',
          visualPuzzle: {
            kind: 'riddle_clue',
            title: `Treasure Clue #${numStr}`,
            subtitle: 'Checkpoint Unlock Key',
            clueCode: `STAGE-${numStr}-CIPHER`,
          } satisfies VisualPuzzleSpec,
          simulation: createDefaultSimulationForKind('treasure_route_map'),
        },
        answerConfig: {
          acceptedAnswers: [`CHECKPOINT-${numStr}`],
          trimWhitespace: true,
          caseSensitive: false,
        },
      };
    case 'dumb_charades':
      return {
        title: `Charades Card #${numStr} · Act & Guess`,
        instructions: 'Team actor mimes without speaking; teammates submit the guessed tech term.',
        promptMarkdown: 'Enter the exact CSE term or technology being acted out in this round.',
        questionType: 'text',
        evaluationMode: 'auto',
        difficulty: 'standard',
        maxPoints: 100,
        timeLimitSeconds: 90,
        questionConfig: {
          placeholder: 'Enter guessed term...',
          visualPuzzle: {
            kind: 'charades_prompt',
            title: `Charades Round #${numStr}`,
            subtitle: 'Silent mime · No speaking allowed',
            clueCode: 'JUDGE / ACTOR CARD ACTIVE',
          } satisfies VisualPuzzleSpec,
          simulation: createDefaultSimulationForKind('charades_stage'),
        },
        answerConfig: {
          acceptedAnswers: ['Deadlock'],
          trimWhitespace: true,
          caseSensitive: false,
        },
      };
    default:
      return {
        title: `Challenge #${numStr}`,
        instructions: 'Submit the verified answer to advance.',
        promptMarkdown: 'Solve the technical challenge and submit your exact answer.',
        questionType: 'text',
        evaluationMode: 'auto',
        difficulty: 'standard',
        maxPoints: 100,
        questionConfig: { placeholder: 'Enter answer...' },
        answerConfig: {
          acceptedAnswers: ['Verified'],
          trimWhitespace: true,
          caseSensitive: false,
        },
      };
  }
}

export async function materializeTemplateWithUploads(
  draft: EditableTemplateDraft,
  eventId: string,
  uploadFileFn: (params: {
    bucketKind: 'event_task_assets';
    eventId: string;
    file: File;
  }) => Promise<{ id: string }>,
): Promise<{
  levels: Array<Record<string, unknown>>;
  activities: Array<Record<string, unknown>>;
  uploadedCount: number;
}> {
  const uploadedIds = new Map<string, string>();
  const entries = Object.entries(draft.pendingUploads);

  for (const [key, entry] of entries) {
    const uploaded = await uploadFileFn({
      bucketKind: 'event_task_assets',
      eventId,
      file: entry.file,
    });
    uploadedIds.set(key, uploaded.id);
  }

  const levels: Array<Record<string, unknown>> = draft.levels.map((lvl, lvlIdx) => {
    const challenges: Array<Record<string, unknown>> = lvl.challenges.map((chg, chgIdx) => {
      const qConfig: Record<string, unknown> = { ...(chg.questionConfig ?? {}) };
      const existingVisual = parseVisualPuzzleConfig(qConfig);
      const mainAssetId = uploadedIds.get(`challenge:${String(lvlIdx)}:${String(chgIdx)}`);

      if (existingVisual || mainAssetId) {
        const nextVisual: VisualPuzzleSpec = existingVisual
          ? {
              ...existingVisual,
              tiles: existingVisual.tiles?.map((tile, tileIdx) => {
                const tileAssetId = uploadedIds.get(
                  `tile:${String(lvlIdx)}:${String(chgIdx)}:${String(tileIdx)}`,
                );
                return tileAssetId
                  ? { ...tile, assetFileId: tileAssetId, imageUrl: undefined }
                  : tile;
              }),
            }
          : {
              kind: 'logo_badge',
              title: chg.title,
            };

        if (mainAssetId) {
          nextVisual.assetFileId = mainAssetId;
          delete nextVisual.imageUrl;
        }
        const cleaned = sanitizeVisualPuzzleForDb(nextVisual);
        if (cleaned) {
          qConfig.visualPuzzle = cleaned;
        } else {
          delete qConfig.visualPuzzle;
        }
      }

      const cleanedSim = sanitizeSimulationForDb(parseSimulationConfig(qConfig));
      if (cleanedSim) {
        qConfig.simulation = cleanedSim;
      } else {
        delete qConfig.simulation;
      }

      return {
        ...chg,
        questionConfig: qConfig,
      };
    });

    return {
      ...lvl,
      challenges,
    };
  });

  const activities: Array<Record<string, unknown>> = draft.activities.map((act, actIdx) => {
    const subConfig: Record<string, unknown> = { ...act.submissionConfig };
    const existingVisual = parseVisualPuzzleConfig(subConfig);
    const actAssetId = uploadedIds.get(`activity:${String(actIdx)}`);

    if (existingVisual || actAssetId) {
      const nextVisual: VisualPuzzleSpec = existingVisual ?? {
        kind: 'logo_badge',
        title: `${act.title} · Organizer Reference Asset`,
        caption: 'Reference template / briefing visual attached by organizer.',
      };
      if (actAssetId) {
        nextVisual.assetFileId = actAssetId;
        delete nextVisual.imageUrl;
      }
      const cleaned = sanitizeVisualPuzzleForDb(nextVisual);
      if (cleaned) {
        subConfig.visualPuzzle = cleaned;
      }
    }

    return {
      ...act,
      submissionConfig: subConfig,
    };
  });

  return {
    levels,
    activities,
    uploadedCount: uploadedIds.size,
  };
}
