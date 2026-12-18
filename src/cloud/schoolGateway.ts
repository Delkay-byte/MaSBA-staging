import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import { getGoogleIdToken } from './googleIdentity';

const identityRef = makeFunctionReference<'query'>('schools:schoolIdentity');
const saveRef = makeFunctionReference<'mutation'>('schools:saveSchoolIdentity');
const rankingPolicyRef = makeFunctionReference<'mutation'>('schools:setRankingPolicy');

function client(): ConvexHttpClient | null {
  const url = import.meta.env.VITE_CONVEX_URL;
  if (!url) return null;
  const http = new ConvexHttpClient(url);
  const token = getGoogleIdToken();
  if (token) http.setAuth(token);
  return http;
}

export type SchoolRankingPolicy = 'weighted_average' | 'sum_of_subject_totals';

export interface SchoolIdentity {
  schoolName: string;
  schoolSubheading: string;
  rankingPolicy?: SchoolRankingPolicy;
}

export interface SchoolGateway {
  configured: boolean;
  load(classId: string): Promise<SchoolIdentity | null>;
  save(args: SchoolIdentity & { classId: string; operationId: string }): Promise<void>;
  saveRankingPolicy(args: {
    classId: string;
    rankingPolicy: SchoolRankingPolicy;
    reason?: string;
    operationId: string;
  }): Promise<void>;
}

/** Backend copy of the school identity. The local settings stay the offline cache. */
export function createSchoolGateway(): SchoolGateway {
  return {
    configured: Boolean(import.meta.env.VITE_CONVEX_URL),
    async load(classId) {
      const http = client();
      if (!http) return null;
      const row = await http.query(identityRef, { classId });
      if (!row) return null;
      return {
        schoolName: row.schoolName,
        schoolSubheading: row.schoolSubheading,
        rankingPolicy:
          row.rankingPolicy === 'sum_of_subject_totals'
            ? 'sum_of_subject_totals'
            : 'weighted_average',
      };
    },
    async save(args) {
      const http = client();
      if (!http) throw new Error('Cloud school identity is not configured.');
      await http.mutation(saveRef, args);
    },
    async saveRankingPolicy(args) {
      const http = client();
      if (!http) throw new Error('Cloud school profile is not configured.');
      await http.mutation(rankingPolicyRef, args);
    },
  };
}
