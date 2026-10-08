import type { ReactNode } from "react";
import { ToastProvider } from "../components/index.ts";
import { LanguageProvider } from "./LanguageProvider.tsx";
import { NotificationsProvider } from "./NotificationsProvider.tsx";
import { SessionProvider } from "./SessionProvider.tsx";

// État global minimal : langue (+ sens d'écriture), session et messages éphémères. Le thème est statique
// (src/theme/tokens.ts, thème clair imposé dans app.json) : aucun état n'est nécessaire.
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <LanguageProvider>
      <SessionProvider>
        <NotificationsProvider>
          <ToastProvider>{children}</ToastProvider>
        </NotificationsProvider>
      </SessionProvider>
    </LanguageProvider>
  );
}
