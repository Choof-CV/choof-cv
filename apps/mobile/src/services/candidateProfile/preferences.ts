import type { ApiClient } from "../api/client.ts";
import { expectShape, isRecord } from "../api/shape.ts";
export interface SearchPreferences {
  sectorId: string | null;
  remoteWork: boolean | null;
  contractTypeIds: string[];
  responsibilityLevelId?: string | null;
  educationDomainId?: string | null;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isPreferences(value: unknown): value is SearchPreferences {
  return (
    isRecord(value) &&
    ["responsibilityLevelId", "educationDomainId"].every(
      (key) =>
        value[key] === undefined ||
        value[key] === null ||
        (typeof value[key] === "string" && uuid.test(value[key])),
    ) &&
    (value["sectorId"] === null ||
      (typeof value["sectorId"] === "string" && uuid.test(value["sectorId"]))) &&
    (value["remoteWork"] === null || typeof value["remoteWork"] === "boolean") &&
    Array.isArray(value["contractTypeIds"]) &&
    value["contractTypeIds"].every((id: unknown) => typeof id === "string" && uuid.test(id)) &&
    new Set(value["contractTypeIds"]).size === value["contractTypeIds"].length
  );
}
const shape = (value: unknown): value is { preferences: SearchPreferences } =>
  isRecord(value) && isPreferences(value["preferences"]);
export function preferencesApi(client: ApiClient) {
  return {
    get: async (token: string) =>
      expectShape(await client.get("/v1/candidate/profile/preferences", { token }), shape),
    save: async (token: string, input: SearchPreferences) =>
      expectShape(await client.put("/v1/candidate/profile/preferences", input, { token }), shape),
  };
}
