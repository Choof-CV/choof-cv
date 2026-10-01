import { apiClient } from "../api/index.ts";
import { createSectionsApi } from "./sectionsApi.ts";

export { describeSectionError, type SectionErrorView } from "./errors.ts";
export * from "./forms.ts";
export * from "./types.ts";

/** Éléments du profil candidat (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const sectionsApi = createSectionsApi(apiClient);
