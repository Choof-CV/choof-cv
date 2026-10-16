import { createContext, type ReactNode, useContext } from "react";

/**
 * Accent de couleur d'une zone de l'interface. L'application est en noir et blanc ; seuls les écrans et éléments des
 * Speed Meetings passent en rouge (choix d'Omar du 17/10/2026) : boutons, pastilles, entrée du fil. Les composants
 * (Button, Badge, IconButton) lisent l'accent de la zone où ils sont placés.
 */
export type Accent = "default" | "speedMeeting";

const AccentContext = createContext<Accent>("default");

/** Tout ce qui est placé dedans prend l'accent rouge des Speed Meetings. */
export function SpeedMeetingAccent({ children }: { children: ReactNode }) {
  return <AccentContext.Provider value="speedMeeting">{children}</AccentContext.Provider>;
}

export function useAccent(): Accent {
  return useContext(AccentContext);
}
