# ADR-39: GatoJS code reaches a project as plain code; a module plugs in through declarations in `defineModule` and core entry points

**Status:** Accepted (supersedes [ADR-01](01-gato-code-is-copied-into-the-project-as-plain-code.md))
**Date:** 2026-10-29
**Decided by:** the code-copying model: the author of the design doc and Jakub ([ADR-01](01-gato-code-is-copied-into-the-project-as-plain-code.md)); the goal "project modules extend GatoJS without editing GatoJS files": the plan 3 spec (§2, goals from the brainstorm with Jakub); declarations as data fields in `defineModule`: the author of the plan 3 spec ("My decisions" blocks in §5-§7, §8), the shape of the fields: the plan 3 executor

## Context

[ADR-01](01-gato-code-is-copied-into-the-project-as-plain-code.md) assumed a module is a set of files with no extension points and the core sees modules only through generated seams. The plan 3 modules need contributions from other modules: the audit view must know the labels of actions added by a project module, API keys must know scopes, and an upload must know purposes with limits. A project module (for example a client's warehouse) should add these with no edits to GatoJS files (plan 3 spec, §2).

## Decision

- Core and module code is still copied into the project and becomes its ordinary code, with no npm packages and no runtime plugin loading. `.wa/kit.json` records where the code comes from ([ADR-38](38-file-and-dependency-ownership-lives-in-module-manifests-and-a-test-checks-it.md)).
- `ModuleDef` (`src/shared/lib/modules/define-module.ts`) has optional data fields, three of them from plan 3:
  - `auditActions: { action, labelKey }[]`: audit action labels, read by the `audit-logs` module (the `/audit-log` view);
  - `apiScopes: { key, labelKey }[]`: API key scopes, read by the `api-keys` module (the key form);
  - `uploadPurposes: { key, mimeTypes, maxBytes, visibility, resizeImage? }[]`: upload purposes, read by the `uploads` module (`src/features/uploads/services/upload-purposes.ts`).
    The core knows only the types of these fields; the module that needs the content reads it from the `modules` or `clientModules` registry. Later extensibility work added more declarations on the same pattern ([ADR-61](61-domain-events-run-subscribers-after-success.md), [ADR-62](62-gato-commands-run-through-define-command-with-before-hooks-only.md), [ADR-63](63-extension-points-are-namespaced-labelled-and-catalogued.md), [ADR-68](68-ui-slots-split-server-and-client-contributions.md)).
- Entry points in core code that module or project code calls: `trackAudit` and `auditActor` in `src/shared/lib/audit.ts` with the `auditSinks` from the registry ([ADR-40](40-track-audit-works-without-the-module-and-a-sink-failure-never-stops-a-command.md)) and `requestConfirmation` in `useServiceModeAction` (`src/shared/components/service-mode/use-service-mode-action.tsx`), used by upload through `fetch` ([ADR-44](44-uploads-use-purposes-public-or-organization-visibility-with-cache-control-and-revert-the-object-on-a-failed-record-write.md)).

## Rejected alternatives

- Modules as npm packages, a dependency-injection framework with runtime plugin loading, assembling by flags (reasons in [ADR-01](01-gato-code-is-copied-into-the-project-as-plain-code.md)).
- A closed list of audit actions in GatoJS (plan 3 spec, §5: actions are open, `action` is any string).
- A replacement `<AuditTrail>` component in the core (plan 3 spec, §5: the only core seam is `trackAudit`).

## Consequences

- A project module declares actions, scopes and purposes in its own `module.ts`, with no edits to GatoJS files. Declarations are pure data, because `module.ts` reaches the browser bundle ([ADR-05](05-a-module-definition-is-client-safe-data.md)).
- A declaration with no module that reads it does nothing: without `audit-logs` action labels are not shown, without `api-keys` scopes are not used, without `uploads` purposes are not read.
- An unknown scope in a key (for example after removing the module that declared it) is ignored ([ADR-43](43-api-keys-are-hmac-hashed-with-a-pepper-scoped-limited-to-10-active-and-carry-no-org-context.md)). Two upload purposes with the same key, or a purpose with the type `image/svg+xml`, `text/html`, `application/xhtml+xml`, `application/xml` or `text/xml`, end in an error on every read of purposes.
- Components of a module (for example `<AuditTrail>` from `audit-logs`) are imported from the module's directory. Without the module installed such an import does not build.
- A change in copied code needs no fork or package publication. A fix useful to other projects is sent as a pull request to `webamigos/gatojs` (`CLAUDE.md`, "Code origin"); that is a process, not an automation.

## Enforcement

- `npm run typecheck`: the `ModuleDef` type and the generated files that import `module.ts`.
- Module tests: `src/features/audit-logs/components/__tests__/audit-action-labels.test.ts`, `src/features/api-keys/services/__tests__/api-scopes.test.ts`, `src/features/api-keys/components/__tests__/api-scope-labels.test.ts`, `src/features/uploads/services/__tests__/upload-purposes.test.ts` (duplicates and forbidden types).
- No GatoJS packages in the app's dependencies, and that a module does not edit core files: convention only.

## Sources

- [Plan 3 spec](../specs/2026-10-28-wa-kit-plan-3-modules-design.md) §2, §5-§8 and §10; [plan 3](../plans/2026-10-29-wa-kit-plan-3-modules.md), "Architecture"; commits `c8a0ffd` and `2199cea`; [design doc](../specs/2026-10-26-wa-kit-design.md) §1, §2 and §9.
