import { createContext } from 'react';
import type { Tutorial, TutorialProgress } from './types';

export interface TutorialValue {
  active: Tutorial | null;
  stepIndex: number;
  progress: TutorialProgress;
  showWelcome: boolean;
  start: (id: string, from?: number) => void;
  next: () => void;
  previous: () => void;
  close: () => void;
  skip: () => void;
  dismissWelcome: (options: { startTour?: boolean }) => void;
  completed: (id: string) => boolean;
  lastStep: (id: string) => number;
  resetAll: () => void;
}

export const TutorialContext = createContext<TutorialValue | null>(null);
