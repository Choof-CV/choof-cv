import type { ApiClient } from "../api/client.ts";
import { expectShape, isNumber, isPageOf, isRecord, isText } from "../api/shape.ts";
import { isLabelledRef } from "../candidateProfile/responses.ts";
import type { LabelledRef } from "../candidateProfile/types.ts";
import type { Page } from "../jobs/types.ts";
import type { ApiResult } from "../api/types.ts";

export interface PublicTalent {
  id: string;
  firstName: string;
  title: string;
  occupation: LabelledRef | null;
  city: LabelledRef | null;
  durationMs: number;
  width: number;
  height: number;
}
export function isPublicTalent(value: unknown): value is PublicTalent {
  if (!isRecord(value)) return false;
  return (
    isText(value["id"]) &&
    isText(value["firstName"]) &&
    isText(value["title"]) &&
    (value["occupation"] === null || isLabelledRef(value["occupation"])) &&
    (value["city"] === null || isLabelledRef(value["city"])) &&
    isNumber(value["durationMs"]) &&
    value["durationMs"] > 0 &&
    isNumber(value["width"]) &&
    value["width"] > 0 &&
    isNumber(value["height"]) &&
    value["height"] > 0
  );
}
export function createTalentsApi(client: ApiClient) {
  return {
    search: async (cursor: string | null = null): Promise<ApiResult<Page<PublicTalent>>> =>
      expectShape(
        await client.get(
          "/v1/talents?limit=20" + (cursor === null ? "" : "&cursor=" + encodeURIComponent(cursor)),
        ),
        (value): value is Page<PublicTalent> => isPageOf(value, isPublicTalent),
      ),
    videoUrl: (id: string) =>
      client.baseUrl === undefined
        ? null
        : client.baseUrl + "/v1/talents/" + encodeURIComponent(id) + "/video",
  };
}
