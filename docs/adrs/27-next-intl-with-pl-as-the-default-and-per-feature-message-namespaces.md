# ADR-27: next-intl: `pl` is the default, prefix `as-needed`, a feature's message namespace is its directory name

**Status:** Accepted
**Date:** 2026-10-26
**Decided by:** the author of the design doc (§3 and §4.3); the plan 1 executor (ruling R4: the namespace key is the feature directory name)

## Context

The design doc assumes Polish as the default language and English as optional. A feature, also one from an optional module, must add its own texts without editing core translation files ([ADR-03](03-modules-never-edit-the-core-they-are-seen-through-generated-files-and-regions.md)), and texts of different features must not overwrite each other.

## Decision

- Translations use next-intl. The available languages are `pl` and `en`, default `pl` (`src/i18n/config.ts`). A project's language list comes from the `locales` field in `.wa/kit.json` through the generated `src/i18n/locales.generated.ts` ([ADR-33](33-project-locales-live-in-kit-json-and-a-generated-file.md)). Routing uses `localePrefix: "as-needed"` (`src/i18n/routing.ts`): Polish addresses have no prefix, English ones have `/en`. The language is set by `src/proxy.ts` (next-intl middleware).
- Core texts are in `src/app/messages/<locale>.json`, feature texts in `src/features/<x>/i18n/<locale>.json`. `src/i18n/request.ts` merges them through `mergeMessages` (`src/i18n/merge-messages.ts`): a feature's texts go under a namespace equal to its directory name (from `moduleMessages` in the registry).
- `mergeMessages` throws on an invalid namespace key (pattern `^[a-z][a-zA-Z0-9-]*$`) and on a collision with a core namespace (`common`, `errors`, `sidebar`, `serviceMode`) or another feature.

## Rejected alternatives

None recorded.

## Consequences

- Menu labels are looked up under `<key>.<labelKey>`, where `key` comes from the module definition and translations live under the directory name. A feature's directory name and the `key` in `defineModule` must be equal. In the core they are, but nothing checks it.
- A namespace collision fails when translations load (`getRequestConfig` in `src/i18n/request.ts`), so the page does not render.
- Language detection was not decided: `src/i18n/routing.ts` does not set `localeDetection`, so next-intl's default applies. An address with no prefix takes the language from the `NEXT_LOCALE` cookie, and without it from `Accept-Language`, so a browser that prefers English lands on `/en/...`.
- A third language needs changes in the CLI, because the `pl`, `en` list is in four places in `packages/gato-cli/src` (the `localesSchema` in `manifest/schema.ts`, `ALLOWED_LOCALES` in `args.ts`, the types in `generate/registry.ts` and `commands/kit-sync.ts`). After changing the CLI the bundle must be rebuilt ([ADR-28](28-the-cli-ships-as-a-committed-bundle-and-the-kit-is-fetched-by-git-tag.md)), and `<locale>.json` files added to the core and the features.

## Enforcement

- A code guard: `mergeMessages` on every request.
- `src/i18n/__tests__/merge-messages.test.ts` (collisions, invalid keys, keys from the `Object` prototype).
- `src/__tests__/architecture/i18n-keys-exist-in-every-locale.test.ts` (the same keys in every language, [ADR-50](50-repository-architecture-tests-ship-in-the-core.md)).
- A directory name equal to `key`: convention only.

## Sources

- [Design doc](../specs/2026-10-26-wa-kit-design.md) §3 and §4.3; ruling R4 in the [plan 1 handoff](../notes/2026-10-26-plan-1-handoff.md); `AGENTS.md`, "i18n"; commits `b27c07b` and `baeca4e`.
