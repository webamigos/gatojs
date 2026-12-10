# ADR-49: Uploads: the storage provider is `local` or `s3`, `local` by default

**Status:** Accepted
**Date:** 2026-11-04
**Decided by:** Jakub (the `STORAGE_PROVIDER` variable with values `local` and `s3`, default `local`, and an error at process start instead of at the first upload: storage provider spec, §1, §2 and §4.1; Jakub approved the spec 2026-11-04); the author of the spec ("My decisions", recorded "to check on reading": `S3_*` names unchanged, `STORAGE_LOCAL_PATH` defaulting to `RAILWAY_VOLUME_MOUNT_PATH` and `./volumes/uploads`, three production rules, double protection against path traversal, MinIO in the Compose profile `s3`, the `/app/volumes/uploads` directory in the image, a recommendation of Railway Bucket on Railway); the author of the plan (the files `local-storage.ts`, `s3-storage.ts` and `storage-env.ts`, message wording, writing a file with no temp file); the executor (a note on moving from `uploads` `0.1.0`, ruling R17; ruling R19 after the final review: a fourth production rule, an absolute path outside Railway)

## Context

The `uploads` module in version `0.1.0` stored files only in an S3-compatible store, so it did not work without a bucket: locally it needed MinIO in Docker, and in production a Railway Bucket or R2. At the meeting of 2026-11-03 Patryk pointed out that there would be deployments without S3, and named the `storage` package of Ragen, which has a local and an S3 provider, as the model. A local provider carries the risk of silently losing files: on Railway without a volume, or in a container without a persistent directory, files vanish on redeploy, and the storage provider spec records this as an anti-goal.

## Decision

- `STORAGE_PROVIDER` chooses the store: `local` or `s3`. The value is trimmed and lowercased, a missing or empty value gives `local`, and any other is a validation error. The `local` provider keeps files in the directory `STORAGE_LOCAL_PATH`, and when it is not set, in `RAILWAY_VOLUME_MOUNT_PATH`, and then in `./volumes/uploads` relative to the process working directory. The `S3_*` variables keep their old names and rules and apply only with `s3`.
- The choice and the rules are computed by the pure function `resolveStorageEnv` (`src/features/uploads/services/storage-env.ts`), called by the schema in `src/features/uploads/env.ts`. Store configuration is therefore part of the start-time `env` check ([ADR-48](48-env-is-validated-at-process-start-and-a-bad-configuration-stops-the-process.md)). The result (`StorageEnv` in `contracts/storage.types.ts`) says which provider was chosen.
- With `NODE_ENV=production` and the `local` provider, four rules stop start: Railway (a non-empty `RAILWAY_ENVIRONMENT_ID`) without a volume, `STORAGE_LOCAL_PATH` outside the Railway volume, a missing `STORAGE_LOCAL_PATH` outside Railway, and a `STORAGE_LOCAL_PATH` outside Railway that after trimming spaces is not an absolute path (`path.isAbsolute`).
- `putObject`, `getObject` and `deleteObject` in `services/storage.ts` keep their signatures and pass calls to a provider created once per process: `local-storage.ts` or `s3-storage.ts`, behind a common `ObjectStorage` interface. The module's routes and commands did not change.
- The `local` provider rejects an absolute key, a key with a `..` segment or with a `\0` byte, and checks that the resolved path lies inside the store directory. This is defence in depth, because the module creates the keys itself.
- The services `minio` and `minio-init` in `docker/uploads.compose.yml` have the Compose profile `s3`, so `docker compose up -d` does not start them. Integration tests stay on S3 (`STORAGE_PROVIDER=s3` in `src/test/integration/setup-env.ts`), and the e2e servers run with `local` on a temp directory (`e2e/env.ts`).
- The core `Dockerfile` creates the directory `/app/volumes/uploads` owned by `nextjs:nodejs`, because `/app` belongs to root and the process runs as `nextjs`.
- `@aws-sdk/client-s3` stays in the manifest dependencies also for `local` projects, because a conditional dependency would complicate the CLI.

## Rejected alternatives

- S3 as the default provider: a fresh project should work with no cloud account and no extra service, with the same reasoning as Ragen's ADR-27 (spec §1).
- Ragen's variable names (`S3_ENDPOINT_URL`, `S3_BUCKET_NAME`): they add nothing, and renaming would touch documentation, CI and e2e (spec §2 and §4.1).
- A log warning instead of a rule for `local` in production outside Railway: per [ADR-15](15-logging-goes-through-opentelemetry-instead-of-pino.md), `logger` in production without `OTEL_EXPORTER_OTLP_ENDPOINT` writes nowhere, so the warning would be invisible (spec §4.3).
- Any `STORAGE_LOCAL_PATH` outside Railway, also a relative one, as proof of a deliberate directory choice (a row of the behaviour table in the plan, Task 3): `wa create` writes the example `./volumes/uploads` into `.env`, so a demand for an explicit path would be met with no administrator decision, and `node .next/standalone/server.js` resolves that path from `.next/standalone`, which the next `next build` deletes (R19).
- A general "seams" mechanism like Ragen's `STORAGE_SEAM`: with one switch it would be overkill (spec §2).

## Consequences

- A project with `uploads` starts locally with no MinIO and no `S3_*` variables; files lie in `volumes/uploads`, which is in `.gitignore`.
- In production `local` needs a single instance and a persistent directory: a volume on Railway, or a Docker volume on your own server. On Railway the recommendation is a Railway Bucket, because it allows replicas, has no gap on redeploy and does not need `RAILWAY_RUN_UID=0` (`docs/self-hosting.md` covers the self-hosted case).
- On your own server `STORAGE_LOCAL_PATH` is an absolute path, also for `npm start` in production mode on your own computer. `./volumes/uploads` from `.env.example` passes only outside production and on Railway, where after resolving it must lie in the volume. A Docker image run without `-v`, with an absolute `STORAGE_LOCAL_PATH=/app/volumes/uploads`, passes start although files lie on the container disk: the rules do not detect this.
- The module does not move files between providers: after changing `STORAGE_PROVIDER` old files stay in the previous store and give 404.
- A project that used S3 on `uploads` `0.1.0`, after moving to `0.2.0`, sets `STORAGE_PROVIDER=s3` and starts local MinIO with `docker compose --profile s3 up -d`. Without it the dev server silently switches to `local`, and production outside Railway does not start, because the `STORAGE_LOCAL_PATH` rule stops it. According to Jakub, at the time of the decision no project used `uploads`, so changing the default provider has no migration (spec §1).
- `uploads` `0.2.0` requires `core` `0.5.0`. The CLI does not check this: in a local clone `wa add` compares only `version`, so `wa add uploads --kit <clone>` in a project from tag `v0.1.0` installs `uploads` `0.2.0` on `core` `0.4.0`. From the default source `wa add` installs the module from tag `v<kitVersion>`.
- The store variable names are in three places (the manifest `env` field, `env.ts` and `storage-env.ts`), and nothing compares them.
- Path protection is lexical, so the store directory should belong to the app alone.

## Enforcement

- A code guard: the `resolveStorageEnv` rules stop start through `register()` ([ADR-48](48-env-is-validated-at-process-start-and-a-bad-configuration-stops-the-process.md)), and `resolveObjectPath` checks the key on every operation of the `local` provider.
- Tests in `npm run verify`: `src/features/uploads/services/__tests__/storage-env.test.ts`, `local-storage.test.ts`, `path-inside.test.ts`, `create-object-storage.test.ts`, `storage-local-env.test.ts`, `storage.test.ts` and `src/features/uploads/__tests__/env.test.ts`.
- A separate CI workflow: the `integration` job in `.github/workflows/ci.yml` runs the module's integration tests on MinIO.
- Mutation gate: `src/features/uploads/services/` on the `critical` list ([ADR-26](26-mutation-testing-and-a-gate-for-critical-files.md)). `src/features/uploads/env.ts` is not among the `mutate` patterns in `stryker.config.json`, which is why the rules live in `services/`.
- The Compose profile `s3` and the `/app/volumes/uploads` directory in the image: convention only.

## Sources

- [Storage provider spec](../specs/2026-11-04-uploads-storage-provider-design.md) §1-§6; [plan](../plans/2026-11-04-uploads-storage-provider.md), Tasks 2-6; commits `787fb39`, `c3b0a86`, `b435fda`, `cc7c13b`, `22bd604`, `a08b121`, `734391b` and `6c05f1f` (ruling R19); Ragen's `storage` package and ADR-27, and the Railway documentation ([volumes](https://docs.railway.com/volumes/reference), [Storage Buckets](https://docs.railway.com/storage-buckets)), as described in the spec.

## Amendment (owner module, 2026-12-09)

Recorded in [ADR-91](91-object-storage-is-its-own-module-and-uploads-is-the-organization-file-feature-built-on-it.md). The providers, the `STORAGE_*` and `S3_*` variables and the Compose profile `s3` belong to the module `storage`; `uploads` requires it. The decision text is unchanged, and so are the variable names, the volume `uploads` and `/app/volumes/uploads`. Paths named above under `src/features/uploads/` now live under `src/features/storage/`.
