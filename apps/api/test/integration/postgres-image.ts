/**
 * Image PostgreSQL des tests d'intégration : identique à celle de compose.yaml (D-006, D-043, D-044),
 * épinglée par empreinte. La cohérence avec compose.yaml est vérifiée par test/postgres-image.test.ts.
 */
export const POSTGRES_TEST_IMAGE =
  "docker.io/library/postgres:18.6-trixie@sha256:0377e72c5289ed2f98cf61b1a9c2db9eb9d300317fe14244492fbc94343b3d04";
