# ADR-01: GatoJS code is copied into the project as plain code, with no npm packages and no extension points

**Status:** Superseded by [ADR-39](39-modules-plug-in-through-declarations-and-core-entry-points.md)
**Date:** 2026-10-26
**Decided by:** the author of the design doc (the "My decisions" section), confirmed by Jakub (handoff of 2026-10-27)

## Context

Every Web Amigos project started with hand-copying code from earlier repositories: sign-in, users, mail, translations, CI. An analysis of 20 repositories showed an almost identical stack, and 14 of them used the same account and session models. GatoJS delivers that code once, tested. The open question was the form in which it reaches a project: a dependency the project installs and configures, or plain code in the project's repository.

## Decision

Core and module code is copied into the project and becomes its ordinary code, which the project may change freely. `.wa/kit.json` records where the code came from. A module is a set of files in the app, not a package with extension points, and the module registry is static imports in generated files ([ADR-03](03-modules-never-edit-the-core-they-are-seen-through-generated-files-and-regions.md), [ADR-04](04-generated-files-are-committed-and-byte-equal-to-the-generator-output.md)).

## Rejected alternatives

- Modules as npm packages: versioning and publishing on every change.
- A framework with dependency injection, runtime plugin loading and an override system (the OpenMercato starter, which gave the design doc the idea).
- Assembling a project with runtime flags (`FEATURE_X=true`): the project should contain only the code of the chosen modules.

## Consequences

Superseded. Plan 3 added declarations to `defineModule` (`auditActions`, `apiScopes`, `uploadPurposes`) and the `trackAudit` entry point with `auditSinks`, so "no extension points" stopped being true. Copying code without npm packages stays, and [ADR-39](39-modules-plug-in-through-declarations-and-core-entry-points.md) now describes it.

## Enforcement

None; superseded.

## Sources

- [Design doc](../specs/2026-10-26-wa-kit-design.md) §1, §2 and §9; `CLAUDE.md`, "Code origin".
