import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import { ConvexError } from 'convex/values';
import type { Workspace } from '../domain/types';
import {
  CloudAuthError,
  CloudConflictError,
  CloudTransientError,
  type CloudGateway,
  type PullResult,
  type PushInput,
  type PushResult,
} from '../offline/syncEngine';
import { getGoogleIdToken } from './googleIdentity';

const pushRef = makeFunctionReference<'mutation'>('sync:pushWorkspace');
const pullRef = makeFunctionReference<'query'>('sync:pullWorkspace');

function classify(error: unknown): Error {
  if (error instanceof ConvexError) {
    const data = error.data as { code?: string; message?: string; serverRevision?: number };
    if (data?.code === 'CONFLICT') {
      return new CloudConflictError(data.message ?? 'Cloud conflict.', data.serverRevision ?? 0);
    }
    if (data?.code === 'UNAUTHENTICATED') return new CloudAuthError(data.message);
    return new Error(data?.message ?? 'Cloud request failed.');
  }
  if (
    error instanceof Error &&
    /network|fetch|timeout|503|500|502|504|unavailable/i.test(error.message)
  ) {
    return new CloudTransientError(error.message);
  }
  return error instanceof Error ? error : new Error('Cloud request failed.');
}

/** Null until VITE_CONVEX_URL is configured. The app stays usable offline. */
export function createConvexGateway(): CloudGateway | null {
  const url = import.meta.env.VITE_CONVEX_URL;
  if (!url) return null;
  const client = new ConvexHttpClient(url);

  const authenticate = () => {
    const token = getGoogleIdToken();
    if (!token) throw new CloudAuthError('Sign in with Google to use cloud sync.');
    client.setAuth(token);
  };

  return {
    async push(input: PushInput): Promise<PushResult> {
      authenticate();
      try {
        return (await client.mutation(pushRef, {
          clientId: input.clientId,
          operationId: input.operationId,
          baseRevision: input.baseRevision,
          workspaceJson: input.workspaceJson,
          changes: input.changes,
        })) as PushResult;
      } catch (error) {
        throw classify(error);
      }
    },
    async pull(clientId: string): Promise<PullResult> {
      authenticate();
      try {
        const result = (await client.query(pullRef, { clientId })) as {
          revision: number;
          workspace: Workspace;
        };
        return result;
      } catch (error) {
        throw classify(error);
      }
    },
  };
}
