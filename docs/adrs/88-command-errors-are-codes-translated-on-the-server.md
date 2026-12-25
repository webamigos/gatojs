# ADR-88: Command errors are codes, translated on the server

**Status:** Proposed
**Date:** 2026-12-07
**Decided by:** an agent with Patryk Omiotek (spec recommendations of 2026-12-05, owner to confirm)

## Context

Commands returned fixed Polish text in `OperationResult.error`, and the UI showed it with `toast.error(result.error)`, so a user on the English site saw Polish errors. The user-suspension work solved it for the `users` commands only, with a module-local `translateResult`. Every module and every project command needed the same fix, without breaking the UI code and the project commands that return plain text.

## Decision

- **D1. Additive result shape.** `OperationResult` gains `code?: string`; `error` stays a string and is always text for the current locale. Plain `{ success: false, error: "text" }` results keep working (`src/shared/types/common.ts`).
- **D2. Translation on the server, once.** `resolveCommandResult` (`src/shared/lib/commands/command-errors.ts`) replaces `error` with the message for the request locale. `runCommand` calls it on every path, then the command's optional `translateResult` override. Direct `"use server"` actions that do not use `runCommand` pass their result through `translateActionResult` (the same function), otherwise the raw code reaches the UI. UI components are unchanged.
- **D3. Code format.** `<module>.<kebab-name>` resolves to the key `errors.<kebab-name>` in the namespace `<module>` (`users.ban-failed` is `errors.ban-failed` in `src/features/users/i18n/{pl,en}.json`). Shared codes use the `core` prefix and the `core` namespace in `src/app/messages/{pl,en}.json`. `isDeclaredCodeShape` (`error-code-shape.ts`) accepts only the owning module or `core`; `defineCommand` rejects a static code with another prefix, and `runCommand` logs a foreign `invalidInputCode` result and uses `failureCode`. Each module lists its codes in `contracts/error-codes.ts`; core lists its own in `src/shared/lib/commands/core-error-codes.ts`.
- **D4. Declaring and throwing.** `defineCommand` takes `failureCode`, `deniedCode?` and `invalidInputCode?(error)`. A command throws `codedError(code)` (a `DomainError` with `code`) or returns `failure(code)`. `handleCommandError(error, fallback)` takes the fallback explicitly as legacy text or as `{ code }`; the kind is never inferred from the text. A one-argument `new DomainError("text")` is legacy text. `deniedCode` on a `module` access command makes the guard use `checkModuleAccess` (returns `null`) instead of `requireModuleAccess` (which calls `notFound()`), so the denial becomes a coded result.
- **D5. A missing message never breaks a command.** A missing key or a failing `getTranslations` is logged with `logger.error` and the code stays in `error`. A coverage test (`error-code-coverage.test.ts` for the core, `error-code-coverage.project.test.ts` for the modules) fails when a declared code has no text in a language of the project.
- **D6. API-only texts stay as they are.** better-auth hook and `admin-access.ts` texts are HTTP API responses, not command results; follow-up.
- **D7. Service mode.** `ServiceModeConfirmationError` carries `core.service-mode-confirmation-required`; `useServiceModeAction` is unchanged and shows the translated text like any error.
- **D8. Additive release and a migration guide.** Legacy fields (`failureMessage`, `deniedMessage`, `invalidInputMessage`) and plain-text results keep working; the legacy fields are deprecated and removed after two further minors, announced in each release note. Steps: `docs/translate-your-command-errors.md`.
- **D9. A guard test keeps literals out.** `src/__tests__/architecture/command-error-codes.test.ts` fails on Polish literals and on the legacy fields in repository command files, with an empty allowlist.
- **D10. Versions.** `core` minor for the seam; `api-keys`, `uploads`, `jobs` minors for their messages.
- **D11. `requiresCore`.** A module manifest may set `requiresCore`, a semver range (`>=0.61.0` in `api-keys`, `uploads`, `jobs`). `gato add`, `gato update` and `gato doctor` call `assertCoreSatisfies` (`packages/gato-cli/src/manifest/core-range.ts`), so a module that uses the new API is not installed next to an older core. `requires` lists module names only and cannot express a version.

## Rejected alternatives

- `error: { code, message }` or a discriminated union: breaks every `result.error` reader and every project command at once.
- Translating on the client with `useTranslations`: a change in every component and project, and a component can forget it.
- A per-module `translate*Result` function: the duplication this removes.
- A codemod for project commands: a follow-up if projects ask.

## Consequences

- A command test asserts `code`; the texts are tested once per language in the resolver and the coverage test.
- New user-visible command messages are keys in `errors` with `pl` and `en` text, never literals.
- A project command that is not migrated stays single-language and keeps working.
- `gato update` prints no release notes (it prints the plan report, migration steps and hints for schema and `.env.example` changes), so the upgrade note lives in the release notes and in the docs site.

## Enforcement

`src/__tests__/architecture/command-error-codes.test.ts` (Polish literals, legacy fields), `src/shared/lib/commands/__tests__/error-code-coverage.test.ts` and `src/shared/lib/commands/__tests__/error-code-coverage.project.test.ts` (texts for every declared code), `assertErrorCodes` in `define-command.ts` (prefix at definition time).

## Sources

- `docs/specs/2026-12-05-command-error-codes.md`, `docs/plans/2026-12-05-command-error-codes.md`.
- Amends ADR-62 (command contract) and the `translateResult` design of `docs/specs/2026-12-04-user-suspension.md`.
