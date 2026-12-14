import type { ReactNode } from 'react';
import type { WorkspaceStore } from '../data/store';
import { StoreContext } from './contexts';

export function WorkspaceProvider({
  store,
  children,
}: {
  store: WorkspaceStore;
  children: ReactNode;
}) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}
