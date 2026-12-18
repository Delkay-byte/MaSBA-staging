import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

const permissions = v.object({
  view: v.boolean(),
  enterMarks: v.boolean(),
  edit: v.boolean(),
  finalize: v.boolean(),
});

const timestamps = {
  createdAt: v.string(),
  updatedAt: v.string(),
  revision: v.number(),
};

export default defineSchema({
  users: defineTable({
    tokenIdentifier: v.string(),
    issuer: v.string(),
    subject: v.string(),
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index('by_tokenIdentifier', ['tokenIdentifier']),

  teacherProfiles: defineTable({
    userId: v.id('users'),
    displayName: v.string(),
    schoolName: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index('by_userId', ['userId']),

  teacherSettings: defineTable({
    userId: v.id('users'),
    passThreshold: v.union(v.number(), v.null()),
    overallWeighting: v.union(v.literal('equal'), v.literal('custom')),
    subjectWeights: v.record(v.string(), v.number()),
    strengthThreshold: v.number(),
    supportThreshold: v.number(),
    targetThreshold: v.number(),
    lockTimeoutMinutes: v.number(),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index('by_userId', ['userId']),

  academicYears: defineTable({
    ownerUserId: v.id('users'),
    clientId: v.string(),
    name: v.string(),
    ...timestamps,
  })
    .index('by_ownerUserId', ['ownerUserId'])
    .index('by_ownerUserId_clientId', ['ownerUserId', 'clientId'])
    .index('by_clientId', ['clientId']),

  terms: defineTable({
    ownerUserId: v.id('users'),
    clientId: v.string(),
    academicYearId: v.id('academicYears'),
    name: v.string(),
    sequence: v.number(),
    ...timestamps,
  })
    .index('by_academicYearId', ['academicYearId'])
    .index('by_ownerUserId', ['ownerUserId'])
    .index('by_ownerUserId_clientId', ['ownerUserId', 'clientId'])
    .index('by_clientId', ['clientId']),

  classes: defineTable({
    ownerUserId: v.id('users'),
    clientId: v.string(),
    termId: v.id('terms'),
    name: v.string(),
    level: v.string(),
    /** Nursery/KG opt-in for OWOP. Ignored for Basic 1-9 by curriculum policy. */
    owopEnabled: v.optional(v.boolean()),
    ...timestamps,
  })
    .index('by_termId', ['termId'])
    .index('by_ownerUserId', ['ownerUserId'])
    .index('by_ownerUserId_clientId', ['ownerUserId', 'clientId'])
    .index('by_clientId', ['clientId']),

  classMemberships: defineTable({
    classId: v.id('classes'),
    userId: v.id('users'),
    role: v.union(v.literal('class_teacher'), v.literal('subject_teacher'), v.literal('viewer')),
    permissions,
    status: v.union(v.literal('active'), v.literal('invited'), v.literal('revoked')),
    invitedBy: v.optional(v.id('users')),
    invitedAt: v.optional(v.string()),
    acceptedAt: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index('by_classId_userId', ['classId', 'userId'])
    .index('by_userId', ['userId']),

  invitations: defineTable({
    classId: v.id('classes'),
    invitedUserId: v.id('users'),
    invitedBy: v.id('users'),
    role: v.union(v.literal('subject_teacher'), v.literal('viewer')),
    permissions,
    status: v.union(
      v.literal('pending'),
      v.literal('accepted'),
      v.literal('declined'),
      v.literal('revoked'),
      v.literal('expired'),
    ),
    note: v.optional(v.string()),
    expiresAt: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index('by_classId', ['classId'])
    .index('by_invitedUserId', ['invitedUserId'])
    .index('by_classId_invitedUserId', ['classId', 'invitedUserId']),

  learners: defineTable({
    classId: v.id('classes'),
    clientId: v.string(),
    masterId: v.string(),
    fullName: v.string(),
    normalizedName: v.string(),
    /** Stable school admission/roll number. Optional for legacy learners. */
    admissionNumber: v.optional(v.string()),
    admissionNumberNormalized: v.optional(v.string()),
    gender: v.union(v.literal('boy'), v.literal('girl'), v.literal('unspecified')),
    status: v.union(v.literal('active'), v.literal('inactive'), v.literal('transferred')),
    createdBy: v.id('users'),
    ...timestamps,
  })
    .index('by_classId', ['classId'])
    .index('by_classId_masterId', ['classId', 'masterId'])
    .index('by_classId_admissionNumber', ['classId', 'admissionNumber'])
    .index('by_classId_clientId', ['classId', 'clientId'])
    .index('by_classId_admissionNumberNormalized', ['classId', 'admissionNumberNormalized']),

  /**
   * Authoritative, collision-safe admission-number sequence per school account,
   * prefix and generation date. Convex mutations are serializable, so a
   * concurrent reservation always receives a distinct sequence.
   */
  admissionSequences: defineTable({
    ownerUserId: v.id('users'),
    prefix: v.string(),
    dateKey: v.string(),
    lastSequence: v.number(),
    updatedAt: v.string(),
  }).index('by_ownerUserId_prefix_dateKey', ['ownerUserId', 'prefix', 'dateKey']),

  /**
   * School-scoped admission-number registry. The same learner identity
   * (masterId) may keep its admission number across promoted classes, while a
   * different learner in the same school cannot reuse it.
   */
  admissionNumbers: defineTable({
    ownerUserId: v.id('users'),
    classId: v.id('classes'),
    learnerId: v.id('learners'),
    masterId: v.string(),
    admissionNumber: v.string(),
    normalizedValue: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index('by_ownerUserId_normalizedValue', ['ownerUserId', 'normalizedValue'])
    .index('by_learnerId', ['learnerId']),

  assessmentSchemes: defineTable({
    classId: v.id('classes'),
    clientId: v.string(),
    name: v.string(),
    examScaleMax: v.number(),
    ...timestamps,
  })
    .index('by_classId', ['classId'])
    .index('by_classId_clientId', ['classId', 'clientId']),

  assessmentComponents: defineTable({
    schemeId: v.id('assessmentSchemes'),
    clientId: v.string(),
    name: v.string(),
    kind: v.union(v.literal('ca'), v.literal('exam')),
    max: v.number(),
    order: v.number(),
    createdAt: v.string(),
  })
    .index('by_schemeId', ['schemeId'])
    .index('by_schemeId_clientId', ['schemeId', 'clientId']),

  subjects: defineTable({
    classId: v.id('classes'),
    clientId: v.string(),
    name: v.string(),
    code: v.string(),
    schemeId: v.id('assessmentSchemes'),
    includeInOverall: v.boolean(),
    teacherLabel: v.optional(v.string()),
    ...timestamps,
  })
    .index('by_classId', ['classId'])
    .index('by_classId_clientId', ['classId', 'clientId']),

  teachingAssignments: defineTable({
    classId: v.id('classes'),
    subjectId: v.id('subjects'),
    userId: v.id('users'),
    canEnterMarks: v.boolean(),
    canFinalize: v.boolean(),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index('by_subjectId_userId', ['subjectId', 'userId'])
    .index('by_userId', ['userId'])
    .index('by_classId', ['classId']),

  marks: defineTable({
    classId: v.id('classes'),
    clientId: v.string(),
    subjectId: v.id('subjects'),
    learnerId: v.id('learners'),
    componentId: v.id('assessmentComponents'),
    value: v.union(v.number(), v.null()),
    enteredBy: v.id('users'),
    ...timestamps,
  })
    .index('by_subjectId_learnerId', ['subjectId', 'learnerId'])
    .index('by_learnerId', ['learnerId'])
    .index('by_subjectId', ['subjectId'])
    .index('by_subjectId_clientId', ['subjectId', 'clientId']),

  subjectResults: defineTable({
    classId: v.id('classes'),
    subjectId: v.id('subjects'),
    learnerId: v.id('learners'),
    caTotal: v.union(v.number(), v.null()),
    examRaw: v.union(v.number(), v.null()),
    examScaled: v.union(v.number(), v.null()),
    total: v.union(v.number(), v.null()),
    totalMax: v.number(),
    percentage: v.union(v.number(), v.null()),
    complete: v.boolean(),
    missingComponentIds: v.array(v.string()),
    provisionalPosition: v.union(v.number(), v.null()),
    finalPosition: v.union(v.number(), v.null()),
    computedAt: v.string(),
    sourceRevision: v.number(),
  })
    .index('by_subjectId', ['subjectId'])
    .index('by_learnerId', ['learnerId']),

  overallResults: defineTable({
    classId: v.id('classes'),
    learnerId: v.id('learners'),
    average: v.union(v.number(), v.null()),
    total: v.optional(v.union(v.number(), v.null())),
    complete: v.boolean(),
    missingSubjectIds: v.array(v.string()),
    provisionalPosition: v.union(v.number(), v.null()),
    finalPosition: v.union(v.number(), v.null()),
    blockingReason: v.union(v.string(), v.null()),
    computedAt: v.string(),
    sourceRevision: v.number(),
  })
    .index('by_classId', ['classId'])
    .index('by_learnerId', ['learnerId']),

  subjectSubmissions: defineTable({
    classId: v.id('classes'),
    subjectId: v.id('subjects'),
    state: v.union(
      v.literal('draft'),
      v.literal('reviewed'),
      v.literal('submitted'),
      v.literal('finalized'),
    ),
    submittedBy: v.optional(v.id('users')),
    submittedAt: v.optional(v.string()),
    reviewedBy: v.optional(v.id('users')),
    note: v.optional(v.string()),
    revision: v.number(),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index('by_subjectId', ['subjectId'])
    .index('by_classId', ['classId']),

  finalizations: defineTable({
    classId: v.id('classes'),
    clientId: v.string(),
    scope: v.union(v.literal('subject'), v.literal('overall')),
    subjectId: v.optional(v.id('subjects')),
    finalizedBy: v.id('users'),
    finalizedAt: v.string(),
    reopenedBy: v.optional(v.id('users')),
    reopenedAt: v.optional(v.string()),
    note: v.optional(v.string()),
  })
    .index('by_classId_scope', ['classId', 'scope'])
    .index('by_classId_clientId', ['classId', 'clientId']),

  interventions: defineTable({
    classId: v.id('classes'),
    clientId: v.string(),
    learnerId: v.optional(v.id('learners')),
    groupLabel: v.optional(v.string()),
    subjectId: v.optional(v.id('subjects')),
    topic: v.string(),
    observedDifficulty: v.string(),
    suggestedIntervention: v.string(),
    actionTaken: v.string(),
    startedAt: v.string(),
    followUpAt: v.string(),
    status: v.union(
      v.literal('planned'),
      v.literal('in-progress'),
      v.literal('completed'),
      v.literal('cancelled'),
    ),
    improvementStatus: v.union(
      v.literal('pending'),
      v.literal('improved'),
      v.literal('not-improved'),
      v.literal('continued-support'),
    ),
    teacherNotes: v.string(),
    subsequentPerformance: v.union(v.number(), v.null()),
    evidence: v.string(),
    createdBy: v.id('users'),
    ...timestamps,
  })
    .index('by_classId', ['classId'])
    .index('by_classId_learnerId', ['classId', 'learnerId'])
    .index('by_classId_clientId', ['classId', 'clientId'])
    .index('by_followUpAt', ['followUpAt']),

  observations: defineTable({
    classId: v.id('classes'),
    clientId: v.string(),
    learnerId: v.id('learners'),
    subjectId: v.optional(v.id('subjects')),
    note: v.string(),
    createdBy: v.id('users'),
    createdAt: v.string(),
    updatedAt: v.string(),
    revision: v.number(),
  })
    .index('by_learnerId', ['learnerId'])
    .index('by_classId', ['classId'])
    .index('by_classId_clientId', ['classId', 'clientId']),

  riskAcknowledgements: defineTable({
    classId: v.id('classes'),
    clientId: v.string(),
    learnerId: v.id('learners'),
    indicatorKey: v.string(),
    status: v.union(v.literal('acknowledged'), v.literal('dismissed'), v.literal('follow-up')),
    note: v.string(),
    updatedBy: v.id('users'),
    updatedAt: v.string(),
    revision: v.number(),
  })
    .index('by_classId_learnerId_indicatorKey', ['classId', 'learnerId', 'indicatorKey'])
    .index('by_classId_clientId', ['classId', 'clientId']),

  performanceSnapshots: defineTable({
    classId: v.id('classes'),
    learnerId: v.id('learners'),
    masterId: v.string(),
    termId: v.id('terms'),
    gender: v.union(v.literal('boy'), v.literal('girl'), v.literal('unspecified')),
    average: v.union(v.number(), v.null()),
    overallPosition: v.union(v.number(), v.null()),
    subjectPercentages: v.record(v.string(), v.union(v.number(), v.null())),
    subjectPositions: v.record(v.string(), v.union(v.number(), v.null())),
    capturedBy: v.id('users'),
    capturedAt: v.string(),
  })
    .index('by_classId', ['classId'])
    .index('by_learnerId', ['learnerId'])
    .index('by_masterId', ['masterId']),

  classTeacherHandovers: defineTable({
    classId: v.id('classes'),
    fromUserId: v.id('users'),
    toUserId: v.id('users'),
    status: v.union(
      v.literal('pending'),
      v.literal('accepted'),
      v.literal('cancelled'),
      v.literal('superseded'),
    ),
    previousTeacherDisposition: v.union(
      v.literal('subject_teacher'),
      v.literal('viewer'),
      v.literal('revoke'),
    ),
    retainedSubjectIds: v.array(v.id('subjects')),
    note: v.optional(v.string()),
    initiatedAt: v.string(),
    acceptedAt: v.optional(v.string()),
    cancelledAt: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index('by_classId', ['classId'])
    .index('by_toUserId_status', ['toUserId', 'status']),

  messages: defineTable({
    classId: v.id('classes'),
    senderUserId: v.id('users'),
    body: v.string(),
    createdAt: v.string(),
  })
    .index('by_classId', ['classId'])
    .index('by_senderUserId', ['senderUserId']),

  auditRecords: defineTable({
    classId: v.optional(v.id('classes')),
    actorUserId: v.id('users'),
    action: v.string(),
    entityType: v.string(),
    entityId: v.string(),
    summary: v.string(),
    changedFields: v.optional(v.array(v.string())),
    detailsJson: v.optional(v.string()),
    operationId: v.optional(v.string()),
    at: v.string(),
  })
    .index('by_classId', ['classId'])
    .index('by_actorUserId', ['actorUserId'])
    .index('by_entityId', ['entityId']),

  syncOperations: defineTable({
    userId: v.id('users'),
    operationId: v.string(),
    entityType: v.string(),
    entityId: v.string(),
    action: v.string(),
    baseRevision: v.number(),
    changesJson: v.optional(v.string()),
    status: v.union(v.literal('applied'), v.literal('rejected'), v.literal('conflict')),
    serverRevision: v.number(),
    error: v.optional(v.string()),
    appliedAt: v.string(),
  })
    .index('by_userId_operationId', ['userId', 'operationId'])
    .index('by_userId_status', ['userId', 'status']),

  syncMetadata: defineTable({
    userId: v.id('users'),
    clientId: v.string(),
    serverRevision: v.number(),
    lastPushedAt: v.optional(v.string()),
    lastPulledAt: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index('by_userId_clientId', ['userId', 'clientId']),

  /**
   * Dormant table preserved only to keep the schema compatible with the
   * development deployment, where it already exists with zero documents.
   * The persistent-session feature is NOT part of this release: no functions,
   * client code, configuration or environment variables reference this table.
   */
  sessions: defineTable({
    handleHash: v.string(),
    userId: v.id('users'),
    refreshToken: v.string(),
    iv: v.string(),
    previousHash: v.optional(v.string()),
    rotatedToHash: v.optional(v.string()),
    revokedAt: v.optional(v.string()),
    expiresAt: v.number(),
    lastUsedAt: v.string(),
    createdAt: v.string(),
  })
    .index('by_handleHash', ['handleHash'])
    .index('by_userId', ['userId']),

  backupRecords: defineTable({
    userId: v.id('users'),
    fileName: v.string(),
    driveFileId: v.optional(v.string()),
    sizeBytes: v.number(),
    checksum: v.string(),
    note: v.string(),
    createdAt: v.string(),
  }).index('by_userId', ['userId']),

  /** Per-learner, per-term report completion fields. Single-record writes only. */
  reportFields: defineTable({
    classId: v.id('classes'),
    termId: v.id('terms'),
    learnerId: v.id('learners'),
    userId: v.id('users'),
    attendance: v.string(),
    outOf: v.string(),
    attitudeConduct: v.string(),
    interest: v.string(),
    classTeacherRemarks: v.string(),
    promotedTo: v.string(),
    updatedAt: v.string(),
  })
    .index('by_classId_termId_learnerId', ['classId', 'termId', 'learnerId'])
    .index('by_userId', ['userId']),

  /** Head Teacher signature versions. Exactly one is active per class. */
  headSignatures: defineTable({
    classId: v.id('classes'),
    version: v.number(),
    dataUrl: v.string(),
    mimeType: v.literal('image/png'),
    width: v.number(),
    height: v.number(),
    sizeBytes: v.number(),
    active: v.boolean(),
    uploadedBy: v.id('users'),
    uploadedAt: v.string(),
    replacedReason: v.optional(v.string()),
    schoolAuthorizationConfirmed: v.optional(v.boolean()),
  })
    .index('by_classId_active', ['classId', 'active'])
    .index('by_classId_version', ['classId', 'version']),

  /** Frozen issued reports. No update mutation: corrections are reissues. */
  issuedReports: defineTable({
    classId: v.id('classes'),
    termId: v.id('terms'),
    learnerId: v.id('learners'),
    reportId: v.string(),
    version: v.number(),
    previousReportId: v.optional(v.string()),
    state: v.literal('issued'),
    snapshotJson: v.string(),
    checksum: v.string(),
    templateVersion: v.string(),
    badgeVersion: v.string(),
    signatureVersion: v.string(),
    reason: v.optional(v.string()),
    issuedBy: v.id('users'),
    issuedAt: v.string(),
  })
    .index('by_classId_termId_learnerId', ['classId', 'termId', 'learnerId'])
    .index('by_classId_issuedAt', ['classId', 'issuedAt'])
    .index('by_reportId', ['reportId']),

  /**
   * Immutable PDF artifact for an issued report, stored in bounded chunks.
   * Artifacts are served only through an authorised Convex query, never a
   * public URL. No update mutation exists; a reissue gets a new report ID.
   */
  issuedReportArtifacts: defineTable({
    reportId: v.string(),
    chunkIndex: v.number(),
    data: v.string(),
    mimeType: v.literal('application/pdf'),
    byteLength: v.number(),
    checksum: v.string(),
    createdAt: v.string(),
  })
    .index('by_reportId', ['reportId'])
    .index('by_reportId_chunkIndex', ['reportId', 'chunkIndex']),

  /**
   * School identity for one workspace owner. Deliberately separate from
   * teacherProfiles: the school is not the teacher's personal account.
   */
  schoolProfiles: defineTable({
    ownerUserId: v.id('users'),
    schoolName: v.string(),
    schoolSubheading: v.string(),
    /** School-level ranking rule. Missing means the original weighted average. */
    rankingPolicy: v.optional(
      v.union(v.literal('weighted_average'), v.literal('sum_of_subject_totals')),
    ),
    updatedBy: v.id('users'),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index('by_ownerUserId', ['ownerUserId']),

  /** Frozen official Order of Merit issues. Corrections are new versions. */
  orderOfMeritIssues: defineTable({
    classId: v.id('classes'),
    termId: v.id('terms'),
    issueId: v.string(),
    version: v.number(),
    previousIssueId: v.optional(v.string()),
    state: v.literal('issued'),
    issueDate: v.string(),
    snapshotJson: v.string(),
    checksum: v.string(),
    templateVersion: v.string(),
    resultSignature: v.string(),
    reason: v.optional(v.string()),
    /** Protected Convex storage artifact: exact PDF bytes for this version. */
    pdfStorageId: v.optional(v.id('_storage')),
    pdfChecksum: v.optional(v.string()),
    pdfSizeBytes: v.optional(v.number()),
    issuedBy: v.id('users'),
    issuedAt: v.string(),
  })
    .index('by_classId_termId', ['classId', 'termId'])
    .index('by_issueId', ['issueId']),
});
