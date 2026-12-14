export interface TutorialStep {
  /** CSS selector, matched against a `[data-tour="..."]` element. */
  target?: string;
  /** Route to open before looking for the target. */
  route?: string;
  title: string;
  body: string;
  /** Shown when the target is not on screen, instead of pointing nowhere. */
  fallback?: string;
}

export interface Tutorial {
  id: string;
  title: string;
  summary: string;
  audience: 'all' | 'class-teacher' | 'subject-teacher' | 'admin';
  steps: TutorialStep[];
}

export interface TutorialProgress {
  completed: string[];
  lastStep: Record<string, number>;
  seenWelcome: boolean;
  dismissed: string[];
  updatedAt: string;
}
