import { useEffect, useState } from 'react';
import { Modal } from '../components/ui';
import { useToast } from './hooks';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISSED_KEY = 'masba.install.dismissed';
const RELEASE = import.meta.env.VITE_APP_RELEASE ?? 'dev';

function dismissedForThisRelease(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === RELEASE;
  } catch {
    return false;
  }
}

function rememberDismissal(): void {
  try {
    localStorage.setItem(DISMISSED_KEY, RELEASE);
  } catch {
    // Private browsing can block storage; the prompt stays closed this session.
  }
}

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** Platform guidance shown only where the native install event is unavailable. */
export function InstallGuidance() {
  const standalone = isStandalone();
  const iOS = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);
  if (standalone)
    return <p className="muted small">MaSBA is already running as an installed app.</p>;
  if (iOS) {
    return (
      <p className="muted small">
        On iPhone or iPad, open this page in Safari, tap the Share button, then choose Add to Home
        Screen. MaSBA cannot trigger that action from a web page.
      </p>
    );
  }
  return (
    <p className="muted small">
      This browser does not offer an in-app install button. In Chrome, open the browser menu and
      choose Install app or Add to Home screen. Your records stay on this device either way.
    </p>
  );
}

/** Captures beforeinstallprompt and shows MaSBA's own accessible prompt. */
export function InstallPrompt() {
  const toast = useToast();
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [open, setOpen] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [standalone, setStandalone] = useState(isStandalone);

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
      if (!isStandalone() && !dismissedForThisRelease()) setOpen(true);
    };
    const onInstalled = () => {
      setInstalled(true);
      setOpen(false);
    };
    const onModeChange = () => setStandalone(isStandalone());
    const media = window.matchMedia?.('(display-mode: standalone)');
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    media?.addEventListener?.('change', onModeChange);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      media?.removeEventListener?.('change', onModeChange);
    };
  }, []);

  const install = async () => {
    if (!deferred) return;
    setOpen(false);
    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      setDeferred(null);
      if (choice.outcome === 'accepted') {
        setInstalled(true);
        toast('MaSBA was installed.', 'success');
      } else {
        rememberDismissal();
      }
    } catch {
      // The browser owns installation; never claim success on an exception.
      toast('The browser could not complete the installation.', 'warning');
    }
  };

  const notNow = () => {
    rememberDismissal();
    setOpen(false);
  };

  if (installed || standalone) return null;
  return (
    <Modal
      open={open && deferred !== null}
      title="Install MaSBA"
      description="Install MaSBA on this device to open it from your home screen, work offline and avoid typing the address each time."
      onClose={notNow}
      footer={
        <>
          <button className="btn btn-ghost" onClick={notNow} type="button">
            Not now
          </button>
          <button className="btn btn-primary" onClick={() => void install()} type="button">
            Install
          </button>
        </>
      }
    >
      <p className="muted small">
        Your current records stay exactly where they are. Installation does not move, copy or clear
        data, and you can still use MaSBA in the browser.
      </p>
    </Modal>
  );
}
