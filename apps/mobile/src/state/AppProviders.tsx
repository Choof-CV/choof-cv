import type { ReactNode } from "react";
import { LanguageProvider } from "./LanguageProvider.tsx";
import { SessionProvider } from "./SessionProvider.tsx";

// État global minimal : langue (+ sens d'écriture) et session future. Le thème est statique
// (src/theme/tokens.ts, thème clair imposé dans app.json) : aucun état n'est nécessaire pour l'instant.
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <LanguageProvider>
      <SessionProvider>{children}</SessionProvider>
    </LanguageProvider>
  );
}
