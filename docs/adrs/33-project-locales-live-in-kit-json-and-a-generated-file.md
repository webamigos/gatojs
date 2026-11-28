# ADR-33: A project's languages live in `.wa/kit.json` and in the generated file `src/i18n/locales.generated.ts`

**Status:** Accepted
**Date:** 2026-10-28
**Decided by:** Jakub (decision D7 of plan 2)

## Context

Some projects need only Polish. The language list must not need a manual change of `src/i18n/config.ts`, because that file belongs to the core ([ADR-03](03-modules-never-edit-the-core-they-are-seen-through-generated-files-and-regions.md)).

## Decision

`wa create --locales` (or the answer to the language question) stores the languages in the `locales` field of `.wa/kit.json`. `wa generate` writes them to `src/i18n/locales.generated.ts` (`export const locales = [...] as const;`), which `src/i18n/config.ts` imports, and registers feature translations only in those languages. `pl` and `en` are allowed, `pl` is required, no repeats (`localesSchema` in `packages/gato-cli/src/manifest/schema.ts`). Without the field the schema accepts `["pl", "en"]`.

## Rejected alternatives

None recorded.

## Consequences

- A project with only `pl` keeps the `en.json` files; the app does not load them.
- A language added later is changed in `.wa/kit.json` and through `npm run wa -- generate`. A third language needs CLI changes ([ADR-27](27-next-intl-with-pl-as-the-default-and-per-feature-message-namespaces.md)).
- In GatoJS `wa kit sync` always writes `["pl", "en"]`.

## Enforcement

- CLI gate: `packages/gato-cli/src/manifest/__tests__/schema.test.ts` and, in `packages/gato-cli/src/commands/__tests__/create.test.ts`, "the chosen languages end up in the locales.generated.ts file".
- File agreement with `.wa/kit.json`: the `verify` job in `.github/workflows/ci.yml` ([ADR-04](04-generated-files-are-committed-and-byte-equal-to-the-generator-output.md)).

## Sources

- [Plan 2](../plans/2026-10-27-wa-kit-plan-2-cli.md), decision D7.
