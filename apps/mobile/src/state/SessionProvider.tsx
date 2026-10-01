import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { authApi, type SessionGrant, type User } from "../services/auth/index.ts";
import { deleteToken, loadToken, saveToken } from "../services/auth/tokenStorage.ts";

/** État de session : restauré au démarrage, jamais simulé. */
export type SessionState =
  | { status: "restoring" }
  | { status: "signedOut" }
  | { status: "signedIn"; user: User; token: string };

interface SessionContextValue {
  state: SessionState;
  /** Ouvre la session après vérification ou connexion (jeton rangé dans le trousseau). */
  signIn: (grant: SessionGrant) => Promise<void>;
  /** Révoque la session côté API (au mieux) et l'efface de l'appareil. */
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: "restoring" });

  // Restauration automatique : jeton enregistré → `/v1/auth/me`.
  useEffect(() => {
    let cancelled = false;
    const restore = async (): Promise<SessionState> => {
      const token = await loadToken();
      if (token === null) {
        return { status: "signedOut" };
      }
      const result = await authApi.me(token);
      if (result.ok) {
        return { status: "signedIn", user: result.data.user, token };
      }
      if (result.error.kind === "http" && result.error.status === 401) {
        // Session révoquée ou expirée : le jeton n'a plus de valeur.
        await deleteToken();
      }
      // API injoignable : l'utilisateur se reconnecte ; le jeton est conservé pour le prochain démarrage.
      return { status: "signedOut" };
    };
    void restore().then((next) => {
      if (!cancelled) {
        setState(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(async (grant: SessionGrant) => {
    await saveToken(grant.session.token);
    setState({ status: "signedIn", user: grant.user, token: grant.session.token });
  }, []);

  const signOut = useCallback(async () => {
    if (state.status === "signedIn") {
      // Échec réseau : la session expirera côté serveur ; l'appareil est nettoyé dans tous les cas.
      await authApi.logout(state.token);
    }
    await deleteToken();
    setState({ status: "signedOut" });
  }, [state]);

  const value = useMemo(() => ({ state, signIn, signOut }), [state, signIn, signOut]);
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession(): SessionContextValue {
  const context = use(SessionContext);
  if (context === null) {
    throw new Error("useSession doit être utilisé sous SessionProvider");
  }
  return context;
}
