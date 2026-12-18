import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import { ConvexError } from 'convex/values';
import { getGoogleIdToken } from './googleIdentity';
import type { ReportManualFields } from '../domain/reportSheet';
import type { ReportFieldRecord, SignatureRecord } from '../offline/reportDb';

const saveFieldsRef = makeFunctionReference<'mutation'>('reports:saveReportFields');
const signatureRef = makeFunctionReference<'mutation'>('reports:uploadHeadSignature');
const issueRef = makeFunctionReference<'mutation'>('reports:issueReport');
const storePdfRef = makeFunctionReference<'mutation'>('reports:storeIssuedReportPdf');
const pageRef = makeFunctionReference<'query'>('reports:issuedReportsPage');
const artifactRef = makeFunctionReference<'query'>('reports:issuedReportArtifact');
const listFieldsRef = makeFunctionReference<'query'>('reports:listReportFields');
const listSignaturesRef = makeFunctionReference<'query'>('reports:listHeadSignatures');
const recordImportRef = makeFunctionReference<'mutation'>('reports:recordSbaImport');

export type ReportGatewayErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'VALIDATION'
  | 'INTEGRITY'
  | 'CONFLICT'
  | 'NOT_FOUND'
  | 'NETWORK'
  | 'UNKNOWN';

export class ReportGatewayError extends Error {
  constructor(
    public readonly code: ReportGatewayErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ReportGatewayError';
  }
}

function classify(error: unknown): Error {
  if (error instanceof ReportGatewayError) return error;
  if (error instanceof ConvexError) {
    const data = error.data as { code?: string; message?: string };
    const code = data?.code;
    const message = data?.message ?? 'Cloud report request failed.';
    if (code === 'UNAUTHENTICATED') return new ReportGatewayError('UNAUTHENTICATED', message);
    if (code === 'FORBIDDEN') return new ReportGatewayError('FORBIDDEN', message);
    if (code === 'VALIDATION' || code === 'DUPLICATE') {
      return new ReportGatewayError('VALIDATION', message);
    }
    if (code === 'INTEGRITY') return new ReportGatewayError('INTEGRITY', message);
    if (code === 'CONFLICT') return new ReportGatewayError('CONFLICT', message);
    if (code === 'NOT_FOUND') return new ReportGatewayError('NOT_FOUND', message);
    return new ReportGatewayError('UNKNOWN', message);
  }
  const message = error instanceof Error ? error.message : 'Cloud report request failed.';
  if (/not signed in|sign in with google|unauthenticated|no token/i.test(message)) {
    return new ReportGatewayError('UNAUTHENTICATED', message);
  }
  if (/not assigned|forbidden|permission|not allowed|only the class teacher/i.test(message)) {
    return new ReportGatewayError('FORBIDDEN', message);
  }
  if (/network|fetch|timeout|offline|503|500|502|504|unavailable|load failed/i.test(message)) {
    return new ReportGatewayError('NETWORK', message);
  }
  return new ReportGatewayError('UNKNOWN', message);
}

function client(): ConvexHttpClient | null {
  const url = import.meta.env.VITE_CONVEX_URL;
  if (!url) return null;
  const http = new ConvexHttpClient(url);
  const token = getGoogleIdToken();
  if (token) http.setAuth(token);
  return http;
}

function authorizedClient(): ConvexHttpClient {
  const http = client();
  if (!http) throw new ReportGatewayError('NETWORK', 'Cloud reports are not configured.');
  if (!getGoogleIdToken()) {
    throw new ReportGatewayError('UNAUTHENTICATED', 'Sign in with Google to sync reports.');
  }
  return http;
}

export interface CloudIssuedReport {
  reportId: string;
  version: number;
  previousReportId?: string;
  classId: string;
  termId: string;
  learnerId: string;
  snapshotJson: string;
  checksum: string;
  templateVersion: string;
  badgeVersion: string;
  signatureVersion: string;
  reason?: string;
  issuedBy: string;
  issuedAt: string;
  hasPdf: boolean;
}

export interface CloudIssuedReportArtifact {
  reportId: string;
  mimeType: 'application/pdf';
  byteLength: number;
  checksum: string;
  chunks: { chunkIndex: number; data: string }[];
}

export interface ReportSyncGateway {
  configured: boolean;
  saveFields(args: {
    classId: string;
    termId: string;
    learnerId: string;
    fields: ReportManualFields;
    changedFields?: string[];
    baseUpdatedAt?: string;
    operationId: string;
  }): Promise<{ savedAt: string; duplicate?: boolean; changedFields?: string[] }>;
  uploadSignature(args: {
    classId: string;
    dataUrl: string;
    width: number;
    height: number;
    fileName: string;
    reason?: string;
  }): Promise<{ version: number; uploadedAt: string }>;
  issue(args: {
    classId: string;
    termId: string;
    learnerId: string;
    snapshotJson: string;
    templateVersion: string;
    badgeVersion: string;
    signatureVersion: string;
    previousReportId?: string;
    reason?: string;
    pdfBase64?: string;
    pdfChecksum?: string;
    operationId: string;
  }): Promise<{
    reportId: string;
    version: number;
    checksum: string;
    issuedAt: string;
    hasPdf?: boolean;
    duplicate?: boolean;
  }>;
  storeIssuedPdf(args: {
    reportId: string;
    pdfBase64: string;
    pdfChecksum: string;
  }): Promise<{ storedAt: string }>;
  listIssuedReportsPage(args: {
    classId: string;
    termId?: string;
    learnerId?: string;
    cursor?: string | null;
    limit?: number;
  }): Promise<{ rows: CloudIssuedReport[]; continueCursor: string; isDone: boolean }>;
  issuedReportArtifact(reportId: string): Promise<CloudIssuedReportArtifact>;
  listReportFields(args: { classId: string; termId: string }): Promise<
    (Partial<ReportFieldRecord> & {
      classId?: string;
      termId?: string;
      learnerId?: string;
      fields?: ReportManualFields;
    })[]
  >;
  listHeadSignatures(classId: string): Promise<SignatureRecord[]>;
  recordSbaImport(args: {
    classId: string;
    subjectId: string;
    preparedByName?: string;
    onBehalfOf?: string;
    countsJson: string;
    operationId: string;
  }): Promise<{ recordedAt: string; duplicate: boolean }>;
}

export function createReportGateway(): ReportSyncGateway {
  const configured = Boolean(import.meta.env.VITE_CONVEX_URL);
  return {
    configured,
    async saveFields(args) {
      try {
        return (await authorizedClient().mutation(saveFieldsRef, args)) as {
          savedAt: string;
          duplicate?: boolean;
          changedFields?: string[];
        };
      } catch (error) {
        throw classify(error);
      }
    },
    async uploadSignature(args) {
      try {
        return (await authorizedClient().mutation(signatureRef, args)) as {
          version: number;
          uploadedAt: string;
        };
      } catch (error) {
        throw classify(error);
      }
    },
    async issue(args) {
      try {
        return (await authorizedClient().mutation(issueRef, args)) as {
          reportId: string;
          version: number;
          checksum: string;
          issuedAt: string;
          hasPdf?: boolean;
          duplicate?: boolean;
        };
      } catch (error) {
        throw classify(error);
      }
    },
    async storeIssuedPdf(args) {
      try {
        return (await authorizedClient().mutation(storePdfRef, args)) as { storedAt: string };
      } catch (error) {
        throw classify(error);
      }
    },
    async listIssuedReportsPage(args) {
      try {
        return (await authorizedClient().query(pageRef, args as never)) as {
          rows: CloudIssuedReport[];
          continueCursor: string;
          isDone: boolean;
        };
      } catch (error) {
        throw classify(error);
      }
    },
    async issuedReportArtifact(reportId) {
      try {
        return (await authorizedClient().query(artifactRef, {
          reportId,
        })) as CloudIssuedReportArtifact;
      } catch (error) {
        throw classify(error);
      }
    },
    async listReportFields(args) {
      try {
        return (await authorizedClient().query(listFieldsRef, args)) as never;
      } catch (error) {
        throw classify(error);
      }
    },
    async listHeadSignatures(classId) {
      try {
        return (await authorizedClient().query(listSignaturesRef, {
          classId,
        })) as SignatureRecord[];
      } catch (error) {
        throw classify(error);
      }
    },
    async recordSbaImport(args) {
      try {
        return (await authorizedClient().mutation(recordImportRef, args)) as {
          recordedAt: string;
          duplicate: boolean;
        };
      } catch (error) {
        throw classify(error);
      }
    },
  };
}
