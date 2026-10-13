import { apiClient } from "../api/index.ts";
import { createCompanySpaceApi } from "./companySpace.ts";

export * from "./companySpace.ts";

/** Espace de l'entreprise vu par le candidat (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const companySpaceApi = createCompanySpaceApi(apiClient);
