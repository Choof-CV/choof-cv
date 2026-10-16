import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { authApi, type SessionGrant } from "../services/auth/index.ts";
import {
  endSession,
  restoreSession,
  startSession,
  type SessionState,
} from "../services/auth/session.ts";
import { secureTokenStore } from "../services/auth/tokenStorage.ts";
import { notificationsApi } from "../services/notifications/index.ts";
import { devicePush, registerPush, unregisterPush } from "../services/push/index.ts";
import { loadNotifications } from "../services/push/notificationsModule.ts";
import { Platform } from "react-native";

export type { SessionState } from "../services/auth/session.ts";

interface SessionContextValue {
  state: SessionState;
  /** Ouvre la session après vérification ou connexion (jeton rangé dans le trousseau). */
  signIn: (grant: SessionGrant) => Promise<void>;
  /**
   * Ferme la session : `logout` (choix de l'utilisateur, révocation côté API) ou `expired` (l'API a refusé
   * le jeton : message affiché à l'accueil). L'appareil est nettoyé dans les deux cas.
   */
  signOut: (reason?: "logout" | "expired") => Promise<void>;
  /** Nouvel essai de restauration quand l'API était injoignable au démarrage. */
  retryRestore: () => void;
  /** Accès à l'accueil sans session, le jeton restant enregistré pour le prochain démarrage. */
  continueSignedOut: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: "restoring" });
  const [attempt, setAttempt] = useState(0);
  const stateRef = useRef(state);
  stateRef.current = state;
  const closing = useRef(false);
  /** Jeton push de l'appareil enregistré pour la session (retiré à la déconnexion). */
  const deviceToken = useRef<string | null>(null);
  const sessionToken = state.status === "signedIn" ? state.token : null;

  // Notifications push (§9.2) : appareil enregistré pour chaque session ouverte (hors Expo Go, D-015).
  useEffect(() => {
    if (sessionToken === null) return;
    let cancelled = false;
    let subscription: { remove(): void } | undefined;
    void registerPush(devicePush, notificationsApi, sessionToken).then((outcome) => {
      if (!cancelled && outcome.status === "registered") deviceToken.current = outcome.deviceToken;
    });
    // A native token can rotate while the current session remains open.
    if (devicePush.supported())
      void loadNotifications()
        .then((Notifications) => {
          if (!Notifications || cancelled) return;
          subscription = Notifications.addPushTokenListener((native) => {
            if (cancelled || typeof native.data !== "string") return;
            const nextToken = native.data;
            const previous = deviceToken.current;
            void notificationsApi
              .registerDevice(sessionToken, Platform.OS === "ios" ? "IOS" : "ANDROID", nextToken)
              .then(async (result) => {
                if (!result.ok || cancelled) return;
                deviceToken.current = nextToken;
                if (previous && previous !== nextToken)
                  await unregisterPush(notificationsApi, sessionToken, previous);
              })
              .catch(() => undefined);
          });
        })
        .catch(() => undefined);
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [sessionToken]);

  // Restauration automatique au démarrage (et à chaque nouvel essai) : jeton enregistré → `/v1/auth/me`.
  useEffect(() => {
    let cancelled = false;
    void restoreSession(secureTokenStore, authApi).then((next) => {
      if (!cancelled) {
        setState(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const signIn = useCallback(async (grant: SessionGrant) => {
    const { state: next } = await startSession(secureTokenStore, grant);
    setState(next);
  }, []);

  const signOut = useCallback(async (reason: "logout" | "expired" = "logout") => {
    const current = stateRef.current;
    // Plusieurs écrans peuvent signaler la même expiration : une seule fermeture.
    if (current.status !== "signedIn" || closing.current) {
      return;
    }
    closing.current = true;
    try {
      if (reason === "logout")
        await unregisterPush(notificationsApi, current.token, deviceToken.current);
      deviceToken.current = null;
      setState(await endSession(secureTokenStore, authApi, current.token, reason));
    } finally {
      closing.current = false;
    }
  }, []);

  const retryRestore = useCallback(() => {
    setState({ status: "restoring" });
    setAttempt((value) => value + 1);
  }, []);

  const continueSignedOut = useCallback(() => {
    setState({ status: "signedOut" });
  }, []);

  const value = useMemo(
    () => ({ state, signIn, signOut, retryRestore, continueSignedOut }),
    [state, signIn, signOut, retryRestore, continueSignedOut],
  );
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession(): SessionContextValue {
  const context = use(SessionContext);
  if (context === null) {
    throw new Error("useSession doit être utilisé sous SessionProvider");
  }
  return context;
}
