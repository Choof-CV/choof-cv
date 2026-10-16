// Contrat de `/v1/referentials/*` (apps/api/src/referentials/referentials.schemas.ts).

export interface ReferentialItem {
  id: string;
  code: string;
  labelFr: string;
  labelAr: string;
  sortOrder: number;
}

export interface CityItem extends ReferentialItem {
  regionId: string;
}

export type OccupationKind = "FAMILY" | "OCCUPATION";

export interface OccupationItem extends ReferentialItem {
  kind: OccupationKind;
  parentId: string | null;
}

export interface ReferentialList<T> {
  items: T[];
}
