# Custom organization roles and permissions (RBAC): spec

Date: 2026-12-19 · Status: draft (open questions 1 to 8 wait for the owner; the plan assumes the recommended answers)

Plan: [`docs/plans/2026-12-19-custom-roles-and-permissions.md`](../plans/2026-12-19-custom-roles-and-permissions.md).

Base: `origin/main` at `38c14a12` (GatoJS 0.122.0, core 0.76.0, `packages/gato-cli` 0.37.0, `gatoFormat` 22, better-auth 1.7.30). ADRs on `main` go up to 105; 101 (user events), 106 (webhooks) and 107 (magic link) are reserved, so this spec uses **ADR-108**. Task mode: strict (the GatoJS repository has `gato/gato.json`).

Trigger: ClickUp task 1k61qurbx8v "Custom roles and permissions (RBAC)"; owner decision 2026-12-19: spec and plan now, before user events; implementation later.

## Brief

Business apps built on GatoJS need organization roles beyond `owner | admin | member`: a sales app wants a role that may issue offers but not manage members, an accounting app wants a role that sees invoices but not settings. Today a project can only move the three built-in roles in and out of a permission's default list (`modules.<module>.permissions` in `src/gato.config.ts`); it cannot add a fourth role, and a stored role GatoJS does not know is silently read as `member`.

This spec lets a project declare its own organization roles in `src/gato.config.ts`. Each custom role is built on one built-in role (`member` or `admin`) and adds named permissions of the form `<resource>.<action>` that modules already declare. The existing `can(context, key)` keeps working and gains the custom grants; pages get `requirePermission(key)`; role pickers in the members and users screens offer exactly the roles the acting person may hand out. Dynamic roles edited per organization in the database are left for a later spec.

A reference project (a sales app built before GatoJS) uses better-auth `createAccessControl` with four global roles and a route-to-permission map. Its lessons shaped this spec (see "Lessons from the reference project"); none of its names are copied.

## Terms used in this spec

| Term | What it is | Where |
| --- | --- | --- |
| Global role | `user.role`: `user`, `admin`, `superadmin`; the app's administrators | `src/shared/lib/auth/roles.ts`, ADR-08 |
| Organization role, built-in role | `member.role`: `owner`, `admin`, `member` | `ORG_ROLES` in `roles.ts`, ADR-08 |
| Custom role | A project role declared under `organizationRoles` in `src/gato.config.ts`, built on one built-in role (its **base**) | new, D2 |
| Member role | The role name stored on the membership: a built-in or a custom name | `member.role` column |
| Named permission | A key such as `uploads.delete-others` declared by a module with default roles, checked with `can(context, key)` | `defineModule({ permissions })`, `src/shared/lib/auth/permissions.ts` |
| Resource, action | The two halves of a permission key: `<resource>.<action>`, e.g. `invoices.issue` | D4 |
| Module access | Whether a role may open a module's pages: `roles`, `adminOnly`, `multiOrgRoles`, `public` | `decideModuleAccess`, ADR-05 |
| Service mode | A superadmin inside an organization they are not a member of; every write needs a confirmation | `src/shared/lib/auth/service-mode.ts`, ADR-21 |
| better-auth access control | `createAccessControl(statements)` and `ac.newRole({...})`; the organization plugin checks its own endpoints (`member:update`, `invitation:create`, ...) with it | `better-auth/plugins/access`, `better-auth/plugins/organization/access` |

## Goals

1. A project declares up to 20 custom organization roles in `src/gato.config.ts`, each with a base (`member` or `admin`), a label for every project locale and a list of named permissions; `npm run dev` refuses an invalid declaration with a message that names the key.
2. A member with a custom role gets everything their base role gets (module access, default permissions, better-auth member management) plus the listed permissions; nothing else changes for them.
3. `can(context, key)` answers for custom roles; `requirePermission(key)` protects a page; commands keep `defineCommand({ permission })`; navigation items keep `permission`. The service-mode contract does not change.
4. An owner may give any role; anyone else may give only a role whose permissions are a subset of their own, never `owner`, never a role marked `ownerOnly`, and may not change a member whose current role has permissions they lack. The rule runs on the server for every write path and the UI offers exactly what the server allows.
5. Invitations carry custom roles end to end (invite, sign-up by invitation, accept); global admins can set a member's organization role in the users panel, also with `MULTI_ORG=false`.
6. A project with no `organizationRoles` behaves exactly as today. A stored role that is no longer declared acts as `member` and is reported (log warning, dev console), never as more.
7. Role labels are translated in every project locale; built-in labels keep their keys (`organizations.role.<role>`) and stay overridable in `src/gato.messages.ts`.
8. The dev console shows which role granted a permission; the code lives under `src/shared/lib/auth/` and the critical-file mutation gate covers it.

## Non-goals

- Per-record access control (ACLs), attribute-based rules (ABAC), field-level permissions.
- Roles edited per organization at runtime (better-auth dynamic access control, an `organizationRole` table, a roles editor UI). A later spec; D1.
- Custom global roles (`user.role`); global roles stay `user | admin | superadmin`.
- A custom role with fewer permissions than its base (deny lists); D3.
- Several roles per member (better-auth comma lists such as `admin,member`); one role per membership stays the rule.
- Custom roles in module access lists (`roles`, `multiOrgRoles`) and in slot `roles`: these stay on built-in roles and a custom role passes them through its base; D6.
- Ownership transfer and owner-based custom roles.
- Wildcard grants (`invoices.*`).

## Current state

Every claim was checked on `38c14a12` unless marked otherwise.

| Claim | Status | Evidence or correction |
| --- | --- | --- |
| Organization roles are the fixed constants `owner`, `admin`, `member`; `isOrgRole` accepts exactly these; `toOrgRole` maps any other string to `member` | verified | `src/shared/lib/auth/roles.ts` |
| `getOrgContext()` returns `orgRole: OrgRole` computed with `toOrgRole(member.role)`; a superadmin without membership gets `orgRole: "owner"`, `serviceMode: true` | verified | `src/shared/lib/auth/org-context.ts:95-154` |
| Module access is decided by `decideModuleAccess`: global admin → allowed; `public` → allowed; no org role → denied; `adminOnly` → only with `MULTI_ORG=true` and a role in `multiOrgRoles`; else `roles` narrows | verified | `src/shared/lib/auth/permissions.ts:52-76`; ADR-05 |
| `requireModuleAccess(key)` calls `notFound()` when denied and redirects to `/no-organization` without an organization; `checkModuleAccess` returns `null` | verified | `src/shared/lib/auth/require-module-access.ts` |
| Named permissions: `defineModule({ permissions: { key: { defaultRoles, labelKey } } })`; `can(context, key)` allows a global admin, denies without org role, else checks `defaultRoles.includes(orgRole)`; an undeclared key throws `UnknownPermissionError` after recording | verified | `src/shared/lib/modules/define-module.ts:31-34`, `permissions.ts:113-147` |
| Declared permissions today: `organizations.manage-settings` and `uploads.delete-others`, both default `owner, admin`; both already have the `<resource>.<action>` shape | verified | `src/features/organizations/module.ts`, `src/features/uploads/module.ts`, `EXTENSION_POINTS.md` "Permissions", `PermissionKey` in `src/extension-points.generated.ts:161` |
| `modules.<module>.permissions.<key>: OrgRole[]` in `gato.config.ts` replaces a permission's default roles; the config check rejects unknown keys but does **not** check the role names in the list (only the TypeScript type does) | verified | `src/shared/lib/modules/gato-config.ts:66,119,177-184,444-459` |
| `modules.<module>.access` replaces all three of `roles`, `adminOnly`, `multiOrgRoles` (an omitted field becomes `undefined`) | verified | `configuredModule` in `gato-config.ts:462-490` |
| `can()` is used by `defineCommand({ permission })` in `runCommand`, by navigation items with `permission` (`getNavEntries`, also in the browser through the sidebar), by `/organization/page.tsx` and by `uploads` delete | verified | `src/shared/lib/commands/run-command.ts:228-235`, `src/shared/lib/modules/nav.ts:19-21`, `src/app/[locale]/(app)/organization/page.tsx:22`, `src/features/uploads/services/commands/upload-commands.ts:35` |
| The module registry used by `can()` is client-safe data that already imports `src/gato.config.ts` (`modules.data.generated.ts` → `applyGatoConfig`) | verified | `src/modules.data.generated.ts:2-20`; ADR-05, ADR-100 |
| The better-auth organization plugin runs with its default roles (no `roles`, no `ac`, no `dynamicAccessControl`); its own endpoints check `member:update`, `invitation:create` etc. against `ownerAc`/`adminAc`/`memberAc` | verified | `src/shared/lib/auth/index.ts:371-395`; better-auth `dist/plugins/organization/access/statement.mjs` |
| When `roles` is passed to the better-auth organization plugin, server-side `hasPermission` uses **only** those roles (`{ ...options.roles \|\| defaultRoles }`), so `owner`, `admin`, `member` must be passed too; role validation accepts `defaultRoles ∪ options.roles` | verified | better-auth 1.7.30 `dist/plugins/organization/has-permission.mjs:21`, `routes/crud-members.mjs:307`, `routes/crud-invites.mjs:105-125` |
| better-auth's `update-member-role` refuses unknown role names (`ROLE_NOT_FOUND`), refuses a non-owner touching an owner or granting `owner`, and refuses the last owner demoting themselves; it has **no** rule against an admin granting a role with more permissions than the admin has | verified | `routes/crud-members.mjs:284-331` |
| better-auth dynamic access control (`organizationRole` table, `/organization/create-role` etc.) registers its endpoints only when enabled; it merges a stored role's permissions into a static role of the same name, and `adminAc` holds `ac: [create, read, update, delete]`, so enabling it would let every organization admin create roles | verified | `organization.mjs:568-577,663`; `has-permission.mjs:30-38`; `statement.mjs` |
| `orgRoleGuardPlugin` rejects any `role` other than exactly `owner`, `admin`, `member` on `/organization/invite-member` and `/organization/update-member-role` (code `INVALID_ORGANIZATION_ROLE`), which also blocks comma lists | verified | `src/shared/lib/auth/org-role-guard-plugin.ts`; plan `2026-11-26-auth-events-role-and-leave-fixes.md` |
| With `MULTI_ORG=false` only a global admin may call the organization member endpoints (`single-org-guard`); the dynamic role paths are already in that list | verified | `src/shared/lib/auth/single-org-guard.ts` |
| Members screen (`/users` for non-global-admins): role select offers `admin` and `member` (`ASSIGNABLE_ROLES`), calls `authClient.organization.inviteMember` / `updateMemberRole` directly; `canManage` is `owner` or `admin` | verified | `src/features/organizations/components/organization-members.tsx:42-43,67-68,107,151` |
| Global admins see `UsersManager` on `/users`; it can invite a user with organization role `admin` or `member` (`users.invite`, schema `z.enum([admin, member])`) but **cannot change an existing member's organization role**; with `MULTI_ORG=false` nothing in the UI can change an organization role after the invitation | verified | `src/app/[locale]/(app)/users/page.tsx`, `src/features/users/contracts/user-account.schemas.ts:8`, `invite-user-dialog.tsx:150-164`; no `updateMemberRole` call outside `organization-members.tsx` |
| Sign-up by invitation stores `toOrgRole(invitation.role)`, so a custom invitation role would silently become `member` | verified | `src/features/organizations/services/signup-membership.ts:87` |
| Core events type every role field as `z.enum([owner, admin, member])` (`member-added`, `member-removed`, `member-role-changed`, `users.invited`); `organization-events.ts` passes roles unchecked so the bus refuses others, so today a custom role would fail the emit | verified | `src/shared/lib/events/core-events.ts:5-40`, `src/shared/lib/auth/organization-events.ts:126-130` |
| The last-owner rules: better-auth refuses the last owner's self-demotion and leaving; `users.remove`/ban count sole-owner organizations with a row lock (`soleOwnerOrganizationCount`) | verified | `crud-members.mjs:291-299`, `src/features/users/services/commands/last-admin-guard.ts:31-50` |
| `src/gato.config.ts` is data the worker imports; per-locale text in config has a precedent: `branding.email.footer: Partial<Record<Locale, string>>` | verified | ADR-100; `gato-config.ts:84-89` |
| Project message overrides (`src/gato.messages.ts`) only replace existing keys; a project cannot add new keys to core namespaces | verified | ADR-97 |
| Dev console: `can`/module checks record `permission` entries with `reason` (`global-admin`, `default-roles`, ...); the modules tab lists each permission with its default roles | verified | `src/shared/lib/devtools/kinds.ts:96-113`, `src/features/devtools/services/snapshot.ts:141`, `client/tabs/modules/index.tsx:173-180` |
| The dev console labels an **allowed** `can()` decided by default roles "Not in the default roles of this permission" (one reason string for both outcomes) | verified | `src/features/devtools/client/messages/en.json:115`, `tabs/permissions/index.tsx:15` |
| `src/shared/lib/auth/`, `src/features/organizations/services/`, `src/features/users/services/`, `src/shared/lib/events/`, `src/shared/lib/commands/`, `src/features/devtools/services/` are on the critical mutation-gate list; `src/shared/lib/modules/gato-config.ts` is not | verified | `mutation-gate.json` |
| A `"use server"` export that calls `getOrgContext`/`requireModuleAccess` must call `assertServiceModeConfirmed` before Prisma (architecture test) | verified | `src/__tests__/server-entrypoints-guard.test.ts`, AGENTS.md "Tests" |
| `defineCommand` has `access: "member" \| "module" \| "global-admin"` and an optional `permission` checked after the confirmation and input parse | verified | `src/shared/lib/commands/define-command.ts:16,47`, `run-command.ts:200-235` |
| The extension-point catalog lists permissions and generates `PermissionKey`; the "Permissions" heading text comes from the CLI generator | verified | `packages/gato-cli/src/generate/extension-points.ts:16-96`, `EXTENSION_POINTS.md:146-153` |
| The webhooks plan publishes `organizations.member-role-changed` and the other member events with their `role` fields as a payload contract and states that receivers must ignore unknown enum values | verified | `docs/specs/2026-12-19-webhooks-module.md` D3 and "Goals" 5 |

## Lessons from the reference project

Read-only review of the reference app's `auth-acl.ts`, `auth-permissions.ts`, `routePermissions.ts`, middleware and actions:

- Statements were declared once and roles built by spreading other roles' statements: readable and type-safe. Kept: custom roles here are built on a base and listed explicitly; a project may share lists with TypeScript constants.
- The route-to-permission map used singular resource names (`grant`) while the statements used plural (`grants`), the map was imported nowhere, and the middleware check was commented out. Lesson: a permission key must be checked against the declared catalog at compile time (`PermissionKey`) and at startup; route protection must sit in the page guard, not in an optional middleware map.
- An unknown role fell back to the lowest business role's statements, silently. Lesson: fall back to the least privilege and say so (log, dev console).
- Checks were spread over a few server actions with ad hoc helpers. Lesson: one decision function (`can`) shared by pages, commands, navigation and the dev console.

## Decisions

Rule for every decision: user-visible messages are i18n keys with text for every locale the project declares (`gato locales` lists them; GatoJS itself: `pl` and `en`), never literals in code. Role labels of custom roles are data in `src/gato.config.ts` with one label per project locale (D11).

### D1. Static roles in the project config or dynamic roles per organization

Alternatives: (a) static custom roles declared in `src/gato.config.ts`, the same for every organization of the app, changed by a deploy; (b) dynamic roles per organization stored in the database (better-auth dynamic access control: `organizationRole` table, `/organization/create-role`), edited by organization owners in a UI; (c) both now.

Recommendation: (a), because:
- `can()` stays synchronous and runs in the browser for navigation (`nav.ts`); (b) needs a per-request database read in every check and an async `can`, a change to every caller.
- The roles a business app needs are part of its product design (the app's code checks them), not something each customer invents; the reference project had fixed roles.
- (b) needs its own escalation model: better-auth gives every organization `admin` the `ac` statement (create, update, delete roles) and merges a stored role into a static role of the same name, so turning it on without extra guards lets an admin define what an admin may do.
- (b) needs user-entered labels (not i18n keys), a roles editor, a migration, isolation tests and a delete policy for roles in use. It can come later on top of (a): the catalog of permissions and the assignment rule of D9 are the parts (b) would reuse.

(c) doubles the scope for one consumer.

Decided by:

### D2. Where and how a project declares a custom role

Alternatives: (a) a top-level `organizationRoles` map in `src/gato.config.ts`: `{ <name>: { base: "member" | "admin", label: { <locale>: string }, permissions: PermissionKey[], ownerOnly?: true } }`; (b) roles declared by a project module in `module.ts` (`defineModule({ roles })`); (c) a new file `src/gato.roles.ts`.

Recommendation: (a), because roles are an app-wide product decision like the other settings in `gato.config.ts` (ADR-100), the file is already data the worker and the browser load, and `PermissionKey` already types the keys there. (b) lets two modules declare the same name and ties the role to one module's lifecycle (disabling it would remove roles members hold). (c) adds a sixth project file and a generator change for no gain.

Example (illustrative names):

```ts
const invoiceReader = ["invoices.view", "invoices.export"] as const;

export default defineGatoConfig({
  organizationRoles: {
    accountant: {
      base: "member",
      label: { en: "Accountant", pl: "Księgowy" },
      permissions: [...invoiceReader, "invoices.issue"],
    },
    "finance-admin": {
      base: "admin",
      label: { en: "Finance admin", pl: "Administrator finansów" },
      permissions: [...invoiceReader, "invoices.issue", "invoices.void"],
      ownerOnly: true,
    },
  },
});
```

Validation at load (`gatoConfigProblems`, so `npm run dev`, `build` and the worker all refuse a bad file): name matches `^[a-z][a-z0-9-]{0,31}$`; not `owner`, `admin`, `member` (built-in) and not `user`, `superadmin` (global role names, to avoid confusing two levels); at most 20 roles; `base` is `member` or `admin`; every permission is declared by an enabled module and appears once; a non-empty label of at most 40 characters for every project locale and no label for an undeclared locale; role names in `modules.<module>.permissions.<key>` lists are built-in roles (D5). The checks live in `src/shared/lib/auth/role-config.ts` (critical gate, D15) and `gato-config.ts` calls them.

Decided by:

### D3. What a custom role means: base plus grants

Alternatives: (a) a custom role = its base's behaviour everywhere plus extra permissions (grants only); `OrgContext.orgRole` stays the base role, a new `memberRole` carries the stored name; (b) a custom role is a new value of `orgRole` with no base, and every module access list, default role list and slot must name it; (c) like (a) plus a `deny` list to remove base permissions.

Recommendation: (a), because every existing check (`orgRole === "admin"` in project code, module `roles`, `multiOrgRoles`, slot `roles`, better-auth member management, the home-path check in `gato-config-app.ts`) keeps a correct answer without change: a custom role passes exactly where its base passes. Permission sets only grow, so "role A has no more than role B" is a subset test, which keeps the escalation rule (D9) simple and testable. (b) silently denies a custom role everything GatoJS modules ship until the project lists it in every module, and breaks `OrgRole` exhaustiveness in project code. (c) makes sets non-monotonic (an admin-based role without `organizations.manage-settings` would still pass better-auth's `organization:update`, which GatoJS does not control), so a deny would be a promise the system cannot keep; a project that needs a narrower role bases it on `member` and lists what it needs.

Consequences: `OrgContext` gains `memberRole: string` (the stored, declared name; `"owner"` in service mode). `AccessContext` and `PermissionContext` gain an optional `memberRole`; without it a check behaves as today. The permission set of a role is `{ key | base ∈ effective default roles of key } ∪ grants`; for a built-in role it is just the first part.

Decided by:

### D4. Resource × action model and how modules declare it

Alternatives: (a) keep the existing flat `permissions` map in `defineModule`; a key is `<resource>.<action>` in lowercase kebab-case (`^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$`), a resource belongs to exactly one module (checked), a module may use several resources (`invoices.issue`, `credit-notes.issue`); (b) a better-auth style statement object per module (`resources: { invoices: ["view", "issue"] }`) and `can(context, { invoices: ["issue"] })`; (c) (a) plus wildcard grants `invoices.*`.

Recommendation: (a), because both shipped permissions already have this shape, `can(context, "invoices.issue")` stays a string typed by the generated `PermissionKey`, the extension-point catalog and `gato.config.ts` overrides keep working, and every action keeps its own label and default roles. (b) changes every caller and the catalog format for the same expressive power. (c) silently grants actions a module adds in a later version (a new `invoices.void` would reach every role holding `invoices.*`); explicit lists plus TypeScript constants (D2 example) give reuse without that risk.

GatoJS permissions are not added to better-auth's statements: better-auth keeps checking only its own endpoints, with the base role's statements (D10). Key format and resource ownership are checked at load (`permissionKeyProblems`); a project module with a key in another shape fails with a message naming it (release note line).

Decided by:

### D5. Relation to the existing named permissions and their overrides

Alternatives: (a) `can(context, key)` stays the one check; a built-in role's grants are changed only in `modules.<module>.permissions.<key>` (built-in names only, now also checked at load); a custom role's grants are listed only in its definition; (b) allow custom names in `modules.<module>.permissions` too, the effective set being the union; (c) move all grants into role definitions and drop `modules.<module>.permissions`.

Recommendation: (a), because each role then has one place that says what it gets, the existing override keeps its meaning, and the config check can say where a grant belongs ("accountant is not a built-in role; grant it in organizationRoles.accountant.permissions"). (b) gives two places for one fact. (c) breaks every project that overrides defaults today.

Decided by:

### D6. Protecting pages, routes, commands and UI

Alternatives: (a) `requirePermission(key)` (page guard: module access of the module that declares the key, then `can`; `notFound()` when denied, like `requireModuleAccess`) and `checkPermission(key)` (returns the context or `null`); commands keep `defineCommand({ permission })`; plain server actions call `can()` after `getOrgContext()` and `assertServiceModeConfirmed`; the UI hides with the same `can` (server-computed booleans passed as props, or `can` on the client with the layout's access context, as navigation does today); module access lists stay on built-in roles; (b) a route-to-permission map in the proxy (the reference project's approach); (c) custom role names allowed in module `roles`/`multiOrgRoles` and slot `roles`.

Recommendation: (a), because it reuses the existing guard order and the service-mode contract unchanged (a permission check never replaces `assertServiceModeConfirmed`), and a page guard cannot be skipped by a missing map entry (ADR-11: hiding is not protection). (b) runs on the edge without the database and drifts from the pages (the reference project's map was dead). (c) duplicates what a permission expresses: "only accountants open `/invoices`" is `requirePermission("invoices.view")`.

Decided by:

### D7. Global admin and superadmin bypass

Alternatives: (a) unchanged: a global `admin` or `superadmin` passes every module access and every `can()` check (reason `global-admin`); a superadmin in service mode acts as `owner` with `memberRole: "owner"` and every write still needs the confirmation; (b) global admins act only through their organization role.

Recommendation: (a), because ADR-08 and ADR-21 define global admins as the app's operators, the users panel and service mode depend on it, and (b) would lock the operator out of organizations whose roles they do not hold. Custom roles never apply to global roles (non-goal).

Decided by:

### D8. Backward compatibility and roles that are no longer declared

Alternatives for a stored role that is not declared (a removed custom role, a comma list from before the role guard, a typo written by a script): (a) act as `member` with no grants, record the dev console context with the stored name, and `logger.warn` once per process and name (`ORGANIZATION_ROLE_UNKNOWN`); the members screen shows the stored name with "(removed role, acts as Member)"; (b) deny the organization (`NoOrganizationError`), locking the person out; (c) refuse to start when any membership holds an undeclared role.

Recommendation: (a), because it matches ADR-08's rule (an unknown value narrows to the lowest role), never grants more, keeps people working while an owner reassigns them, and costs no startup query. (b) punishes members for a deploy; (c) blocks a deploy on data and needs a database read at startup in the worker too.

A project with no `organizationRoles` keeps today's behaviour: the catalog has the three built-in roles, `can()` returns the same answers, better-auth gets roles with the same statements as its defaults, events carry the same values, the role pickers offer the same options. Removing a role from the config is documented as "reassign its members first"; pending invitations with a removed role join as `member` (D12).

Decided by:

### D9. Who may assign which role (privilege escalation)

Alternatives: (a) one pure rule, `decideRoleAssignment`, used by every write path and by the UI pickers:
- a global `admin`/`superadmin` may assign any declared role except `owner`, to anyone except an owner (users panel commands);
- an `owner` may assign any declared role, including `owner` (better-auth's creator rule, unchanged);
- anyone else needs better-auth's `member:update` (or `invitation:create` for an invitation), which only `admin`-based roles have, and then may assign role R only if R is not `owner`, R is not `ownerOnly`, permissions(R) ⊆ permissions(own role), and, for a change, permissions(target's current role) ⊆ permissions(own role) (no demoting someone who can do more);
- a requested name that is not declared, or a comma list, is refused (`INVALID_ORGANIZATION_ROLE`); a refused assignment returns `ROLE_NOT_ASSIGNABLE`;

(b) only owners may assign custom roles; (c) rely on better-auth's checks only.

Recommendation: (a), because it closes the gap better-auth leaves (an admin could otherwise hand out a role with permissions the admin lacks, then ask a friend to use it), still lets admins hand out ordinary roles without bothering the owner, and gives one function the UI and the server share. (b) is safe but makes every custom role owner-only, which the `ownerOnly` flag already offers per role. (c) is the gap.

Where it runs: a `before` hook on `/organization/invite-member` and `/organization/update-member-role` (the existing `orgRoleGuardPlugin`, extended to read the actor's and the target's membership), `users.invite` and the new `users.set-organization-role` (D13). The hook runs before better-auth writes, so a refusal leaves no row.

Decided by:

### D10. better-auth configuration

Alternatives: (a) pass `roles` to the organization plugin built from the catalog: `owner → ownerAc`, `admin → adminAc`, `member → memberAc` (better-auth's own exports) and each custom role → `ac.newRole(<base>.statements)`; no `ac` option for GatoJS permissions, no `dynamicAccessControl`, `creatorRole` stays `owner`; pass the same names to `organizationClient` only if a client-side check needs it (none does today); (b) add GatoJS permissions to better-auth statements and check them with `auth.api.hasPermission`; (c) leave better-auth unconfigured.

Recommendation: (a), because better-auth must know custom names or it refuses them (`ROLE_NOT_FOUND`), the three built-in roles must be passed explicitly (passing `roles` replaces its defaults in `hasPermission`), and member management then follows the base role as D3 promises. (b) makes `can` async and puts the catalog in two systems. (c) rejects every custom role at the endpoint.

Decided by:

### D11. Labels and i18n

Alternatives: (a) custom role labels are per-locale strings in the role definition (`label: { en, pl }`), one per project locale, checked at load (precedent: `branding.email.footer`); built-in labels stay `organizations.role.<role>` and are overridable in `src/gato.messages.ts`; one client and server helper turns a role name into its label (built-in key, custom label for the request locale, else the default locale's label, else "(removed role, acts as Member)" for an undeclared name); (b) a `labelKey` pointing at a message in a project module's `i18n/<locale>.json`; (c) show the role name without translation.

Recommendation: (a), because a role is defined in one place, a missing translation fails at load instead of showing a key, and it needs no project module just for labels. (b) splits one fact over two files and needs a cross-file check. (c) shows `finance-admin` to end users.

New and changed GatoJS messages (en/pl, table in the plan): `core.auth-errors.role-not-assignable`, `organizations.role-unknown`, users panel strings for the organization role column and command errors, dev console reason and roles section strings, and the corrected `default-roles` reason text.

Decided by:

### D12. Invitations with custom roles

Alternatives: (a) the inviter picks from the roles D9 allows; the role is validated at invitation time (hook or command); sign-up by invitation and better-auth's accept keep a declared role as stored; a role that is no longer declared when the invitation is used joins as `member`; (b) re-run the D9 rule at acceptance against the inviter's current role.

Recommendation: (a), because the decision belongs to the moment the inviter acts, and (b) would need the inviter's membership at acceptance (the inviter may have left) for little gain. Today's `toOrgRole(invitation.role)` in `signup-membership.ts` must change: it would turn every custom invitation into `member`.

Decided by:

### D13. Changing an organization role in the users panel

Alternatives: (a) a new command `users.set-organization-role` (`defineCommand`, `access: "global-admin"`, blocked while impersonating, service-mode confirmation through `runCommand`, D9 rule, emits `organizations.member-role-changed`), an "Organization role" column with a picker in the users table and a role picker with all assignable roles in the invite dialog; (b) leave it to the members screen (only reachable with `MULTI_ORG=true` by organization owners and admins); (c) let global admins call better-auth's `update-member-role` (they are often not members, so better-auth refuses with `MEMBER_NOT_FOUND`).

Recommendation: (a), because with `MULTI_ORG=false` (the default, and the shape of a single-company business app) nothing in the UI can change an organization role after the invitation today, so custom roles would be fixed forever. The command never touches an owner's row and never grants `owner`, so the last-owner rules are not involved.

Decided by:

### D14. Events

Alternatives: (a) role fields in core events become declared role names: `role` must be declared at emit time, `previousRole` is any single role name (it may be a removed role); (b) keep the three-value enum and send the base role; (c) send both `role` and `baseRole`.

Recommendation: (a), because audit logs and subscribers need the real role; (b) loses it; (c) can be added later without breaking anyone. Webhook receivers are told to ignore unknown enum values (webhooks spec), so new values are a compatible change; the release note says it, and if the webhooks module ships first, its payload snapshot records the widening as additive.

Decided by:

### D15. Where the code lives and the mutation gate

Alternatives: (a) all decision code in `src/shared/lib/auth/` (`role-catalog.ts`, `role-config.ts`, `role-assignment.ts`, `require-permission.ts`, changes in `permissions.ts`, `org-context.ts`, `org-role-guard-plugin.ts`), so the existing critical prefix covers it without a `mutation-gate.json` change; `gato-config.ts` only calls the checks; (b) put the config checks in `gato-config.ts` and add that file to the critical list.

Recommendation: (a), because privilege logic belongs to the critical area and a new critical file needs a human-approved list change; `gato-config.ts` has many non-security checks that would flood the gate. Every task's "Mutations to kill" names the security mutants (subset test inverted, `ownerOnly` ignored, base not applied, fallback granting more than `member`).

Decided by:

### D16. Dev console

Alternatives: (a) permission entries gain `memberRole` and the reason `role-grant`; context entries gain `memberRole` and `roleKnown`; the modules tab lists, per permission, the custom roles that grant it, and a new "Organization roles" section lists each role with its base and grants; the `default-roles` reason text becomes neutral ("Decided by the default roles of this permission"), fixing today's text for allowed checks; (b) only the reason.

Recommendation: (a), because "why can this person do that" is the first question when a custom role misbehaves, and the data is already in the catalog. The dev console stays development only.

Decided by:

### D17. Documentation, ADR and website

Alternatives: (a) ADR-108 "Organization roles are the three built-in roles plus static project roles built on a base, and one rule decides who may assign them"; amendments to ADR-08 (custom roles, `memberRole`, the unknown-role fallback now logs) and ADR-05 (module access stays on built-in roles; `requirePermission`); AGENTS.md "Auth" lines and a Task Router row; the `gato-extend` skill section "Add an organization role"; the `EXTENSION_POINTS.md` "Permissions" intro mentions `requirePermission` and `organizationRoles`; gatojs-docs "Auth and roles" concept page and project config reference; a website feature line; (b) docs only on the docs site.

Recommendation: (a), because agents read AGENTS.md and the skills, not the website, and the ADR records why dynamic roles were deferred.

Decided by:

## Open questions

Each has a recommendation; the plan assumes it. An answered question moves to Decisions with `Decided by`.

1. [open] Static roles in `src/gato.config.ts` now, dynamic per-organization roles later (D1)? Options: (a, Recommended) static now, dynamic as a separate spec once a project asks for it: one release, synchronous `can`, no new table; (b) dynamic now: a table, a roles editor, an async `can` in every caller, about twice the work and a new escalation surface; (c) both now: the sum of both.
2. [open] What happens to a member whose stored role is no longer declared (D8)? Options: (a, Recommended) acts as `member`, warning in the log and dev console: nobody is locked out, nobody gains; (b) loses access to the organization until reassigned: safest, but a deploy can lock out a whole team; (c) the app refuses to start: forces cleanup before deploy, needs a database read at startup.
3. [open] May a custom role have fewer permissions than its base (deny lists, D3)? Options: (a, Recommended) no, grants only; narrower roles are based on `member`: keeps the escalation rule a subset test; (b) yes: more expressive, but better-auth's own checks would still follow the base and contradict the deny.
4. [open] May a non-owner change a member whose current role has permissions the actor lacks (D9)? Options: (a, Recommended) no: an admin cannot demote a finance admin; (b) yes, as better-auth allows today for non-owner roles: simpler, but lets an admin strip a more trusted colleague.
5. [open] Users panel: add `users.set-organization-role` and a role column for global admins (D13)? Options: (a, Recommended) yes, in this plan: without it single-organization apps cannot change a role after the invitation; (b) later: custom roles are then usable only in multi-organization apps or at invitation time.
6. [open] Custom role labels (D11)? Options: (a, Recommended) per-locale strings in `gato.config.ts`, required for every project locale; (b) message keys in a project module's i18n files: consistent with modules, but two files per role and a cross-file check.
7. [open] Custom role names in module access lists and slot `roles` (D6)? Options: (a, Recommended) no, they pass through their base; pages narrow with `requirePermission`; (b) yes: finer module gating, but every list becomes a second place to grant access.
8. [open] Event payloads (D14)? Options: (a, Recommended) role fields carry the declared role name (custom names appear) in the same release: audit and webhooks see the real role; (b) carry the base role and add `memberRole` later: no new values for receivers, but the audit log shows "member" for an accountant.
