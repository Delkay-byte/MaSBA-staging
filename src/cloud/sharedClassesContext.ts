import { createContext } from 'react';
import type { ClassProgress, PendingInvitation, SharedClass } from './collabGateway';
import type { NotificationIdentity } from './collabGateway';

export type SharedClassesStatus =
  | 'local-only'
  | 'loading'
  | 'ready'
  | 'empty'
  | 'invitation'
  | 'sign-in-required'
  | 'session-expired'
  | 'offline'
  | 'permission'
  | 'error';

export interface SharedClassesValue {
  status: SharedClassesStatus;
  loading: boolean;
  classes: SharedClass[];
  invitations: PendingInvitation[];
  progressByClassId: Record<string, ClassProgress>;
  progressLoading: Record<string, boolean>;
  me: NotificationIdentity | null;
  error: string | null;
  refresh: (options?: { force?: boolean }) => Promise<void>;
}

export const SharedClassesContext = createContext<SharedClassesValue | null>(null);
