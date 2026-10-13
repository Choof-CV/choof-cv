import assert from "node:assert/strict";
import { it } from "node:test";
import { isPreferences } from "./preferences.ts";
import {
  discoveryParams,
  activeDiscoveryFilterCount,
  EMPTY_DISCOVERY_FILTERS,
} from "../discovery/discovery.ts";
const id = "00000000-0000-4000-8000-000000000001";
it("preferences preserve unknown/null and explicit false; reject malformed/duplicate reference IDs", () => {
  assert.equal(isPreferences({ sectorId: null, remoteWork: null, contractTypeIds: [] }), true);
  assert.equal(isPreferences({ sectorId: id, remoteWork: false, contractTypeIds: [id] }), true);
  assert.equal(
    isPreferences({ sectorId: id, remoteWork: false, contractTypeIds: [id, id] }),
    false,
  );
  assert.equal(isPreferences({ sectorId: id, remoteWork: "false", contractTypeIds: [] }), false);
  assert.equal(
    isPreferences({
      sectorId: null,
      remoteWork: null,
      contractTypeIds: [],
      responsibilityLevelId: id,
      educationDomainId: id,
    }),
    true,
  );
  assert.equal(
    isPreferences({
      sectorId: null,
      remoteWork: null,
      contractTypeIds: [],
      responsibilityLevelId: "bad",
    }),
    false,
  );
});
it("discovery transmits sector, remote false, referential contracts and bounded education searches", () => {
  const filters = {
    ...EMPTY_DISCOVERY_FILTERS,
    sectorId: id,
    remoteWork: false,
    contractTypeId: id,
    educationQuery: " Licence ",
    certificationQuery: " Java ",
    responsibilityLevelId: id,
    educationDomainId: id,
  };
  const query = discoveryParams(filters);
  assert.equal(query.remoteWork, false);
  assert.equal(query.sectorId, id);
  assert.equal(query.contractTypeId, id);
  assert.equal(query.educationQuery, "Licence");
  assert.equal(query.certificationQuery, "Java");
  assert.equal(query.responsibilityLevelId, id);
  assert.equal(query.educationDomainId, id);
  assert.equal(activeDiscoveryFilterCount(filters), 7);
});
