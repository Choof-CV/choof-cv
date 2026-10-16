import type { AuthApi } from "./authApi.ts";
import type { Role, SessionGrant, User } from "./types.ts";

/**
 * Cycle de vie de la session (restauration, ouverture, fermeture), sans dépendance à React ni au trousseau :
 * le stockage et l'API sont injectés (trousseau et client réel dans l'app, doublures dans les tests).
 */

/** Rangement du jeton de session sur l'appareil (trousseau du système dans l'app). */
export interface TokenStore {
  load(): Promise<string | null>;
  save(token: string): Promise<void>;
  remove(): Promise<void>;
}

/** État de session : restauré au démarrage, jamais simulé. */
export type SessionState =
  | { status: "restoring" }
  /** Jeton présent mais API injoignable au démarrage : rien n'est effacé, l'utilisateur peut réessayer. */
  | { status: "unreachable" }
  /** `notice` : la session a pris fin côté serveur (expirée ou révoquée), à signaler à l'utilisateur. */
  | { status: "signedOut"; notice?: "expired" }
  | { status: "signedIn"; user: User; token: string };

/** Démarrage : jeton enregistré → `/v1/auth/me` ; seul un refus du serveur (401) efface le jeton. */
export async function restoreSession(
  store: TokenStore,
  api: Pick<AuthApi, "me">,
): Promise<SessionState> {
  let token: string | null;
  try {
    token = await store.load();
  } catch {
    token = null;
  }
  if (token === null || token === "") {
    return { status: "signedOut" };
  }
  const result = await api.me(token);
  if (result.ok) {
    return { status: "signedIn", user: result.data.user, token };
  }
  if (result.error.kind === "http" && result.error.status === 401) {
    await removeQuietly(store);
    return { status: "signedOut", notice: "expired" };
  }
  // Réseau, délai, API indisponible ou réponse inattendue : la session n'est pas jugée invalide.
  return { status: "unreachable" };
}

/**
 * Session ouverte par l'API (vérification ou connexion). Si le trousseau refuse l'écriture, la session reste
 * valable pour cette utilisation de l'app ; elle ne sera simplement pas retrouvée au prochain démarrage.
 */
export async function startSession(
  store: TokenStore,
  grant: SessionGrant,
): Promise<{ state: SessionState; persisted: boolean }> {
  let persisted = true;
  try {
    await store.save(grant.session.token);
  } catch {
    persisted = false;
  }
  return { state: { status: "signedIn", user: grant.user, token: grant.session.token }, persisted };
}

/**
 * Fin de session. Déconnexion volontaire : révocation côté API (au mieux : hors réseau, la session expirera
 * côté serveur). Session déjà refusée par l'API (`expired`) : aucun appel inutile. L'appareil est nettoyé
 * dans tous les cas.
 */
export async function endSession(
  store: TokenStore,
  api: Pick<AuthApi, "logout">,
  token: string | null,
  reason: "logout" | "expired" = "logout",
): Promise<SessionState> {
  if (reason === "logout" && token !== null && token !== "") {
    await api.logout(token);
  }
  await removeQuietly(store);
  return reason === "expired"
    ? { status: "signedOut", notice: "expired" }
    : { status: "signedOut" };
}

async function removeQuietly(store: TokenStore): Promise<void> {
  try {
    await store.remove();
  } catch {
    // Rien à supprimer ou trousseau indisponible : l'état « déconnecté » est atteint en mémoire.
  }
}

/** Écrans accessibles selon la session (garde de navigation) : un espace n'existe qu'avec le bon rôle. */
export type SessionAccess = "loading" | "unreachable" | "access" | Role;

export function sessionAccess(state: SessionState): SessionAccess {
  switch (state.status) {
    case "restoring":
      return "loading";
    case "unreachable":
      return "unreachable";
    case "signedOut":
      return "access";
    case "signedIn":
      return state.user.role;
  }
}
