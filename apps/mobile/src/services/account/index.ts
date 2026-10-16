import { apiClient } from "../api/index.ts";
import { createAccountApi } from "./account.ts";

export * from "./account.ts";

/** Compte de la session (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const accountApi = createAccountApi(apiClient);
