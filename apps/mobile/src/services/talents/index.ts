import { apiClient } from "../api/index.ts";
import { createTalentsApi } from "./talentsApi.ts";
export const talentsApi = createTalentsApi(apiClient);
export type { PublicTalent } from "./talentsApi.ts";
