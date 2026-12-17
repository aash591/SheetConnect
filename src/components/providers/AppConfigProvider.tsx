'use client';

import { createContext, useContext, useEffect, type ReactNode } from 'react';

interface RuntimeAppConfig {
  appName: string;
}

const AppConfigContext = createContext<RuntimeAppConfig>({
  appName: 'SheetConnect',
});

export function AppConfigProvider({
  appName,
  children,
}: RuntimeAppConfig & { children: ReactNode }) {
  useEffect(() => {
    document.title = appName;
  }, [appName]);

  return (
    <AppConfigContext.Provider value={{ appName }}>
      {children}
    </AppConfigContext.Provider>
  );
}

export function useAppConfig(): RuntimeAppConfig {
  return useContext(AppConfigContext);
}
