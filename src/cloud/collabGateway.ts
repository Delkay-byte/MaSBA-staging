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
const bootstrapRef = makeFunctionReference<'mutation'>('users:bootstrap');
const inviteRef = makeFunctionReference<'mutation'>('invitations:invite');
const assignRef = makeFunctionReference<'mutation'>('subjects:assignTeacher');
const reserveAdmissionRef = makeFunctionReference<'mutation'>('admissionNumbers:reserve');
const noticesRef = makeFunctionReference<'query'>('notifications:listMine');
const meRef = makeFunctionReference<'query'>('users:me');

/** Identity used to scope device-local state (never a display name). */
export interface NotificationIdentity {
  userId: string;
  email: string | null;
}
const messagesRef = makeFunctionReference<'query'>('messages:list');
const sendMessageRef = makeFunctionReference<'mutation'>('messages:send');
const finalizeSubjectRef = makeFunctionReference<'mutation'>('results:finalizeSubject');
const finalizeOverallRef = makeFunctionReference<'mutation'>('results:finalizeOverall');
const reopenFinalizationRef = makeFunctionReference<'mutation'>('results:reopen');
const handoversRef = makeFunctionReference<'query'>('handovers:listForClass');
const initiateHandoverRef = makeFunctionReference<'mutation'>('handovers:initiate');
const acceptHandoverRef = makeFunctionReference<'mutation'>('handovers:accept');
const cancelHandoverRef = makeFunctionReference<'mutation'>('handovers:cancel');

export interface SharedClass {
  classId: string;
  clientId: string;
  name: string;
  level: string;
  termName: string;
  role: 'class_teacher' | 'subject_teacher' | 'viewer';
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
  role: 'subject_teacher' | 'viewer';
  expiresAt: string;
}

export interface ClassMember {
  userId: string;
  name: string;
  email: string;
  role: 'class_teacher' | 'subject_teacher' | 'viewer';
  status: 'active' | 'invited' | 'revoked';
}

export interface Notice {
  id: string;
  kind:
    'invitation' | 'handover' | 'message' | 'submission' | 'finalization' | 'subject-finalization';
  title: string;
  detail: string;
  route: string;
  at: string;
}

export interface ChatMessage {
  id: string;
  body: string;
  createdAt: string;
  senderUserId: string;
  senderName: string;
  mine: boolean;
}

export interface Handover {
  _id: string;
  classId: string;
  fromUserId: string;
  toUserId: string;
  status: 'pending' | 'accepted' | 'cancelled' | 'superseded';
  previousTeacherDisposition: 'subject_teacher' | 'viewer' | 'revoke';
  retainedSubjectIds: string[];
  note?: string;
  initiatedAt: string;
  acceptedAt?: string;
  cancelledAt?: string;
  fromName: string;
  fromEmail: string;
  toName: string;
  toEmail: string;
  canCancel: boolean;
  canAccept: boolean;
}

export interface CollabGateway {
  handovers(classId: string): Promise<Handover[]>;
  initiateHandover(input: {
    classId: string;
    toEmail: string;
    previousTeacherDisposition: 'subject_teacher' | 'viewer' | 'revoke';
    retainedSubjectClientIds?: string[];
    note?: string;
  }): Promise<string>;
  acceptHandover(handoverId: string): Promise<string>;
  cancelHandover(handoverId: string): Promise<void>;
  /** Authoritative identity of the signed-in account; null when signed out. */
  me(): Promise<NotificationIdentity | null>;
  notifications(): Promise<Notice[]>;
  messages(classId: string): Promise<ChatMessage[]>;
  sendMessage(classId: string, body: string): Promise<string>;
  bootstrap(): Promise<void>;
  apply(operations: CollabOperation[]): Promise<CollabApplyResult[]>;
  classes(): Promise<SharedClass[]>;
  progress(classId: string): Promise<ClassProgress>;
  revoke(classId: string, userId: string): Promise<void>;
  invitations(): Promise<PendingInvitation[]>;
  accept(invitationId: string): Promise<string>;
  members(classId: string): Promise<ClassMember[]>;
  invite(
    classId: string,
    email: string,
    role: 'subject_teacher' | 'viewer',
    permissions: { view: boolean; enterMarks: boolean; edit: boolean; finalize: boolean },
  ): Promise<string>;
  assignTeacher(
    subjectId: string,
    teacherUserId: string,
    canEnterMarks: boolean,
    canFinalize: boolean,
  ): Promise<void>;
  finalizeSubject(subjectId: string, note?: string): Promise<void>;
  finalizeOverall(classId: string, note?: string): Promise<void>;
  reopenFinalization(finalizationId: string, note: string): Promise<void>;
  reserveAdmissionNumbers(
    prefix: string,
    dateKey: string,
    count: number,
  ): Promise<{ admissionNumbers: string[]; prefix: string; dateKey: string }>;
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
    async bootstrap() {
      authenticate();
      try {
        await client.mutation(bootstrapRef, {});
      } catch (error) {
        throw classify(error);
      }
    },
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
    async invite(classId, email, role, permissions) {
      authenticate();
      try {
        return (await client.mutation(inviteRef, {
          classId: classId as never,
          email,
          role,
          permissions,
        })) as string;
      } catch (error) {
        throw classify(error);
      }
    },
    async assignTeacher(subjectId, teacherUserId, canEnterMarks, canFinalize) {
      authenticate();
      try {
        await client.mutation(assignRef, {
          subjectId: subjectId as never,
          teacherUserId: teacherUserId as never,
          canEnterMarks,
          canFinalize,
        });
      } catch (error) {
        throw classify(error);
      }
    },
    async finalizeSubject(subjectId, note) {
      authenticate();
      try {
        await client.mutation(finalizeSubjectRef, {
          subjectId: subjectId as never,
          ...(note ? { note } : {}),
        });
      } catch (error) {
        throw classify(error);
      }
    },
    async finalizeOverall(classId, note) {
      authenticate();
      try {
        await client.mutation(finalizeOverallRef, {
          classId: classId as never,
          ...(note ? { note } : {}),
        });
      } catch (error) {
        throw classify(error);
      }
    },
    async reopenFinalization(finalizationId, note) {
      authenticate();
      try {
        await client.mutation(reopenFinalizationRef, {
          finalizationId: finalizationId as never,
          note,
        });
      } catch (error) {
        throw classify(error);
      }
    },
    async reserveAdmissionNumbers(prefix, dateKey, count) {
      authenticate();
      try {
        return (await client.mutation(reserveAdmissionRef, {
          prefix,
          dateKey,
          count,
        })) as { admissionNumbers: string[]; prefix: string; dateKey: string };
      } catch (error) {
        throw classify(error);
      }
    },
    async me() {
      // A null token means "signed out or unknown", never an identity.
      const token = getGoogleIdToken();
      if (!token) return null;
      try {
        client.setAuth(token);
        const row = (await client.query(meRef, {})) as {
          userId: string;
          email: string | null;
        } | null;
        return row ? { userId: row.userId, email: row.email ?? null } : null;
      } catch (error) {
        throw classify(error);
      }
    },
    async notifications() {
      authenticate();
      try {
        return (await client.query(noticesRef, {})) as Notice[];
      } catch (error) {
        throw classify(error);
      }
    },
    async messages(classId) {
      authenticate();
      try {
        return (await client.query(messagesRef, {
          classId: classId as never,
        })) as ChatMessage[];
      } catch (error) {
        throw classify(error);
      }
    },
    async sendMessage(classId, body) {
      authenticate();
      try {
        return (await client.mutation(sendMessageRef, {
          classId: classId as never,
          body,
        })) as string;
      } catch (error) {
        throw classify(error);
      }
    },
    async handovers(classId) {
      authenticate();
      try {
        return (await client.query(handoversRef, {
          classId: classId as never,
        })) as Handover[];
      } catch (error) {
        throw classify(error);
      }
    },
    async initiateHandover(input) {
      authenticate();
      try {
        return (await client.mutation(initiateHandoverRef, {
          classId: input.classId as never,
          toEmail: input.toEmail,
          previousTeacherDisposition: input.previousTeacherDisposition,
          ...(input.retainedSubjectClientIds
            ? { retainedSubjectClientIds: input.retainedSubjectClientIds }
            : {}),
          ...(input.note ? { note: input.note } : {}),
        })) as string;
      } catch (error) {
        throw classify(error);
      }
    },
    async acceptHandover(handoverId) {
      authenticate();
      try {
        return (await client.mutation(acceptHandoverRef, {
          handoverId: handoverId as never,
        })) as string;
      } catch (error) {
        throw classify(error);
      }
    },
    async cancelHandover(handoverId) {
      authenticate();
      try {
        await client.mutation(cancelHandoverRef, { handoverId: handoverId as never });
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
