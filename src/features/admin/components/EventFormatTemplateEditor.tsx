import { ChevronDown, ChevronUp, ImagePlus, Plus, Trash2 } from 'lucide-react';
import { type Dispatch, type SetStateAction, useState } from 'react';
import { Button } from '@/components/ui/Button';
import {
  type EventFormatDefinition,
  parseVisualPuzzleConfig,
  type TemplateActivitySpec,
  type TemplateChallengeSpec,
  type VisualPuzzleSpec,
} from '@/config/eventFormatCatalog';
import {
  createEmptyRoundForFormat,
  type EditableTemplateDraft,
  validateClientVisualImageFile,
} from '@/features/admin/utils/templateDraft';
import { parseSimulationConfig } from '@/config/simulationSpecs';
import { SimulationEditorSection } from './SimulationEditorSection';
import { VisualPuzzleEditorSection } from './VisualPuzzleEditorSection';

export interface EventFormatTemplateEditorProps {
  formatSpec: EventFormatDefinition;
  draft: EditableTemplateDraft;
  onChange: Dispatch<SetStateAction<EditableTemplateDraft>>;
}

function getAcceptedTextFromAnswerConfig(cfg: Record<string, unknown>): string {
  if (Array.isArray(cfg.acceptedAnswers)) {
    return cfg.acceptedAnswers.map(String).join(', ');
  }
  if (Array.isArray(cfg.requiredKeywords)) {
    return cfg.requiredKeywords.map(String).join(', ');
  }
  if (typeof cfg.expected === 'string' || typeof cfg.expected === 'number') {
    return String(cfg.expected);
  }
  if (typeof cfg.expectedCode === 'string') {
    return cfg.expectedCode;
  }
  if (typeof cfg.expectedPassword === 'string') {
    return cfg.expectedPassword;
  }
  return '';
}

export function EventFormatTemplateEditor({
  formatSpec,
  draft,
  onChange,
}: EventFormatTemplateEditorProps) {
  const [expanded, setExpanded] = useState(
    formatSpec.type === 'guess_the_logo' ||
      formatSpec.type === 'connection_game' ||
      formatSpec.type === 'meme_creation' ||
      formatSpec.type === 'ad_making',
  );
  const [uploadError, setUploadError] = useState<string | null>(null);

  const totalChallenges = draft.levels.reduce((acc, lvl) => acc + lvl.challenges.length, 0);
  const totalUploads = Object.keys(draft.pendingUploads).length;

  const updateChallenge = (
    lvlIdx: number,
    chgIdx: number,
    updater: (prev: TemplateChallengeSpec) => TemplateChallengeSpec,
  ): void => {
    onChange((prevDraft) => ({
      ...prevDraft,
      levels: prevDraft.levels.map((lvl, lIdx) =>
        lIdx === lvlIdx
          ? {
              ...lvl,
              challenges: lvl.challenges.map((chg, cIdx) => (cIdx === chgIdx ? updater(chg) : chg)),
            }
          : lvl,
      ),
    }));
  };

  const updateActivity = (
    actIdx: number,
    updater: (prev: TemplateActivitySpec) => TemplateActivitySpec,
  ): void => {
    onChange((prevDraft) => ({
      ...prevDraft,
      activities: prevDraft.activities.map((act, idx) => (idx === actIdx ? updater(act) : act)),
    }));
  };

  const setQueuedFile = (
    key: string,
    file: File | null,
    applyPreview: (previewUrl: string | undefined) => void,
  ): void => {
    const prevEntry = draft.pendingUploads[key];
    if (prevEntry?.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(prevEntry.previewUrl);
    }
    if (!file) {
      onChange((prevDraft) => ({
        ...prevDraft,
        pendingUploads: Object.fromEntries(
          Object.entries(prevDraft.pendingUploads).filter(([k]) => k !== key),
        ),
      }));
      applyPreview(undefined);
      return;
    }
    const err = validateClientVisualImageFile(file);
    if (err) {
      setUploadError(err);
      return;
    }
    setUploadError(null);
    const previewUrl =
      typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : 'blob:pending-upload';
    onChange((prevDraft) => ({
      ...prevDraft,
      pendingUploads: {
        ...prevDraft.pendingUploads,
        [key]: { file, previewUrl },
      },
    }));
    applyPreview(previewUrl);
  };

  if (totalChallenges === 0 && draft.activities.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3 rounded-xl border border-brand-500/30 bg-surface-950/60 p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-semibold text-ink-50">
            Customize Rounds, Auto-Eval Keys &amp; Upload Logos / Media
          </p>
          <p className="text-[11px] text-ink-400">
            {String(totalChallenges)} challenge round(s) · {String(draft.activities.length)}{' '}
            activity task(s)
            {totalUploads > 0 ? ` · ${String(totalUploads)} image(s) queued for upload` : ''}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => {
            setExpanded((prev) => !prev);
          }}
        >
          {expanded ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              Hide Round Editor
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              Customize Rounds &amp; Upload Media
            </>
          )}
        </Button>
      </div>

      {uploadError ? (
        <p
          role="alert"
          className="rounded border border-status-danger/40 bg-status-danger/10 p-2 text-status-danger"
        >
          {uploadError}
        </p>
      ) : null}

      {expanded ? (
        <div className="space-y-4 border-t border-surface-800 pt-3">
          {draft.levels.map((lvl, lvlIdx) => (
            <div key={lvl.code} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-brand-500">
                  Stage {String(lvlIdx + 1)}: {lvl.title}
                </p>
                {lvlIdx === 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const added = createEmptyRoundForFormat(
                        formatSpec,
                        lvl.challenges.length + 1,
                      );
                      onChange((prevDraft) => ({
                        ...prevDraft,
                        levels: prevDraft.levels.map((item, idx) =>
                          idx === lvlIdx
                            ? { ...item, challenges: [...item.challenges, added] }
                            : item,
                        ),
                      }));
                    }}
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Add Round
                  </Button>
                ) : null}
              </div>

              {lvl.challenges.map((chg, chgIdx) => {
                const qConfig = chg.questionConfig ?? {};
                const visual = parseVisualPuzzleConfig(qConfig);
                const mainUploadKey = `challenge:${String(lvlIdx)}:${String(chgIdx)}`;
                const usesKeywords = Array.isArray(chg.answerConfig.requiredKeywords);
                const isTextOrKeyword =
                  chg.questionType === 'text' ||
                  chg.questionType === 'code_output' ||
                  chg.questionType === 'final_password' ||
                  chg.questionType === 'code_correction';
                const answerString = getAcceptedTextFromAnswerConfig(chg.answerConfig);

                return (
                  <div
                    key={`${lvl.code}-chg-${String(chgIdx)}`}
                    className="space-y-3 rounded-lg border border-surface-800 bg-surface-900 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-ink-300">
                        Round #{String(chgIdx + 1)} · {chg.questionType.replace(/_/g, ' ')}
                      </span>
                      {lvl.challenges.length > 1 ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            onChange((prevDraft) => ({
                              ...prevDraft,
                              levels: prevDraft.levels.map((item, idx) =>
                                idx === lvlIdx
                                  ? {
                                      ...item,
                                      challenges: item.challenges.filter((_, i) => i !== chgIdx),
                                    }
                                  : item,
                              ),
                            }));
                          }}
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          Remove
                        </Button>
                      ) : null}
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-4">
                      <label className="space-y-1 sm:col-span-2">
                        <span className="text-ink-300">Round Title</span>
                        <input
                          type="text"
                          value={chg.title}
                          onChange={(e) => {
                            const nextTitle = e.target.value;
                            updateChallenge(lvlIdx, chgIdx, (prev) => ({
                              ...prev,
                              title: nextTitle,
                            }));
                          }}
                          className="w-full rounded border border-surface-700 bg-surface-950 px-2.5 py-1.5 text-ink-50"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-ink-300">Points</span>
                        <input
                          type="number"
                          min={0}
                          value={String(chg.maxPoints)}
                          onChange={(e) => {
                            const pts = Math.max(0, Number(e.target.value) || 0);
                            updateChallenge(lvlIdx, chgIdx, (prev) => ({
                              ...prev,
                              maxPoints: pts,
                            }));
                          }}
                          className="w-full rounded border border-surface-700 bg-surface-950 px-2.5 py-1.5 font-mono text-ink-50"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-ink-300">Round Timer (sec)</span>
                        <input
                          type="number"
                          min={0}
                          placeholder="Untimed"
                          value={
                            chg.timeLimitSeconds !== null && chg.timeLimitSeconds !== undefined
                              ? String(chg.timeLimitSeconds)
                              : ''
                          }
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            const secs = raw ? Math.max(10, Number.parseInt(raw, 10) || 60) : null;
                            updateChallenge(lvlIdx, chgIdx, (prev) => ({
                              ...prev,
                              timeLimitSeconds: secs,
                            }));
                          }}
                          className="w-full rounded border border-surface-700 bg-surface-950 px-2.5 py-1.5 font-mono text-ink-50"
                        />
                      </label>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-ink-300">Question / Prompt</span>
                      <input
                        type="text"
                        value={chg.promptMarkdown}
                        onChange={(e) => {
                          const nextPrompt = e.target.value;
                          updateChallenge(lvlIdx, chgIdx, (prev) => ({
                            ...prev,
                            promptMarkdown: nextPrompt,
                          }));
                        }}
                        className="w-full rounded border border-surface-700 bg-surface-950 px-2.5 py-1.5 text-ink-50"
                      />
                    </label>

                    {isTextOrKeyword && chg.evaluationMode !== 'manual' ? (
                      <label className="block space-y-1">
                        <span className="text-ink-300">
                          {usesKeywords
                            ? 'Required Keywords (comma-separated, proportional auto-score)'
                            : 'Accepted Auto-Eval Answers (comma-separated)'}
                        </span>
                        <input
                          type="text"
                          value={answerString}
                          onChange={(e) => {
                            const raw = e.target.value;
                            const items = raw
                              .split(',')
                              .map((s) => s.trim())
                              .filter((s) => s.length > 0);
                            updateChallenge(lvlIdx, chgIdx, (prev) => {
                              const nextAns = { ...prev.answerConfig };
                              if (usesKeywords) {
                                nextAns.requiredKeywords = items;
                              } else if (prev.questionType === 'final_password') {
                                nextAns.expectedPassword = raw;
                              } else if (prev.questionType === 'code_correction') {
                                nextAns.expectedCode = raw;
                              } else {
                                nextAns.acceptedAnswers = items;
                              }
                              return { ...prev, answerConfig: nextAns };
                            });
                          }}
                          className="w-full rounded border border-surface-700 bg-surface-950 px-2.5 py-1.5 font-mono text-ink-50"
                        />
                      </label>
                    ) : null}

                    <VisualPuzzleEditorSection
                      compact={false}
                      value={visual}
                      onChange={(nextVisual) => {
                        updateChallenge(lvlIdx, chgIdx, (prev) => ({
                          ...prev,
                          questionConfig: {
                            ...(prev.questionConfig ?? {}),
                            visualPuzzle: nextVisual ?? undefined,
                          },
                        }));
                      }}
                      onQueueMainFile={(file) => {
                        const targetKind: VisualPuzzleSpec['kind'] =
                          visual?.kind ??
                          (formatSpec.type === 'connection_game'
                            ? 'connection_tiles'
                            : formatSpec.type === 'mystery_box'
                              ? 'mystery_box'
                              : formatSpec.type === 'treasure_hunt'
                                ? 'riddle_clue'
                                : formatSpec.type === 'dumb_charades'
                                  ? 'charades_prompt'
                                  : 'logo_badge');
                        setQueuedFile(mainUploadKey, file, (previewUrl) => {
                          updateChallenge(lvlIdx, chgIdx, (prev) => {
                            const curVisual = parseVisualPuzzleConfig(prev.questionConfig ?? {});
                            const nextVisual: VisualPuzzleSpec = {
                              ...(curVisual ?? { kind: targetKind, title: prev.title }),
                              kind: curVisual?.kind ?? targetKind,
                              imageUrl: previewUrl,
                              assetFileId: previewUrl ? curVisual?.assetFileId : undefined,
                            };
                            return {
                              ...prev,
                              questionConfig: {
                                ...(prev.questionConfig ?? {}),
                                visualPuzzle: nextVisual,
                              },
                            };
                          });
                        });
                      }}
                      onQueueTileFile={(tileIdx, file) => {
                        const tileKey = `tile:${String(lvlIdx)}:${String(chgIdx)}:${String(tileIdx)}`;
                        setQueuedFile(tileKey, file, (previewUrl) => {
                          updateChallenge(lvlIdx, chgIdx, (prev) => {
                            const curVisual = parseVisualPuzzleConfig(prev.questionConfig ?? {});
                            if (!curVisual) {
                              return prev;
                            }
                            const nextTiles = (curVisual.tiles ?? []).map((t, i) =>
                              i === tileIdx
                                ? {
                                    ...t,
                                    imageUrl: previewUrl,
                                    assetFileId: previewUrl ? t.assetFileId : undefined,
                                  }
                                : t,
                            );
                            return {
                              ...prev,
                              questionConfig: {
                                ...(prev.questionConfig ?? {}),
                                visualPuzzle: { ...curVisual, tiles: nextTiles },
                              },
                            };
                          });
                        });
                      }}
                    />

                    <SimulationEditorSection
                      compact
                      value={parseSimulationConfig(chg.questionConfig ?? {})}
                      onChange={(nextSim) => {
                        updateChallenge(lvlIdx, chgIdx, (prev) => ({
                          ...prev,
                          questionConfig: {
                            ...(prev.questionConfig ?? {}),
                            simulation: nextSim ?? undefined,
                          },
                        }));
                      }}
                    />
                  </div>
                );
              })}
            </div>
          ))}

          {draft.activities.map((act, actIdx) => {
            const actKey = `activity:${String(actIdx)}`;
            const pendingAct = draft.pendingUploads[actKey];
            const subCfg = act.submissionConfig;
            const evalCfg = act.evaluationConfig;
            const allowedExts = Array.isArray(subCfg.allowedFileExtensions)
              ? subCfg.allowedFileExtensions.map(String).join(', ')
              : '';
            const reqKeywords = Array.isArray(evalCfg.requiredKeywords)
              ? evalCfg.requiredKeywords.map(String).join(', ')
              : '';

            return (
              <div
                key={act.code}
                className="space-y-2.5 rounded-lg border border-surface-800 bg-surface-900 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink-50">
                    Activity Task ({act.code}) · {act.evaluationMode.toUpperCase()}
                  </span>
                  <span className="font-mono text-[11px] text-brand-500">
                    {String(act.maxScore)} pts
                  </span>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-3">
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-ink-300">Activity Title</span>
                    <input
                      type="text"
                      value={act.title}
                      onChange={(e) => {
                        const nextTitle = e.target.value;
                        updateActivity(actIdx, (prev) => ({ ...prev, title: nextTitle }));
                      }}
                      className="w-full rounded border border-surface-700 bg-surface-950 px-2.5 py-1.5 text-ink-50"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-ink-300">Max Score</span>
                    <input
                      type="number"
                      min={1}
                      value={String(act.maxScore)}
                      onChange={(e) => {
                        const score = Math.max(1, Number(e.target.value) || 100);
                        updateActivity(actIdx, (prev) => ({ ...prev, maxScore: score }));
                      }}
                      className="w-full rounded border border-surface-700 bg-surface-950 px-2.5 py-1.5 font-mono text-ink-50"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-ink-300">Brief / Instructions</span>
                  <textarea
                    rows={2}
                    value={act.instructionsMarkdown}
                    onChange={(e) => {
                      const nextInst = e.target.value;
                      updateActivity(actIdx, (prev) => ({
                        ...prev,
                        instructionsMarkdown: nextInst,
                      }));
                    }}
                    className="w-full rounded border border-surface-700 bg-surface-950 p-2 text-ink-50"
                  />
                </label>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  {allowedExts || subCfg.allowFileUpload !== false ? (
                    <label className="space-y-1">
                      <span className="text-ink-300">Allowed Submission File Types</span>
                      <input
                        type="text"
                        value={allowedExts}
                        placeholder="png, jpg, jpeg, webp"
                        onChange={(e) => {
                          const exts = e.target.value
                            .split(',')
                            .map((s) => s.trim().toLowerCase().replace(/^\./, ''))
                            .filter((s) => s.length > 0);
                          updateActivity(actIdx, (prev) => ({
                            ...prev,
                            submissionConfig: {
                              ...prev.submissionConfig,
                              allowedFileExtensions: exts,
                            },
                          }));
                        }}
                        className="w-full rounded border border-surface-700 bg-surface-950 px-2.5 py-1.5 font-mono text-ink-50"
                      />
                    </label>
                  ) : null}

                  {reqKeywords || act.evaluationMode === 'auto' ? (
                    <label className="space-y-1">
                      <span className="text-ink-300">Required Auto-Eval Keywords (optional)</span>
                      <input
                        type="text"
                        value={reqKeywords}
                        placeholder="comma-separated technical terms"
                        onChange={(e) => {
                          const kws = e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter((s) => s.length > 0);
                          updateActivity(actIdx, (prev) => ({
                            ...prev,
                            evaluationConfig: {
                              ...prev.evaluationConfig,
                              requiredKeywords: kws,
                            },
                          }));
                        }}
                        className="w-full rounded border border-surface-700 bg-surface-950 px-2.5 py-1.5 font-mono text-ink-50"
                      />
                    </label>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-3 rounded border border-surface-800 bg-surface-950/70 p-2.5">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-brand-500/45 bg-brand-500/12 px-2.5 py-1.5 font-medium text-brand-500 hover:bg-brand-500/20">
                    <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {pendingAct
                        ? 'Replace Template / Reference Image'
                        : 'Attach Template / Product Reference Image'}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        e.target.value = '';
                        if (!file) {
                          return;
                        }
                        setQueuedFile(actKey, file, () => undefined);
                      }}
                      className="sr-only"
                    />
                  </label>
                  {pendingAct ? (
                    <div className="flex items-center gap-2">
                      <img
                        src={pendingAct.previewUrl}
                        alt={pendingAct.file.name}
                        className="h-10 w-10 rounded border border-surface-700 bg-white object-contain"
                      />
                      <span className="font-mono text-[11px] text-ink-200">
                        {pendingAct.file.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setQueuedFile(actKey, null, () => undefined);
                        }}
                        className="text-ink-400 hover:text-status-danger"
                      >
                        Remove
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
