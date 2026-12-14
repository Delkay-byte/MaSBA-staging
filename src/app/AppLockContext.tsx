import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  clearPin,
  lockConfigured,
  lockTimeout,
  setLockTimeout,
  setPin,
  verifyPin,
} from '../offline/appLock';
import { createVault, lockVault, unlockVault, vaultExists } from '../offline/crypto';

interface AppLockValue {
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

const AppLockContext = createContext<AppLockValue | null>(null);

export function AppLockProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [locked, setLocked] = useState(false);
  const [timeoutMinutes, setTimeoutMinutes] = useState(15);
  const [dataUnlocked, setDataUnlocked] = useState(false);
  const [vaultPresent, setVaultPresent] = useState(false);
  const lastActivity = useRef(Date.now());

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [isConfigured, minutes, hasVault] = await Promise.all([
        lockConfigured(),
        lockTimeout(),
        vaultExists(),
      ]);
      if (cancelled) return;
      setEnabled(isConfigured);
      setLocked(isConfigured);
      setTimeoutMinutes(minutes);
      setVaultPresent(hasVault);
      setDataUnlocked(!hasVault);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const resetActivity = useCallback(() => {
    lastActivity.current = Date.now();
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const onActivity = () => {
      if (!locked) lastActivity.current = Date.now();
    };
    const check = () => {
      if (!locked && Date.now() - lastActivity.current >= timeoutMinutes * 60_000) {
        setLocked(true);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') check();
    };
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'touchstart'];
    events.forEach((event) => window.addEventListener(event, onActivity, { passive: true }));
    const timer = setInterval(check, 10_000);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      events.forEach((event) => window.removeEventListener(event, onActivity));
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, locked, timeoutMinutes]);

  const unlock = async (pin: string) => {
    if (!(await verifyPin(pin))) return false;
    resetActivity();
    setLocked(false);
    return true;
  };

  const configure = async (pin: string, minutes: number) => {
    await setPin(pin, minutes);
    setEnabled(true);
    setLocked(false);
    setTimeoutMinutes(minutes);
  };

  const disable = async (pin: string) => {
    if (!(await verifyPin(pin))) return false;
    await clearPin();
    setEnabled(false);
    setLocked(false);
    return true;
  };

  const updateTimeout = async (minutes: number) => {
    await setLockTimeout(minutes);
    setTimeoutMinutes(minutes);
  };

  const unlockData = async (passphrase: string) => {
    const ok = await unlockVault(passphrase);
    if (ok) {
      setDataUnlocked(true);
      resetActivity();
    }
    return ok;
  };

  const createDataVault = async (passphrase: string) => {
    await createVault(passphrase);
    setVaultPresent(true);
    setDataUnlocked(true);
  };

  const lockData = () => {
    lockVault();
    setDataUnlocked(false);
  };

  return (
    <AppLockContext.Provider
      value={{
        loaded,
        enabled,
        locked,
        timeoutMinutes,
        dataUnlocked,
        vaultPresent,
        unlock,
        configure,
        disable,
        updateTimeout,
        unlockData,
        createDataVault,
        lockData,
        lockNow: () => {
          if (vaultPresent) {
            lockVault();
            setDataUnlocked(false);
          }
          setLocked(true);
        },
      }}
    >
      {children}
    </AppLockContext.Provider>
  );
}

export function useAppLock(): AppLockValue {
  const value = useContext(AppLockContext);
  if (!value) throw new Error('AppLockProvider is missing.');
  return value;
}
