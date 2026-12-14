import { createContext } from 'react';
import type { WorkspaceStore } from '../data/store';

export interface AppLockValue {
  loaded: boolean;
  enabled: boolean;
  locked: boolean;
  timeoutMinutes: number;
  dataUnlocked: boolean;
  vaultPresent: boolean;
  unlock: (pin: string) => Promise<boolean>;
  configure: (pin: string, timeoutMinutes: number) => Promise<void>;
  disable: (pin: string) => Promise<boolean>;
  updateTimeout: (minutes: number) => Promise<void>;
  unlockData: (passphrase: string) => Promise<boolean>;
  createDataVault: (passphrase: string) => Promise<void>;
  lockData: () => void;
  lockNow: () => void;
}

export type PushToast = (text: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;

export const AppLockContext = createContext<AppLockValue | null>(null);
export const ToastContext = createContext<PushToast>(() => undefined);
export const StoreContext = createContext<WorkspaceStore | null>(null);
