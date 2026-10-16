import { apiClient } from "../api/index.ts";
import { createContentApi } from "./content.ts";

export * from "./content.ts";

/** Contenus publics, bannières et configuration de l'application (client du Lot 1). */
export const contentApi = createContentApi(apiClient);
