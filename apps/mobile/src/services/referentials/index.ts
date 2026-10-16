import { apiClient } from "../api/index.ts";
import { createReferentialsApi } from "./referentialsApi.ts";

export { referentialLabel } from "./label.ts";
export { filterReferentials, normalizeSearch } from "./search.ts";
export type {
  CityItem,
  OccupationItem,
  OccupationKind,
  ReferentialItem,
  ReferentialList,
} from "./types.ts";

/** Référentiels de l'application (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const referentialsApi = createReferentialsApi(apiClient);
