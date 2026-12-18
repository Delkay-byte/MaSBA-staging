/**
 * Pure helpers for student-by-student marks entry.
 *
 * Blank stays blank (null), zero is a real mark, and validation uses the same
 * rules as the spreadsheet editor (0..max, at most 2 decimal places).
 */
import type { AssessmentScheme, Learner, Subject, Workspace } from './types';
import { markKey } from './types';
import type { BulkMark } from '../data/actions';
import { canonicalMarkValue, hasAtMostDecimalPlaces } from '../../convex/lib/assessment';

export type ParsedMark = { ok: true; value: number | null } | { ok: false; message: string };

export function parseMarkInput(value: string, max: number): ParsedMark {
  const text = value.trim();
  if (text === '') return { ok: true, value: null };
  const numeric = Number(text.replace(',', '.'));
  if (!Number.isFinite(numeric)) return { ok: false, message: 'Enter a number.' };
  if (numeric < 0) return { ok: false, message: 'A mark cannot be negative.' };
  if (numeric > max) return { ok: false, message: `Maximum is ${max}.` };
  if (!hasAtMostDecimalPlaces(numeric, 2)) {
    return { ok: false, message: 'Use at most 2 decimal places.' };
  }
  return { ok: true, value: canonicalMarkValue(numeric, 2) };
}

export function cellIdentity(
  workspace: Workspace,
  subject: Subject,
  learnerId: string,
  componentId: string,
): {
  classId: string;
  termId: string;
  subjectId: string;
  learnerId: string;
  componentId: string;
} {
  const cls = workspace.classes.find((row) => row.id === subject.classId);
  return {
    classId: subject.classId,
    termId: cls?.termId ?? '',
    subjectId: subject.id,
    learnerId,
    componentId,
  };
}

export interface DraftLike {
  value: string;
  error?: string;
}

export interface DraftBatchResult {
  /** Valid marks ready for the local marks store, in learner/component order. */
  valid: BulkMark[];
  /** Drafts that must stay visible and recoverable. */
  invalid: { learnerId: string; componentId: string; message: string }[];
  /** Drafts whose value already equals the stored mark. */
  unchanged: { learnerId: string; componentId: string }[];
}

/**
 * Validates every draft for one subject across all learners. One invalid
 * learner never blocks the valid marks of other learners.
 */
export function buildDraftBatch(input: {
  workspace: Workspace;
  subjectId: string;
  components: { id: string; max: number }[];
  learners: { id: string }[];
  drafts: Record<string, DraftLike>;
  keyFor: (learnerId: string, componentId: string) => string;
}): DraftBatchResult {
  const { workspace, subjectId, components, learners, drafts, keyFor } = input;
  const valid: BulkMark[] = [];
  const invalid: DraftBatchResult['invalid'] = [];
  const unchanged: DraftBatchResult['unchanged'] = [];
  for (const learner of learners) {
    for (const component of components) {
      const key = keyFor(learner.id, component.id);
      const draft = drafts[key];
      if (!draft) continue;
      const parsed = parseMarkInput(draft.value, component.max);
      if (!parsed.ok) {
        invalid.push({
          learnerId: learner.id,
          componentId: component.id,
          message: parsed.message,
        });
        continue;
      }
      const stored = workspace.marks[markKey(subjectId, learner.id, component.id)];
      const storedValue = stored?.value ?? null;
      if (storedValue === parsed.value) {
        unchanged.push({ learnerId: learner.id, componentId: component.id });
        continue;
      }
      valid.push({
        subjectId,
        learnerId: learner.id,
        componentId: component.id,
        value: parsed.value,
      });
    }
  }
  return { valid, invalid, unchanged };
}

/** Drafts for one subject only, keyed by the draft key. */
export function draftsForSubject(
  drafts: Record<string, DraftLike>,
  subjectId: string,
): Record<string, DraftLike> {
  const result: Record<string, DraftLike> = {};
  for (const [key, draft] of Object.entries(drafts)) {
    // Stable keys are classId::termId::subjectId::learnerId::componentId.
    const parts = key.split('::');
    if (parts.length === 5) {
      if (parts[2] === subjectId) result[key] = draft;
    } else if (key.includes(':') && draft) {
      // Legacy learnerId:componentId drafts cannot be attributed to a subject
      // safely; they stay stored until overwritten by a stable-key edit.
    }
  }
  return result;
}

/** Learners with at least one stored draft for this subject. */
export function learnersWithDrafts(
  drafts: Record<string, DraftLike>,
  keyFor: (learnerId: string, componentId: string) => string,
  learners: Pick<Learner, 'id'>[],
  components: { id: string }[],
): string[] {
  const found: string[] = [];
  for (const learner of learners) {
    if (components.some((component) => drafts[keyFor(learner.id, component.id)])) {
      found.push(learner.id);
    }
  }
  return found;
}

/** Total for one learner using saved marks plus any draft values. */
export function provisionalSubjectTotal(
  workspace: Workspace,
  subject: Subject,
  scheme: AssessmentScheme,
  learnerId: string,
  draftValues: Record<string, string | undefined>,
): number | null {
  let caTotal = 0;
  let examRaw: number | null = null;
  let complete = true;
  for (const component of scheme.components) {
    const draft = draftValues[component.id];
    const stored = workspace.marks[markKey(subject.id, learnerId, component.id)];
    let value: number | null;
    if (draft !== undefined) {
      const parsed = parseMarkInput(draft, component.max);
      value = parsed.ok ? parsed.value : (stored?.value ?? null);
    } else {
      value = stored?.value ?? null;
    }
    if (value === null) {
      complete = false;
      continue;
    }
    if (component.kind === 'ca') caTotal += value;
    if (component.kind === 'exam') examRaw = value;
  }
  if (!complete || examRaw === null) return null;
  const examComponent = scheme.components.find((component) => component.kind === 'exam');
  const rawMax = examComponent?.max ?? 1;
  const scaled = rawMax > 0 ? (examRaw / rawMax) * scheme.examScaleMax : 0;
  return Math.round((caTotal + scaled) * 100) / 100;
}
