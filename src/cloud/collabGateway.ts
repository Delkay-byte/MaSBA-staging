import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import { ConvexError } from 'convex/values';
import { CloudAuthError } from '../offline/syncEngine';
import { getGoogleIdToken } from './googleIdentity';
import type { CollabApplyResult, CollabOperation } from '../offline/types';

const applyRef = makeFunctionReference<'mutation'>('collab:applyOperations');
const classesRef = makeFunctionReference<'query'>('collab:classesForMe');
const progressRef = makeFunctionReference<'query'>('collab:classProgress');
const revokeRef = makeFunctionReference<'mutation'>('collab:revokeMembership');
const myInvitationsRef = makeFunctionReference<'query'>('invitations:listMine');
const acceptRef = makeFunctionReference<'mutation'>('invitations:accept');
const membersRef = makeFunctionReference<'query'>('invitations:listMembers');

export interface SharedClass {
  classId: string;
  clientId: string;
  name: string;
  level: string;
  termName: string;
  role: 'owner' | 'teacher' | 'viewer';
  permissions: { view: boolean; enterMarks: boolean; edit: boolean; finalize: boolean };
  revision: number;
  updatedAt: string;
}

export interface SubjectProgress {
  subjectId: string;
  clientId: string;
  name: string;
  code: string;
  includeInOverall: boolean;
  teachers: { userId: string; name: string; canEnterMarks: boolean }[];
  learnerCount: number;
  componentCount: number;
  marksEntered: number;
  expectedMarks: number;
  completedLearners: number;
  completionPercentage: number;
  state: 'draft' | 'reviewed' | 'submitted' | 'finalized';
  submittedAt: string | null;
  submittedByName: string | null;
  lastUpdate: string;
  outstandingCorrections: number;
  finalized: boolean;
}

export interface ClassProgress {
  classId: string;
  learnerCount: number;
  subjects: SubjectProgress[];
  overallFinalized: boolean;
}

export interface PendingInvitation {
  _id: string;
  className: string;
  inviterName: string;
  role: 'teacher' | 'viewer';
  expiresAt: string;
}

export interface ClassMember {
  userId: string;
  name: string;
  email: string;
  role: 'owner' | 'teacher' | 'viewer';
  status: 'active' | 'invited' | 'revoked';
}

export interface CollabGateway {
  apply(operations: CollabOperation[]): Promise<CollabApplyResult[]>;
  classes(): Promise<SharedClass[]>;
  progress(classId: string): Promise<ClassProgress>;
  revoke(classId: string, userId: string): Promise<void>;
  invitations(): Promise<PendingInvitation[]>;
  accept(invitationId: string): Promise<string>;
  members(classId: string): Promise<ClassMember[]>;
}

function classify(error: unknown): Error {
  if (error instanceof ConvexError) {
    const data = error.data as { code?: string; message?: string };
    if (data?.code === 'UNAUTHENTICATED') return new CloudAuthError(data.message);
    return new Error(data?.message ?? 'Cloud request failed.');
  }
  return error instanceof Error ? error : new Error('Cloud request failed.');
}

/** Null when VITE_CONVEX_URL is not configured, so the app stays usable offline. */
export function createCollabGateway(): CollabGateway | null {
  const url = import.meta.env.VITE_CONVEX_URL;
  if (!url) return null;
  const client = new ConvexHttpClient(url);
  const authenticate = () => {
    const token = getGoogleIdToken();
    if (!token) throw new CloudAuthError('Sign in with Google to use shared classes.');
    client.setAuth(token);
  };
  return {
    async apply(operations) {
      authenticate();
      try {
        return (await client.mutation(applyRef, {
          operations: operations as never,
        })) as CollabApplyResult[];
      } catch (error) {
        throw classify(error);
      }
    },
    async classes() {
      authenticate();
      try {
        return (await client.query(classesRef, {})) as SharedClass[];
      } catch (error) {
        throw classify(error);
      }
    },
    async progress(classId) {
      authenticate();
      try {
        return (await client.query(progressRef, {
          classId: classId as never,
        })) as ClassProgress;
      } catch (error) {
        throw classify(error);
      }
    },
    async revoke(classId, userId) {
      authenticate();
      try {
        await client.mutation(revokeRef, {
          classId: classId as never,
          userId: userId as never,
        });
      } catch (error) {
        throw classify(error);
      }
    },
    async invitations() {
      authenticate();
      try {
        return (await client.query(myInvitationsRef, {})) as PendingInvitation[];
      } catch (error) {
        throw classify(error);
      }
    },
    async accept(invitationId) {
      authenticate();
      try {
        return (await client.mutation(acceptRef, {
          invitationId: invitationId as never,
        })) as string;
      } catch (error) {
        throw classify(error);
      }
    },
    async members(classId) {
      authenticate();
      try {
        return (await client.query(membersRef, {
          classId: classId as never,
        })) as ClassMember[];
      } catch (error) {
        throw classify(error);
      }
    },
  };
}
