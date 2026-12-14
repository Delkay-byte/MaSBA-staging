import { createContext } from 'react';
import type { SyncEngine } from './syncEngine';
import type { CollabEngine, CollabState } from './collabEngine';
import type { SyncState } from './types';

export interface SyncValue {
  engine: SyncEngine;
  state: SyncState;
  collab: CollabEngine;
  collabState: CollabState;
}

export const SyncContext = createContext<SyncValue | null>(null);
