# ADR-05: A module definition (`module.ts`) is client-safe pure data with `adminOnly`, `multiOrgRoles` and `public`

**Status:** Accepted
**Date:** 2026-10-26
**Decided by:** the plan 1 executor (rulings R3, R9 and R13); Jakub (access matrix decisions 2 and 3: with `MULTI_ORG=false` only a global admin sees "Users", and the navigation shows exactly what the user can open)

## Context

Two places read a module definition from `module.ts`: the page guard on the server (`requireModuleAccess`, through `src/shared/lib/auth/permissions.ts`) and the sidebar in the browser (`src/shared/components/app-sidebar.tsx`, a client component, through `src/shared/lib/modules/nav.ts`). Both take it from `clientModules`. If `module.ts` imported server code, that code would reach the browser bundle. If the client registry carried only some fields, the menu and the guard could disagree about who has access.

## Decision

- `module.ts` default-exports `defineModule({...})` (R3). `defineModule` in `src/shared/lib/modules/define-module.ts` returns the object unchanged and TypeScript checks it against `ModuleDef`. Optional feature files use named exports: `env.ts` → `envSchema`, `auth.ts` → `authPlugin`, `auth-client.ts` → `authClientPlugin`, `audit-sink.ts` → `auditSink`.
- `module.ts` holds data only, with no server imports (R13). The client registry exports full definitions, not selected fields.
- `ModuleDef` fields relevant here: `key`, `nav` (menu entries), `routePrefixes`, `roles`, `public`, `adminOnly`, `multiOrgRoles`.
- `canAccessModule` in `src/shared/lib/auth/permissions.ts` decides in this order: global `admin` or `superadmin` → access; `public: true` → access; no organization role → no access; `adminOnly: true` → access only with `MULTI_ORG=true` and a role from `multiOrgRoles` (R9); otherwise any role, unless `roles` narrows the list.
- The `users` module has `adminOnly: true` and `multiOrgRoles: ["owner", "admin"]`.

## Amendment: permissions and custom roles

Recorded in [ADR-108](108-organization-roles-are-built-in-roles-plus-static-project-roles-built-on-a-base-and-one-rule-decides-who-may-assign-them.md) (2026-12-21). Module access (`roles`, `adminOnly`, `multiOrgRoles`, `public`) stays on built-in roles: `decideModuleAccess` reads `orgRole`, which for a custom role is its base, and the config check refuses a custom or unknown name in `modules.<module>.access` and `modules.<module>.permissions` (`roleNameProblems` in `src/shared/lib/auth/role-config.ts`). A permission key is `<resource>.<action>` with each resource owned by one module (`permissionKeyProblems`). A page that only some roles may open calls `requirePermission(key)` (`src/shared/lib/auth/require-permission.ts`): access to the module that declares the key, then `can()`, `notFound()` when either denies; `checkPermission(key)` returns the context or `null`. Navigation items with `permission` use the same `can()` with the layout's `memberRole`. Tests: `src/shared/lib/auth/__tests__/role-config.test.ts`, `require-permission.test.ts`, `require-permission-module-disabled.test.ts`, `permission-module.test.ts`.

## Rejected alternatives

- A client registry with selected fields instead of full definitions (the original plan 1 wording, corrected by R13).

## Consequences

- The menu lists exactly the definitions the guard lets through, because `getNavEntries` filters with the same `canAccessModule`. Hiding in the menu is still not protection ([ADR-11](11-pages-are-protected-by-require-module-access-and-navigation-is-not-protection.md)).
- Later work added more `ModuleDef` data fields ([ADR-39](39-modules-plug-in-through-declarations-and-core-entry-points.md), [ADR-63](63-extension-points-are-namespaced-labelled-and-catalogued.md)); they follow the same rule: pure data.
- Importing `server-only` in `module.ts` fails `npm run build`, because the file reaches a client component.

## Enforcement

- `npm run typecheck`: the generated files import the default export of `module.ts` and the named exports of the other files.
- `packages/gato-cli/src/generate/__tests__/registry.test.ts` (the client exports full module objects, not a field projection).
- `src/shared/lib/auth/__tests__/permissions.test.ts` and `access-matrix.test.ts` (every combination of module definition, global role, organization role and `MULTI_ORG`, and menu agreement).
- No server imports in `module.ts`: only indirectly through the build. No test checks it directly.

## Sources

- Rulings R3, R9 and R13 in the [plan 1 handoff](../notes/2026-10-26-plan-1-handoff.md); access matrix decisions 2 and 3 in the test names of `access-matrix.test.ts`.
