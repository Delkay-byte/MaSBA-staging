/**
 * MaSBA domain model.
 *
 * Every record carries a permanent opaque identifier. Names, row numbers and
 * worksheet positions are never used as identity.
 */

export type Id = string;

export type LearnerStatus = 'active' | 'inactive' | 'transferred';
export type ComponentKind = 'ca' | 'exam';

export interface AcademicYear {
  id: Id;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface Term {
  id: Id;
  academicYearId: Id;
  name: string;
  sequence: number;
  createdAt: string;
  updatedAt: string;
}

export interface ClassGroup {
  id: Id;
  termId: Id;
  name: string;
  /** Printed class-level label, e.g. UPPER PRIMARY, LOWER PRIMARY, KG, NURSERY. */
  level: string;
  /** Nursery/KG opt-in for OWOP. Ignored for Basic 1-9 by curriculum policy. */
  owopEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Learner {
  id: Id;
  classId: Id;
  fullName: string;
  /** Lower-cased, punctuation-collapsed name used only for matching suggestions. */
  normalizedName: string;
  /** Stable person identity across terms and classes. Falls back to id for legacy records. */
  masterId?: string;
  /** School admission number. Stable once assigned; optional for legacy learners. */
  admissionNumber?: string;
  gender?: 'boy' | 'girl' | 'unspecified';
  status: LearnerStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AssessmentComponent {
  id: Id;
  name: string;
  kind: ComponentKind;
  /** Maximum mark for this component. */
  max: number;
  order: number;
}

export interface AssessmentScheme {
  id: Id;
  name: string;
  components: AssessmentComponent[];
  /** Maximum of the scaled examination mark (workbook: 50). */
  examScaleMax: number;
  createdAt: string;
  updatedAt: string;
}

export interface Subject {
  id: Id;
  classId: Id;
  name: string;
  code: string;
  schemeId: Id;
  /** Participates in the overall class average. */
  includeInOverall: boolean;
  /**
   * The teacher using this workspace handles this subject.
   * Missing on legacy records means true.
   */
  assignedToMe?: boolean;
  /** Teacher or source label when results are combined from another teacher. */
  teacherLabel?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MarkEntry {
  learnerId: Id;
  subjectId: Id;
  componentId: Id;
  /** null means deliberately blank. A genuine zero is stored as 0. */
  value: number | null;
  updatedAt: string;
}

export interface Finalization {
  id: Id;
  scope: 'subject' | 'overall';
  subjectId?: Id;
  classId: Id;
  finalizedAt: string;
  finalizedBy: string;
  note?: string;
  reopenedAt?: string;
  reopenedBy?: string;
}

export type AuditAction =
  | 'mark.update'
  | 'mark.bulk'
  | 'mark.undo'
  | 'import.commit'
  | 'learner.create'
  | 'learner.update'
  | 'class.create'
  | 'term.create'
  | 'subject.create'
  | 'subject.update'
  | 'scheme.update'
  | 'results.finalize'
  | 'results.reopen'
  | 'orderOfMerit.issue'
  | 'backup.restore'
  | 'settings.update'
  | 'intervention.create'
  | 'intervention.update'
  | 'observation.create'
  | 'risk.acknowledge'
  | 'report.fields.save'
  | 'report.issue'
  | 'report.reissue'
  | 'report.signature';

export interface AuditEntry {
  id: Id;
  at: string;
  actor: string;
  action: AuditAction;
  entityType: string;
  entityId: string;
  summary: string;
  /** The authenticated teacher who performed the action, when different from a local label. */
  uploadedBy?: string;
  /** The teacher who prepared a workbook uploaded on their behalf. */
  preparedBy?: string;
  onBehalfOf?: string;
  changedFields?: string[];
}

export type OverallRankingPolicy = 'weighted_average' | 'sum_of_subject_totals';

export interface Settings {
  teacherName: string;
  schoolName: string;
  /** Optional foundation, sponsor or institution line printed under the school name. */
  schoolSubheading?: string;
  passThreshold: number | null;
  defaultSchemeId: Id | null;
  overallWeighting: 'equal' | 'custom';
  /**
   * School-level ranking rule. Missing or 'weighted_average' keeps the original
   * behaviour. 'sum_of_subject_totals' ranks by the additive total of final
   * subject scores, as approved by the school.
   */
  rankingPolicy?: OverallRankingPolicy;
  /** Only used when overallWeighting is custom. */
  subjectWeights: Record<Id, number>;
  /** Percentage at or above which a subject is a strength. */
  strengthThreshold: number;
  /** Percentage at or below which a subject needs support. */
  supportThreshold: number;
  /** Target used by assessment-quality analysis. */
  targetThreshold: number;
  /** Points of decline that trigger an at-risk indicator. */
  declineThreshold: number;
  lockTimeoutMinutes: number;
  activeAcademicYearId: Id | null;
  activeTermId: Id | null;
  activeClassId: Id | null;
}

export interface Intervention {
  id: Id;
  classId: Id;
  learnerId?: Id;
  groupLabel?: string;
  subjectId?: Id;
  topic: string;
  observedDifficulty: string;
  suggestedIntervention: string;
  actionTaken: string;
  startedAt: string;
  followUpAt: string;
  status: 'planned' | 'in-progress' | 'completed' | 'cancelled';
  improvementStatus: 'pending' | 'improved' | 'not-improved' | 'continued-support';
  teacherNotes: string;
  subsequentPerformance: number | null;
  evidence: string;
  createdAt: string;
  updatedAt: string;
}

export interface Observation {
  id: Id;
  classId: Id;
  learnerId: Id;
  subjectId?: Id;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface RiskAcknowledgement {
  id: Id;
  classId: Id;
  learnerId: Id;
  indicatorKey: string;
  status: 'acknowledged' | 'dismissed' | 'follow-up';
  note: string;
  updatedAt: string;
}

export interface Workspace {
  schemaVersion: number;
  revision: number;
  academicYears: AcademicYear[];
  terms: Term[];
  classes: ClassGroup[];
  learners: Learner[];
  subjects: Subject[];
  schemes: AssessmentScheme[];
  marks: Record<string, MarkEntry>;
  finalizations: Record<string, Finalization>;
  audits: AuditEntry[];
  interventions: Intervention[];
  observations: Observation[];
  riskAcknowledgements: RiskAcknowledgement[];
  settings: Settings;
  createdAt: string;
  updatedAt: string;
}

/** Mark key: subject + learner + component. */
export function markKey(subjectId: Id, learnerId: Id, componentId: Id): string {
  return `${subjectId}::${learnerId}::${componentId}`;
}

export const SCHEMA_VERSION = 1;

export interface SubjectResult {
  learnerId: Id;
  subjectId: Id;
  componentValues: Record<Id, number | null>;
  caTotal: number | null;
  examRaw: number | null;
  examScaled: number | null;
  total: number | null;
  totalMax: number;
  percentage: number | null;
  complete: boolean;
  missingComponentIds: Id[];
  provisionalPosition: number | null;
  finalPosition: number | null;
}

export interface OverallResult {
  learnerId: Id;
  subjectPercentages: Record<Id, number | null>;
  average: number | null;
  /** Additive sum of final subject totals for subjects included in the overall result. */
  total?: number | null;
  complete: boolean;
  missingSubjectIds: Id[];
  provisionalPosition: number | null;
  finalPosition: number | null;
}

export interface SubjectSummary {
  subjectId: Id;
  average: number | null;
  median: number | null;
  highest: number | null;
  lowest: number | null;
  completeCount: number;
  learnerCount: number;
  completionRate: number;
}

export interface ClassSummary {
  learnerCount: number;
  subjectCount: number;
  average: number | null;
  median: number | null;
  highest: number | null;
  lowest: number | null;
  completeLearners: number;
  incompleteLearners: number;
  passRate: number | null;
}
