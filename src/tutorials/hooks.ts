import { useContext } from 'react';
import { TutorialContext, type TutorialValue } from './context';

export function useTutorial(): TutorialValue {
  const value = useContext(TutorialContext);
  if (!value) throw new Error('TutorialProvider is missing.');
  return value;
}
