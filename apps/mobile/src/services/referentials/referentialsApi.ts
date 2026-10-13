import type { ApiClient } from "../api/client.ts";
import type { ApiResult } from "../api/types.ts";
import type {
  CityItem,
  OccupationItem,
  OccupationKind,
  ReferentialItem,
  ReferentialList,
} from "./types.ts";

/** Chaîne de requête des seuls paramètres renseignés (valeurs encodées). */
function query(params: Record<string, string | number | undefined>): string {
  const pairs = Object.entries(params)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return pairs.length === 0 ? "" : `?${pairs.join("&")}`;
}

/** Lecture des référentiels (session obligatoire : jeton de la session courante). */
export function createReferentialsApi(client: ApiClient) {
  const list = <T>(path: string, token: string): Promise<ApiResult<ReferentialList<T>>> =>
    client.get(`/v1/referentials/${path}`, { token });

  return {
    regions: (token: string) => list<ReferentialItem>("regions", token),
    cities: (token: string, filters: { regionId?: string; q?: string; limit?: number } = {}) =>
      list<CityItem>(`cities${query(filters)}`, token),
    occupations: (
      token: string,
      filters: { q?: string; kind?: OccupationKind; parentId?: string; limit?: number } = {},
    ) => list<OccupationItem>(`occupations${query(filters)}`, token),
    skills: (token: string, filters: { q?: string; limit?: number } = {}) =>
      list<ReferentialItem>(`skills${query(filters)}`, token),
    languages: (token: string) => list<ReferentialItem>("languages", token),
    educationLevels: (token: string) => list<ReferentialItem>("education-levels", token),
    contractTypes: (token: string) => list<ReferentialItem>("contract-types", token),
    sectors: (token: string) => list<ReferentialItem>("sectors", token),
    responsibilityLevels: (token: string) => list<ReferentialItem>("responsibility-levels", token),
    educationDomains: (token: string) => list<ReferentialItem>("education-domains", token),
  };
}

export type ReferentialsApi = ReturnType<typeof createReferentialsApi>;
