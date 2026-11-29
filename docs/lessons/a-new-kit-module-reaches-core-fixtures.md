---
title: "A new kit module with a required env variable or a registry entry breaks core fixtures, and an empty `never[]` registry list hides shape mismatches until it fills"
areas: ["testing"]
topics: ["modules", "registry", "env", "jobs"]
---

# A new kit module with a required env variable or a registry entry breaks core fixtures, and an empty `never[]` registry list hides shape mismatches until it fills

**In short**: the GatoJS repo installs every kit module, so a new module with a required variable (`REDIS_URL` for
`jobs`) turns red every core test that builds a "valid env" or lists the installed modules. And a generated export that
was `never[]` (`jobRuntimes` before `jobs` existed) type-checks any consumer, so a wrong shape in its first consumer
shows only when a module fills the list.

**Context**: Task 6 of the jobs plan (`feat/jobs-module-outbox`, 2026-11-29).

**Problem**:

- 34 core unit tests failed after adding `jobs`: `instrumentation.test.ts`, `selfhost-stack.test.ts`,
  `env-example-passes-validation.test.ts` (valid-env fixtures without `REDIS_URL`) and
  `generated-registries-apply-config.test.ts` (hard-coded module lists). `e2e/env.ts` and
  `src/test/integration/setup-env.ts` needed the variable too.
- `enqueue-job.ts` (T3) did `jobRuntimes.map((entry) => entry.value)`, but `enabledEntries` already unwraps the values.
  While the list was `never[]` this compiled, and its test mocked the wrong shape, so `enqueueJob` would always have
  thrown `JobsUnavailableError` once `jobs` was installed.
- A test that reads `kit/modules/<x>.json` fails in every created project, because `kit/**` is kit-only.
- `z.url({ protocol: /^rediss?$/ })` alone accepts `"redis:/x"`: a non-special scheme may have an empty hostname. Add
  `hostname: /^.+$/`.

**Rule**: When a plan adds a kit module, list in its test-writer brief the core fixtures that build a valid env or list
modules, and guard each new case with `isModuleInstalled("<x>")`. Mock a generated registry list in the exact shape the
generator emits (read `src/server-registry.generated.ts`), and when a list is still `never[]`, test its consumer
against a non-empty value. A module test that reads `kit/` uses `describe.skipIf(!existsSync(...))`; a default derived
from the project slug is expected as `project.slug`, not a literal `"wa-app"`.

**Applies to**: new kit modules, `src/server-registry.generated.ts` consumers, core env fixtures, `@gatojs/env` URL helpers.
