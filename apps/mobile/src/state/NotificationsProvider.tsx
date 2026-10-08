import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { AppState } from "react-native";
import { LIST_POLL_MS } from "../services/messaging/index.ts";
import { notificationsApi, type UnreadCounts } from "../services/notifications/index.ts";
import { useSession } from "./SessionProvider.tsx";

interface NotificationsContextValue {
  /** Non lus confirmés par l'API ; zéro tant qu'ils ne sont pas connus. */
  counts: UnreadCounts;
  /** Relecture immédiate (après lecture d'une conversation ou d'une notification). */
  refresh: () => void;
}

const EMPTY: UnreadCounts = { unread: 0, unreadMessages: 0 };
const NotificationsContext = createContext<NotificationsContextValue>({
  counts: EMPTY,
  refresh: () => undefined,
});

/**
 * Compteurs de notifications non lues (§9.2) du compte connecté : relus toutes les 20 s, au retour de l'application
 * au premier plan et à la demande (temps réel par actualisation périodique, D-005 : lot ultérieur). Erreur réseau :
 * dernière valeur connue conservée ; session expirée : gérée par les écrans.
 */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { state } = useSession();
  const token = state.status === "signedIn" ? state.token : null;
  const [counts, setCounts] = useState<UnreadCounts>(EMPTY);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((value) => value + 1), []);

  useEffect(() => {
    if (token === null) {
      setCounts(EMPTY);
      return;
    }
    let cancelled = false;
    void notificationsApi.unread(token).then((result) => {
      if (!cancelled && result.ok) setCounts(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [token, tick]);

  useEffect(() => {
    if (token === null) return;
    const timer = setInterval(refresh, LIST_POLL_MS);
    const subscription = AppState.addEventListener("change", (status) => {
      if (status === "active") refresh();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [token, refresh]);

  const value = useMemo(() => ({ counts, refresh }), [counts, refresh]);
  return <NotificationsContext value={value}>{children}</NotificationsContext>;
}

export function useNotificationCounts(): NotificationsContextValue {
  return use(NotificationsContext);
}
