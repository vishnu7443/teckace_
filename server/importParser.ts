import { inflateRawSync, inflateSync } from 'node:zlib';

export interface ImportedQuestionDraft {
  title: string;
  questionType:
    | 'numeric'
    | 'text'
    | 'multiple_choice'
    | 'multi_select'
    | 'code_output'
    | 'code_correction'
    | 'long_form'
    | 'final_password';
  promptMarkdown: string;
  instructions: string;
  optionsJson: Array<{ id: string; label: string; sortOrder: number }> | null;
  validationConfig: Record<string, unknown>;
  maxPoints: number;
  difficulty: 'introductory' | 'standard' | 'challenging' | 'expert';
  warnings: Array<string>;
}

export interface ParsedImportPreview {
  sourceFormat: 'json' | 'csv' | 'xlsx' | 'docx' | 'pdf';
  sourceFilename: string;
  activityTitle: string;
  activityType:
    | 'interactive_quiz'
    | 'puzzle_escape_room'
    | 'coding_activity'
    | 'document_task'
    | 'research_case_study'
    | 'presentation_project'
    | 'custom_activity';
  description: string;
  instructionsMarkdown: string;
  extractedTextPreview: string;
  questions: Array<ImportedQuestionDraft>;
  warnings: Array<string>;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCharCode(Number.parseInt(dec, 10)));
}

function readZipEntries(buffer: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  // Locate End of Central Directory (PK\x05\x06)
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (
      buffer[i] === 0x50 &&
      buffer[i + 1] === 0x4b &&
      buffer[i + 2] === 0x05 &&
      buffer[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Malformed ZIP/OOXML archive (missing EOCD record).');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  let cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  for (let idx = 0; idx < totalEntries && cdOffset + 46 <= buffer.length; idx++) {
    if (
      buffer[cdOffset] !== 0x50 ||
      buffer[cdOffset + 1] !== 0x4b ||
      buffer[cdOffset + 2] !== 0x01 ||
      buffer[cdOffset + 3] !== 0x02
    ) {
      break;
    }

    const compression = buffer.readUInt16LE(cdOffset + 10);
    const compressedSize = buffer.readUInt32LE(cdOffset + 20);
    const nameLen = buffer.readUInt16LE(cdOffset + 28);
    const extraLen = buffer.readUInt16LE(cdOffset + 30);
    const commentLen = buffer.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = buffer.readUInt32LE(cdOffset + 42);

    const entryName = buffer.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8');
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (localHeaderOffset + 30 > buffer.length) {
      continue;
    }
    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawChunk = buffer.subarray(dataStart, dataStart + compressedSize);

    if (compression === 0) {
      entries.set(entryName, rawChunk);
    } else if (compression === 8) {
      entries.set(entryName, inflateRawSync(rawChunk));
    }
  }

  return entries;
}

function normalizeQuestionType(raw: string): ImportedQuestionDraft['questionType'] {
  const clean = raw.trim().toLowerCase();
  switch (clean) {
    case 'numeric':
    case 'number':
      return 'numeric';
    case 'multiple_choice':
    case 'mcq':
    case 'single_choice':
      return 'multiple_choice';
    case 'multi_select':
    case 'checkbox':
      return 'multi_select';
    case 'code_output':
      return 'code_output';
    case 'code_correction':
      return 'code_correction';
    case 'long_form':
    case 'essay':
      return 'long_form';
    case 'final_password':
      return 'final_password';
    default:
      return 'text';
  }
}

function normalizeActivityType(raw: string): ParsedImportPreview['activityType'] {
  const clean = raw.trim().toLowerCase();
  switch (clean) {
    case 'puzzle_escape_room':
    case 'escape_room':
      return 'puzzle_escape_room';
    case 'coding_activity':
    case 'coding':
      return 'coding_activity';
    case 'document_task':
    case 'document':
      return 'document_task';
    case 'research_case_study':
    case 'case_study':
      return 'research_case_study';
    case 'presentation_project':
    case 'project':
      return 'presentation_project';
    case 'custom_activity':
      return 'custom_activity';
    default:
      return 'interactive_quiz';
  }
}

function buildValidationFromAnswer(
  qType: ImportedQuestionDraft['questionType'],
  answerRaw: string,
  options: Array<{ id: string; label: string; sortOrder: number }> | null,
): { validationConfig: Record<string, unknown>; warnings: Array<string> } {
  const trimmed = answerRaw.trim();
  const warnings: Array<string> = [];

  if (qType === 'long_form') {
    return { validationConfig: {}, warnings };
  }

  if (!trimmed) {
    warnings.push('Missing answer key — verify manually before publishing.');
    return { validationConfig: {}, warnings };
  }

  if (qType === 'numeric') {
    const num = Number(trimmed);
    if (!Number.isFinite(num)) {
      warnings.push('Answer is not a valid finite number.');
      return { validationConfig: {}, warnings };
    }
    return { validationConfig: { expected: num, tolerance: 0 }, warnings };
  }

  if (qType === 'multiple_choice') {
    const matched = options?.find(
      (o) =>
        o.id.toLowerCase() === trimmed.toLowerCase() ||
        o.label.toLowerCase() === trimmed.toLowerCase(),
    );
    if (!matched) {
      warnings.push('Answer does not match any parsed option — assign option ID manually.');
      return { validationConfig: { correctOptionId: trimmed }, warnings };
    }
    return { validationConfig: { correctOptionId: matched.id }, warnings };
  }

  if (qType === 'multi_select') {
    const parts = trimmed
      .split(/[;|,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const ids = parts.map((p) => {
      const m = options?.find(
        (o) => o.id.toLowerCase() === p.toLowerCase() || o.label.toLowerCase() === p.toLowerCase(),
      );
      return m ? m.id : p;
    });
    return { validationConfig: { correctOptionIds: ids }, warnings };
  }

  return {
    validationConfig: {
      acceptedAnswers: [trimmed],
      caseSensitive: false,
      trimWhitespace: true,
    },
    warnings,
  };
}

function rowsToQuestionDrafts(rows: Array<Array<string>>): Array<ImportedQuestionDraft> {
  if (rows.length < 2) {
    return [];
  }
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const colIndex = (candidates: Array<string>): number =>
    header.findIndex((h) => candidates.includes(h));

  const titleCol = colIndex(['title', 'question_title', 'name']);
  const typeCol = colIndex(['type', 'question_type', 'format']);
  const promptCol = colIndex(['prompt', 'question', 'prompt_markdown', 'body']);
  const optionsCol = colIndex(['options', 'choices']);
  const answerCol = colIndex(['answer', 'answer_key', 'correct_answer']);
  const pointsCol = colIndex(['points', 'max_points', 'marks']);
  const instCol = colIndex(['instructions', 'hint']);

  const drafts: Array<ImportedQuestionDraft> = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    if (row.every((c) => c.trim().length === 0)) {
      continue;
    }

    const warnings: Array<string> = [];
    const prompt = (promptCol >= 0 ? row[promptCol] : '')?.trim() ?? '';
    const titleRaw = (titleCol >= 0 ? row[titleCol] : '')?.trim() ?? '';
    const title = titleRaw.length > 0 ? titleRaw : `Imported Question ${String(r)}`;
    const qType = normalizeQuestionType((typeCol >= 0 ? row[typeCol] : '') ?? 'text');
    const rawOpts = (optionsCol >= 0 ? row[optionsCol] : '')?.trim() ?? '';
    const rawAnswer = (answerCol >= 0 ? row[answerCol] : '')?.trim() ?? '';
    const rawPoints = Number((pointsCol >= 0 ? row[pointsCol] : '')?.trim() ?? '100');
    const instRaw = (instCol >= 0 ? row[instCol] : '')?.trim() ?? '';
    const instructions = instRaw.length > 0 ? instRaw : 'Follow question prompt.';

    if (!prompt) {
      warnings.push('Missing question prompt text.');
    }

    let optionsJson: Array<{ id: string; label: string; sortOrder: number }> | null = null;
    if (qType === 'multiple_choice' || qType === 'multi_select') {
      const optList = rawOpts
        .split(/[|;]/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (optList.length < 2) {
        warnings.push('Choice question has fewer than 2 options — inspect carefully.');
      }
      optionsJson = (optList.length > 0 ? optList : ['Option A', 'Option B']).map((label, idx) => ({
        id: `opt-${String(idx + 1)}`,
        label,
        sortOrder: idx + 1,
      }));
    }

    const ansEval = buildValidationFromAnswer(qType, rawAnswer, optionsJson);
    warnings.push(...ansEval.warnings);

    drafts.push({
      title,
      questionType: qType,
      promptMarkdown: prompt || title,
      instructions,
      optionsJson,
      validationConfig: ansEval.validationConfig,
      maxPoints: Number.isFinite(rawPoints) && rawPoints >= 0 ? rawPoints : 100,
      difficulty: 'standard',
      warnings,
    });
  }

  return drafts;
}

function parseCsvRows(text: string): Array<Array<string>> {
  const rows: Array<Array<string>> = [];
  let row: Array<string> = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') {
        i++;
      }
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function parsePlainDocumentLinesToDrafts(rawText: string): {
  drafts: Array<ImportedQuestionDraft>;
  warnings: Array<string>;
} {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const drafts: Array<ImportedQuestionDraft> = [];
  const warnings: Array<string> = [];

  let currentPrompt = '';
  let currentOptions: Array<{ id: string; label: string; sortOrder: number }> = [];
  let currentAnswer = '';

  const flush = (): void => {
    if (!currentPrompt) {
      return;
    }
    const isMcq = currentOptions.length >= 2;
    const qType = isMcq ? 'multiple_choice' : 'long_form';
    const ansRes = buildValidationFromAnswer(qType, currentAnswer, isMcq ? currentOptions : null);
    const localWarnings = [...ansRes.warnings];
    if (isMcq && currentAnswer.length === 1) {
      const idx = currentAnswer.toUpperCase().charCodeAt(0) - 65;
      const opt = currentOptions[idx];
      if (opt) {
        ansRes.validationConfig = { correctOptionId: opt.id };
        localWarnings.length = 0;
      }
    }

    drafts.push({
      title: `Question ${String(drafts.length + 1)}`,
      questionType: qType,
      promptMarkdown: currentPrompt,
      instructions: 'Review extracted document text before publishing.',
      optionsJson: isMcq ? currentOptions : null,
      validationConfig: ansRes.validationConfig,
      maxPoints: 100,
      difficulty: 'standard',
      warnings: localWarnings,
    });
    currentPrompt = '';
    currentOptions = [];
    currentAnswer = '';
  };

  for (const line of lines) {
    const qMatch =
      /^(?:Q|Question)\s*\d+[.):]\s*(.+)$/i.exec(line) ?? /^(\d+)[.)]\s+(.+)$/.exec(line);
    const optMatch = /^([A-F])[.)]\s+(.+)$/.exec(line);
    const ansMatch = /^Answer\s*[:-]\s*(.+)$/i.exec(line);

    if (qMatch) {
      flush();
      currentPrompt = (qMatch[2] ?? qMatch[1] ?? '').trim();
    } else if (optMatch && currentPrompt) {
      const label = (optMatch[2] ?? '').trim();
      currentOptions.push({
        id: `opt-${String(currentOptions.length + 1)}`,
        label,
        sortOrder: currentOptions.length + 1,
      });
    } else if (ansMatch && currentPrompt) {
      currentAnswer = (ansMatch[1] ?? '').trim();
    } else if (currentPrompt) {
      currentPrompt = `${currentPrompt}\n${line}`;
    }
  }
  flush();

  if (drafts.length === 0 && lines.length > 0) {
    warnings.push(
      'No explicit numbered questions detected; extracted content as a document-task draft summary.',
    );
  }

  return { drafts, warnings };
}

function extractPdfText(buffer: Buffer): string {
  const latin1 = buffer.toString('latin1');
  const chunks: Array<string> = [];

  const collectTextOperators = (segment: string): void => {
    const btMatches = segment.match(/BT[\s\S]*?ET/g) ?? [segment];
    for (const block of btMatches) {
      const litMatches = block.match(/\(([^()]*)\)\s*Tj/g) ?? [];
      for (const m of litMatches) {
        const inner = /^\(([^()]*)\)/.exec(m)?.[1] ?? '';
        chunks.push(inner.replace(/\\n/g, '\n').replace(/\\([()\\])/g, '$1'));
      }
      const tjArrays = block.match(/\[([\s\S]*?)\]\s*TJ/g) ?? [];
      for (const arr of tjArrays) {
        const parts = arr.match(/\(([^()]*)\)/g) ?? [];
        chunks.push(parts.map((p) => p.slice(1, -1)).join(''));
      }
    }
  };

  // Decompress FlateDecode streams where possible
  const streamRegex = /<<([\s\S]*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null = streamRegex.exec(latin1);
  while (match !== null) {
    const dict = match[1] ?? '';
    const streamBody = match[2] ?? '';
    const rawBuf = Buffer.from(streamBody, 'latin1');
    if (/\/FlateDecode/i.test(dict)) {
      try {
        const inflated = inflateSync(rawBuf).toString('latin1');
        collectTextOperators(inflated);
      } catch {
        // Ignore compressed non-text binary streams (images/fonts)
      }
    } else {
      collectTextOperators(streamBody);
    }
    match = streamRegex.exec(latin1);
  }

  if (chunks.length === 0) {
    collectTextOperators(latin1);
  }

  return chunks
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseStructuredImportBuffer(
  buffer: Buffer,
  filename: string,
  format: 'json' | 'csv' | 'xlsx' | 'docx' | 'pdf',
): ParsedImportPreview {
  const globalWarnings: Array<string> = [];
  const baseTitle = filename.replace(/\.[^.]+$/, '') || 'Imported Draft Activity';

  if (format === 'json') {
    const parsed: unknown = JSON.parse(buffer.toString('utf8'));
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('JSON import must be an object or array of questions.');
    }

    const obj = Array.isArray(parsed) ? { questions: parsed } : (parsed as Record<string, unknown>);
    const rawQuestions = Array.isArray(obj.questions) ? obj.questions : [];
    const questions: Array<ImportedQuestionDraft> = rawQuestions.map((item, idx) => {
      const q = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const qType = normalizeQuestionType(
        typeof q.questionType === 'string' ? q.questionType : 'text',
      );
      const opts = Array.isArray(q.options)
        ? q.options.map((o, oIdx) => {
            if (typeof o === 'string') {
              return { id: `opt-${String(oIdx + 1)}`, label: o, sortOrder: oIdx + 1 };
            }
            const oObj = o as Record<string, unknown>;
            return {
              id: typeof oObj.id === 'string' ? oObj.id : `opt-${String(oIdx + 1)}`,
              label: typeof oObj.label === 'string' ? oObj.label : `Option ${String(oIdx + 1)}`,
              sortOrder: oIdx + 1,
            };
          })
        : null;
      const answerStr =
        typeof q.answer === 'string' || typeof q.answer === 'number' ? String(q.answer) : '';
      const ans = buildValidationFromAnswer(qType, answerStr, opts);
      const valCfg =
        q.validationConfig && typeof q.validationConfig === 'object'
          ? (q.validationConfig as Record<string, unknown>)
          : ans.validationConfig;
      return {
        title:
          typeof q.title === 'string' && q.title.trim()
            ? q.title.trim()
            : `Question ${String(idx + 1)}`,
        questionType: qType,
        promptMarkdown:
          typeof q.promptMarkdown === 'string' && q.promptMarkdown.trim()
            ? q.promptMarkdown
            : typeof q.prompt === 'string'
              ? q.prompt
              : '',
        instructions:
          typeof q.instructions === 'string' ? q.instructions : 'Follow question guidelines.',
        optionsJson: opts,
        validationConfig: valCfg,
        maxPoints: typeof q.maxPoints === 'number' && q.maxPoints >= 0 ? q.maxPoints : 100,
        difficulty: 'standard',
        warnings: Object.keys(valCfg).length === 0 ? ans.warnings : [],
      };
    });

    return {
      sourceFormat: 'json',
      sourceFilename: filename,
      activityTitle:
        typeof obj.activityTitle === 'string' && obj.activityTitle.trim()
          ? obj.activityTitle
          : baseTitle,
      activityType: normalizeActivityType(
        typeof obj.activityType === 'string' ? obj.activityType : 'interactive_quiz',
      ),
      description: typeof obj.description === 'string' ? obj.description : 'JSON imported draft.',
      instructionsMarkdown:
        typeof obj.instructionsMarkdown === 'string'
          ? obj.instructionsMarkdown
          : 'Inspect draft configuration before publishing.',
      extractedTextPreview: buffer.toString('utf8').slice(0, 1000),
      questions,
      warnings: globalWarnings,
    };
  }

  if (format === 'csv') {
    const csvText = buffer.toString('utf8');
    const rows = parseCsvRows(csvText);
    const questions = rowsToQuestionDrafts(rows);
    if (questions.length === 0) {
      globalWarnings.push('CSV contained no data rows below header.');
    }
    return {
      sourceFormat: 'csv',
      sourceFilename: filename,
      activityTitle: baseTitle,
      activityType: 'interactive_quiz',
      description: 'CSV structured question import draft.',
      instructionsMarkdown: 'Review parsed rows and verify answers before publishing.',
      extractedTextPreview: csvText.slice(0, 1000),
      questions,
      warnings: globalWarnings,
    };
  }

  if (format === 'xlsx') {
    const zipEntries = readZipEntries(buffer);
    const ssXml = zipEntries.get('xl/sharedStrings.xml')?.toString('utf8') ?? '';
    const sharedStrings: Array<string> = [];
    for (const si of ssXml.match(/<si>[\s\S]*?<\/si>/g) ?? []) {
      const tRuns = [...si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) =>
        decodeXmlEntities(m[1] ?? ''),
      );
      sharedStrings.push(tRuns.join(''));
    }

    const sheetEntryName = [...zipEntries.keys()].find((k) =>
      /^xl\/worksheets\/sheet1\.xml$/i.test(k),
    );
    const sheetXml = sheetEntryName ? (zipEntries.get(sheetEntryName)?.toString('utf8') ?? '') : '';
    const rows: Array<Array<string>> = [];
    for (const rowXml of sheetXml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) ?? []) {
      const cells: Array<string> = [];
      for (const cellXml of rowXml.match(/<c\b[^>]*>[\s\S]*?<\/c>/g) ?? []) {
        const isShared = /\bt="s"/.test(cellXml);
        const val = /<v>([\s\S]*?)<\/v>/.exec(cellXml)?.[1] ?? '';
        if (isShared) {
          const idx = Number.parseInt(val, 10);
          cells.push(sharedStrings[idx] ?? '');
        } else {
          cells.push(decodeXmlEntities(val));
        }
      }
      rows.push(cells);
    }

    const questions = rowsToQuestionDrafts(rows);
    if (questions.length === 0) {
      globalWarnings.push('XLSX worksheet did not yield structured question rows.');
    }
    return {
      sourceFormat: 'xlsx',
      sourceFilename: filename,
      activityTitle: baseTitle,
      activityType: 'interactive_quiz',
      description: 'XLSX spreadsheet import draft.',
      instructionsMarkdown: 'Review extracted cells before saving.',
      extractedTextPreview: rows
        .map((r) => r.join(' | '))
        .join('\n')
        .slice(0, 1000),
      questions,
      warnings: globalWarnings,
    };
  }

  if (format === 'docx') {
    const zipEntries = readZipEntries(buffer);
    const docXml = zipEntries.get('word/document.xml')?.toString('utf8') ?? '';
    const paragraphs = (docXml.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? []).map((p) =>
      [...p.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)]
        .map((m) => decodeXmlEntities(m[1] ?? ''))
        .join(''),
    );
    const extractedText = paragraphs.filter((p) => p.trim().length > 0).join('\n');
    const docParse = parsePlainDocumentLinesToDrafts(extractedText);
    return {
      sourceFormat: 'docx',
      sourceFilename: filename,
      activityTitle: baseTitle,
      activityType: docParse.drafts.length > 0 ? 'interactive_quiz' : 'document_task',
      description: extractedText.slice(0, 240) || 'DOCX imported task.',
      instructionsMarkdown: extractedText || 'Review imported DOCX brief.',
      extractedTextPreview: extractedText.slice(0, 1500),
      questions: docParse.drafts,
      warnings: [...globalWarnings, ...docParse.warnings],
    };
  }

  // PDF text extraction cleanly guarded
  const extractedPdfText = extractPdfText(buffer);
  const pdfParse = parsePlainDocumentLinesToDrafts(extractedPdfText);
  if (!extractedPdfText) {
    globalWarnings.push(
      'PDF contains no uncompressed/Flate text operators (likely scanned images). Attach PDF directly as a Document Task resource or enter questions manually.',
    );
  }
  return {
    sourceFormat: 'pdf',
    sourceFilename: filename,
    activityTitle: baseTitle,
    activityType: pdfParse.drafts.length > 0 ? 'interactive_quiz' : 'document_task',
    description: extractedPdfText.slice(0, 240) || 'PDF document task draft.',
    instructionsMarkdown: extractedPdfText || 'Attach original PDF and complete task brief.',
    extractedTextPreview: extractedPdfText.slice(0, 1500),
    questions: pdfParse.drafts,
    warnings: [...globalWarnings, ...pdfParse.warnings],
  };
}
