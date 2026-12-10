import { createContext, useContext, type ReactNode } from 'react';

const Ctx = createContext<((itemId: string) => void) | null>(null);

/** Lets any sheet block open the "feat choices" dialog for a sheet feat (provided once in App). */
export function FeatChoicesProvider({ open, children }: { open: (itemId: string) => void; children: ReactNode }) {
  return <Ctx.Provider value={open}>{children}</Ctx.Provider>;
}

/** Null outside the app (component tests): the "Choose" badge then does not show. */
export function useOpenFeatChoices(): ((itemId: string) => void) | null {
  return useContext(Ctx);
}
