import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import { getGoogleIdToken } from './googleIdentity';
import { fetchVerifiedPdf, sha256HexBytes } from '../lib/issuedPdf';

const issueRef = makeFunctionReference<'mutation'>('orderOfMerit:issueOrderOfMerit');
const listRef = makeFunctionReference<'query'>('orderOfMerit:listOrderOfMerit');
const uploadUrlRef = makeFunctionReference<'mutation'>(
  'orderOfMerit:generateOrderOfMeritPdfUploadUrl',
);
const pdfRef = makeFunctionReference<'query'>('orderOfMerit:issuedOrderOfMeritPdf');

function client(): ConvexHttpClient | null {
  const url = import.meta.env.VITE_CONVEX_URL;
  if (!url) return null;
  const http = new ConvexHttpClient(url);
  const token = getGoogleIdToken();
  if (token) http.setAuth(token);
  return http;
}

export interface CloudOrderOfMeritIssue {
  issueId: string;
  version: number;
  previousIssueId: string | null;
  classId: string;
  termId: string;
  issueDate: string;
  snapshotJson: string;
  checksum: string;
  pdfChecksum: string | null;
  templateVersion: string;
  resultSignature: string;
  reason: string | null;
  issuedAt: string;
  issuedBy: string;
}

export interface OrderOfMeritGateway {
  configured: boolean;
  issue(args: {
    classId: string;
    termId: string;
    issueDate: string;
    snapshotJson: string;
    templateVersion: string;
    resultSignature: string;
    pdfStorageId: string;
    pdfChecksum: string;
    previousIssueId?: string;
    reason?: string;
    operationId: string;
  }): Promise<{
    duplicate: boolean;
    issueId: string;
    version: number;
    checksum: string;
    pdfChecksum: string;
    issuedAt: string;
  }>;
  list(classId: string): Promise<CloudOrderOfMeritIssue[]>;
  uploadPdf(args: {
    classId: string;
    bytes: Uint8Array;
  }): Promise<{ storageId: string; checksum: string }>;
  fetchIssuedPdf(
    issueId: string,
  ): Promise<{ bytes: Uint8Array; checksum: string; version: number }>;
}

export function createOrderOfMeritGateway(): OrderOfMeritGateway {
  return {
    configured: Boolean(import.meta.env.VITE_CONVEX_URL),
    async issue(args) {
      const http = client();
      if (!http) throw new Error('Cloud Order of Merit is not configured.');
      return http.mutation(issueRef, args);
    },
    async list(classId) {
      const http = client();
      if (!http) return [];
      return http.query(listRef, { classId }) as Promise<CloudOrderOfMeritIssue[]>;
    },
    async uploadPdf(args) {
      const http = client();
      if (!http) throw new Error('Cloud Order of Merit is not configured.');
      const uploadUrl = (await http.mutation(uploadUrlRef, { classId: args.classId })) as string;
      const response = await fetch(uploadUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf' },
        body: new Blob([args.bytes as unknown as BlobPart], { type: 'application/pdf' }),
      });
      if (!response.ok) throw new Error('The PDF upload failed. Try issue again.');
      const result = (await response.json()) as { storageId?: string };
      if (!result.storageId) throw new Error('The PDF upload returned no storage reference.');
      return { storageId: result.storageId, checksum: await sha256HexBytes(args.bytes) };
    },
    async fetchIssuedPdf(issueId) {
      const http = client();
      if (!http) throw new Error('Cloud Order of Merit is not configured.');
      const row = (await http.query(pdfRef, { issueId })) as {
        url: string;
        checksum: string;
        version: number;
      };
      const bytes = await fetchVerifiedPdf(row.url, row.checksum);
      return { bytes, checksum: row.checksum, version: row.version };
    },
  };
}
