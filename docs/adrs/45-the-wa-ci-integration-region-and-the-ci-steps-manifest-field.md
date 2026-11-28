# ADR-45: The `wa:ci-integration` region and the manifest field `ciSteps`; an empty region in a file with no markers is skipped

**Status:** Accepted
**Date:** 2026-10-29 (skipping an empty region 2026-10-30, a region in `mutation.yml` 2026-11-02)
**Decided by:** Jakub (plan 3 spec, §7, "Project CI (Jakub)": a marker region in `ci.yml` filled with steps from manifests; 2026-10-30: skipping an empty region in a file with no markers, commit `1753a2d`; 2026-11-02: fix R25 from the part 2 discrepancy note); the plan 3 executor (the name of the region and the field, no region in `e2e.yml`)

## Context

Integration tests of the `uploads` module need MinIO with a bucket. In GitHub Actions `services:` cannot run `minio server`, because there is no `command` field, so MinIO starts as a job step. A project without `uploads` should not start it, and a module must not edit the core `ci.yml` ([ADR-03](03-modules-never-edit-the-core-they-are-seen-through-generated-files-and-regions.md)).

## Decision

- `.github/workflows/ci.yml` has in the `integration` job a region `# wa:ci-integration:start` / `# wa:ci-integration:end`. `wa generate` writes into it the content of the files named in the `ciSteps` field of the manifests, indented 6 spaces, fragments of modules separated by a blank line (`ciStepsBody` in `packages/gato-cli/src/generate/targets.ts`).
- `uploads` contributes `ci/uploads.integration-steps.yml` (starting MinIO and creating the bucket `<slug>-uploads`); the file is in `placeholderFiles` ([ADR-32](32-placeholders-are-literal-substitution-in-placeholder-files.md)).
- Since `core` 0.5.3 the same region (same marker, same content) is in the `stryker` job of `.github/workflows/mutation.yml`, before the step "Run Stryker (integration)", because `stryker.integration.config.json` runs the same integration tests, including the `uploads` tests on S3.
- When the target file of any region has no markers and the region would be empty, the generator skips it without an error. When a module has something to write, missing markers end in the error `<file>: missing region wa:<marker>; …`, and one marker without the other is a damaged-region error.

## Rejected alternatives

MinIO as a `services:` entry in GitHub Actions (no `command`, plan 3 spec, §7). The commit does not give the reason for skipping an empty region; from the tests it follows that a project with no markers in the target file generates without an error as long as no module has anything to write there.

## Consequences

- A project with no modules with `ciSteps` has an empty region and does not start MinIO.
- `e2e.yml` has no region: module steps run only in the `integration` job (`ci.yml`) and the `stryker` job (`mutation.yml`).
- A project with a module that has `ciSteps`, after moving the bundle `.wa/bin/wa.mjs` from `core` 0.5.3 without a new `mutation.yml`, gets at `wa generate` the error `.github/workflows/mutation.yml: missing region wa:ci-integration; …`, so the markers move with the bundle. A project that deleted `mutation.yml` generates without an error.
- The ownership test checks that a `compose` file belongs to a module, but does not check a `ciSteps` file ([ADR-38](38-file-and-dependency-ownership-lives-in-module-manifests-and-a-test-checks-it.md)).
- The region works only in CI. Locally integration tests use the project's MinIO started with `docker compose --profile s3 up -d` ([ADR-49](49-uploads-storage-provider-is-local-or-s3-and-defaults-to-local.md)); the defaults in `src/test/integration/setup-env.ts` match its services, and `INTEGRATION_S3_ENDPOINT` and `INTEGRATION_S3_BUCKET` override the address and bucket.

## Enforcement

CLI gate: `packages/gato-cli/src/generate/__tests__/ci-steps.test.ts` (indentation, order, "ci.yml with no markers and no ciSteps → success, ci.yml byte for byte unchanged", "no markers while a module has ciSteps → missing-region error and no file changed"). Agreement of the region with the manifests: the `verify` job in `.github/workflows/ci.yml` ([ADR-04](04-generated-files-are-committed-and-byte-equal-to-the-generator-output.md)). The `assemble` job in `.github/workflows/kit.yml` starts MinIO with its own steps for combinations with `uploads`.

## Sources

- [Plan 3 spec](../specs/2026-10-28-wa-kit-plan-3-modules-design.md) §7; commits `2e8db6e` and `1753a2d`.
