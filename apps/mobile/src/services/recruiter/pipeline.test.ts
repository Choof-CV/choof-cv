import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { applicationPipeline, PIPELINE_STEPS, primaryTransition } from "./recruiter.ts";

const states = (pipeline: ReturnType<typeof applicationPipeline>) =>
  pipeline.steps.map((step) => step.state);

describe("frise d'une candidature reçue", () => {
  it("étape en cours d'après le statut actuel", () => {
    assert.deepEqual(states(applicationPipeline("SENT", [])), [
      "current",
      "upcoming",
      "upcoming",
      "upcoming",
    ]);
    assert.deepEqual(
      states(applicationPipeline("SHORTLISTED", [{ to: "VIEWED" }, { to: "SHORTLISTED" }])),
      ["done", "done", "current", "upcoming"],
    );
    const interview = applicationPipeline("INTERVIEW", []);
    assert.deepEqual(states(interview), ["done", "done", "done", "current"]);
    assert.equal(interview.decision, null);
  });

  it("après une décision, l'avancement s'arrête à la dernière étape atteinte", () => {
    const rejected = applicationPipeline("REJECTED", [{ to: "VIEWED" }, { to: "REJECTED" }]);
    assert.equal(rejected.decision, "REJECTED");
    assert.deepEqual(states(rejected), ["done", "done", "upcoming", "upcoming"]);

    const hired = applicationPipeline("HIRED", [
      { to: "VIEWED" },
      { to: "SHORTLISTED" },
      { to: "INTERVIEW" },
      { to: "HIRED" },
    ]);
    assert.equal(hired.decision, "HIRED");
    assert.deepEqual(states(hired), ["done", "done", "done", "done"]);
  });

  it("retrait du candidat sans historique : seul l'envoi est franchi", () => {
    const withdrawn = applicationPipeline("WITHDRAWN", []);
    assert.equal(withdrawn.decision, "WITHDRAWN");
    assert.deepEqual(states(withdrawn), ["done", "upcoming", "upcoming", "upcoming"]);
  });

  it("étapes dans l'ordre, chacune avec un libellé FR", () => {
    const keys = new Set(flattenKeys(fr));
    assert.deepEqual(
      applicationPipeline("SENT", []).steps.map((step) => step.status),
      [...PIPELINE_STEPS],
    );
    for (const step of [...PIPELINE_STEPS, "DECISION"]) {
      assert.ok(keys.has(`recruiter.application.pipeline.${step}`), step);
    }
  });
});

describe("action principale du recruteur", () => {
  it("propose le statut suivant permis, vers l'avant", () => {
    assert.equal(primaryTransition(["SHORTLISTED", "INTERVIEW", "REJECTED"]), "SHORTLISTED");
    assert.equal(primaryTransition(["INTERVIEW", "REJECTED"]), "INTERVIEW");
    assert.equal(primaryTransition(["HIRED", "REJECTED"]), "HIRED");
  });

  it("jamais le refus comme action principale", () => {
    assert.equal(primaryTransition(["REJECTED"]), null);
    assert.equal(primaryTransition([]), null);
  });
});
