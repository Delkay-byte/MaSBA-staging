import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TutorialContext, type TutorialValue } from './context';
import { findTutorial } from './content';
import { loadProgress, saveProgress, teacherStorageKey } from './store';
import type { TutorialProgress } from './types';
import { TutorialOverlay } from './TutorialOverlay';

export function TutorialProvider({
  teacherName,
  teacherEmail,
  children,
}: {
  teacherName?: string | null;
  teacherEmail?: string | null;
  children: ReactNode;
}) {
  const storageKey = useMemo(
    () => teacherStorageKey({ name: teacherName, email: teacherEmail }),
    [teacherName, teacherEmail],
  );
  const [progress, setProgress] = useState<TutorialProgress>(() => loadProgress(storageKey));
  const [activeId, setActiveId] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [welcomeDismissed, setWelcomeDismissed] = useState(false);
  const previousKey = useRef(storageKey);

  // The teacher name can be filled in mid-session (for example by an import).
  // Carry the existing progress to the new record instead of showing the
  // welcome again for a teacher who already handled it.
  useEffect(() => {
    const oldKey = previousKey.current;
    if (oldKey !== storageKey) {
      const previous = loadProgress(oldKey);
      const current = loadProgress(storageKey);
      if (!current.seenWelcome && previous.seenWelcome) saveProgress(storageKey, previous);
      previousKey.current = storageKey;
    }
    const loaded = loadProgress(storageKey);
    setProgress(loaded);
    setActiveId(null);
    setWelcomeDismissed(loaded.seenWelcome);
  }, [storageKey]);

  const commit = useCallback(
    (next: TutorialProgress) => {
      setProgress(next);
      saveProgress(storageKey, next);
    },
    [storageKey],
  );

  const active = activeId ? (findTutorial(activeId) ?? null) : null;

  const start = useCallback(
    (id: string, from?: number) => {
      const tutorial = findTutorial(id);
      if (!tutorial) return;
      setActiveId(id);
      setStepIndex(
        Math.min(Math.max(from ?? progress.lastStep[id] ?? 0, 0), tutorial.steps.length - 1),
      );
      setWelcomeDismissed(true);
    },
    [progress.lastStep],
  );

  const recordStep = useCallback(
    (id: string, index: number) => {
      commit({ ...progress, lastStep: { ...progress.lastStep, [id]: index } });
    },
    [commit, progress],
  );

  const next = useCallback(() => {
    if (!active) return;
    if (stepIndex >= active.steps.length - 1) {
      commit({
        ...progress,
        completed: progress.completed.includes(active.id)
          ? progress.completed
          : [...progress.completed, active.id],
        lastStep: { ...progress.lastStep, [active.id]: 0 },
      });
      setActiveId(null);
      return;
    }
    const index = stepIndex + 1;
    setStepIndex(index);
    recordStep(active.id, index);
  }, [active, stepIndex, commit, progress, recordStep]);

  const previous = useCallback(() => {
    if (!active) return;
    const index = Math.max(0, stepIndex - 1);
    setStepIndex(index);
    recordStep(active.id, index);
  }, [active, stepIndex, recordStep]);

  const close = useCallback(() => {
    if (active) recordStep(active.id, stepIndex);
    setActiveId(null);
  }, [active, stepIndex, recordStep]);

  const skip = useCallback(() => {
    if (active) {
      commit({
        ...progress,
        dismissed: progress.dismissed.includes(active.id)
          ? progress.dismissed
          : [...progress.dismissed, active.id],
      });
    }
    setActiveId(null);
  }, [active, commit, progress]);

  const dismissWelcome = useCallback(
    (options: { startTour?: boolean }) => {
      setWelcomeDismissed(true);
      commit({ ...progress, seenWelcome: true });
      if (options.startTour) start('app-tour', 0);
    },
    [commit, progress, start],
  );

  const resetAll = useCallback(() => {
    const fresh: TutorialProgress = {
      completed: [],
      lastStep: {},
      seenWelcome: false,
      dismissed: [],
      updatedAt: new Date().toISOString(),
    };
    commit(fresh);
    setWelcomeDismissed(false);
    setActiveId(null);
  }, [commit]);

  const value: TutorialValue = {
    active,
    stepIndex,
    progress,
    showWelcome: !progress.seenWelcome && !welcomeDismissed && !active,
    start,
    next,
    previous,
    close,
    skip,
    dismissWelcome,
    completed: (id) => progress.completed.includes(id),
    lastStep: (id) => progress.lastStep[id] ?? 0,
    resetAll,
  };

  return (
    <TutorialContext.Provider value={value}>
      {children}
      {active ? <TutorialOverlay /> : null}
    </TutorialContext.Provider>
  );
}
