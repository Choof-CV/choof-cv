import { apiClient } from "../api/index.ts";
import { createAuthApi } from "./authApi.ts";

export { describeAuthError, type AuthErrorKey, type AuthErrorView } from "./authErrors.ts";
export type { RegisterInput, Role, SessionGrant, User, VerificationPending } from "./types.ts";

/** API d'authentification de l'application (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const authApi = createAuthApi(apiClient);
