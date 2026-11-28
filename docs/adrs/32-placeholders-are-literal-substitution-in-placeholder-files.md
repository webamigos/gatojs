# ADR-32: Placeholders are a literal string substitution in the files listed in `placeholderFiles`

**Status:** Accepted
**Date:** 2026-10-28
**Decided by:** Jakub (decision D6 of plan 2)

## Context

GatoJS is a working app named "WA App", so its files contain that name, the slug `wa-app` and the database names `wa_app`. A project should get its own names, and the GatoJS files must stay ordinary working code with no template syntax.

## Decision

- When copying a file, `applyPlaceholders` (`packages/gato-cli/src/assemble/placeholders.ts`) replaces `WA App` with the display name, `wa-app` with the slug and `wa_app` with the slug using `_` (values from `placeholders` in `kit/kit.json`), only in files on the `placeholderFiles` list. Other files are copied byte for byte.
- The list includes `src/test/integration/database-url.ts`, `.github/workflows/ci.yml` and `.github/workflows/mutation.yml`, so a project's integration database is called `<slug_with_underscores>_test` and not a `wa_app_test` shared by all projects on one machine, and the files of the `uploads` module (`docker/uploads.compose.yml`, `ci/uploads.integration-steps.yml`), so the bucket is called `<slug>-uploads`.
- A separate mechanism works in the generator: `{{projectSlug}}` and `{{projectName}}` in the example `env` values of a manifest (`fillPlaceholders` in `packages/gato-cli/src/generate/targets.ts`).
- `package-lock.json` is not on the list: the first `npm install` fixes it.

## Rejected alternatives

None recorded.

## Consequences

- A new file with a project or database name must be added to `placeholderFiles`. In files on the list those strings are not used in another meaning, because they will be replaced.
- Plan 2 says the substitution "never touches tests", but the code does not check it: a test added to `placeholderFiles` is changed too.
- The project title is not validated or escaped: a quote in `--title` breaks the syntax of `src/shared/config/project.ts`.

## Enforcement

The `assemble` job in `.github/workflows/kit.yml`, the step "No placeholders left in the project" (`git grep` for the strings `WA App`, `wa-app`, `wa_app` outside tests, `package-lock.json` and `.wa/bin/`). Tests in `packages/gato-cli/src/assemble/__tests__/placeholders.test.ts` in the CLI gate. No substitution in tests: convention only.

## Sources

- [Plan 2](../plans/2026-10-27-wa-kit-plan-2-cli.md), decision D6; `kit/kit.json`.
