# ADR-108: Organization roles are the built-in roles plus static project roles built on a base, and one rule decides who may assign them

**Status:** Proposed
**Date:** 2026-12-21
**Decided by:** an agent with the owner (spec questions 1 to 8 answered on 2026-12-19; known limits accepted on 2026-12-21)

## Context

Business apps built on GatoJS need organization roles beyond `owner | admin | member` ([ADR-08](08-two-role-levels-global-and-organization.md)): an accounting app wants a role that issues invoices but does not manage members. Before this decision a project could only move the three built-in roles in and out of a permission's default list (`modules.<module>.permissions` in `src/gato.config.ts`); a stored role GatoJS did not know was silently read as `member`. better-auth refuses role names it was not given, and when it accepts them it has no rule against an organization admin handing out a role with permissions the admin lacks.

## Decision

1. **Static roles in the project config** (spec D1, D2). A project declares custom roles under `organizationRoles` in `src/gato.config.ts`: `{ <name>: { base: "member" | "admin", label: { <locale>: string }, permissions: PermissionKey[], ownerOnly?: true } }`. They are the same for every organization and change with a deploy. Roles edited per organization in the database are not offered. The config check (`organizationRolesProblems` in `src/shared/lib/auth/role-config.ts`, called by `gatoConfigProblems`) refuses at startup: a name outside `^[a-z][a-z0-9-]{0,31}$`, a built-in (`owner`, `admin`, `member`) or global (`user`, `superadmin`) name, more than 20 roles, a base other than `member` or `admin`, an unknown, duplicate or disabled-module permission, a missing, empty, longer than 40 characters or extra-locale label, and an `ownerOnly` that is not `true`.
2. **Base plus grants** (D3). A custom role behaves as its base everywhere and adds its permissions; nothing is ever taken away. `buildRoleCatalog` (`src/shared/lib/auth/role-catalog.ts`) computes each role's permission set as the base's default permissions plus its grants; `roleCatalog` (`project-roles.ts`) is the project's catalog. `getOrgContext()` returns `orgRole` = the base and the new `memberRole` = the stored name (`"owner"` in service mode), so every existing check on built-in roles keeps a correct answer.
3. **Permission keys** (D4). A key is `<resource>.<action>` in lowercase kebab-case, and a resource belongs to exactly one module (`permissionKeyProblems`). No wildcards. GatoJS permissions are not added to better-auth's statements.
4. **One place per grant** (D5). `can(context, key)` stays the one check. A built-in role's grants change only under `modules.<module>.permissions.<key>`; a custom role's grants only in its definition. Custom or unknown names in a permission override are refused (`roleNameProblems`).
5. **Guards** (D6). Pages call `requirePermission(key)` (`src/shared/lib/auth/require-permission.ts`): access to the module that declares the key, then `can()`, `notFound()` when either denies. Actions call `checkPermission(key)` (context or `null`) or `can()`; commands keep `defineCommand({ permission })`. Both count as session guards in the server entry point test and never replace `assertServiceModeConfirmed`. Module access lists (`roles`, `multiOrgRoles`) and slot `roles` stay on built-in roles; a custom role passes them through its base ([ADR-05](05-a-module-definition-is-client-safe-data.md), amended).
6. **Global admins** (D7). A global `admin` or `superadmin` passes every module access and `can()` check as before (`global-admin`). Custom roles never apply to global roles.
7. **Undeclared stored roles** (D8). A stored role that is not declared (a removed role, a comma list such as `admin,member`, an empty value) acts as `member` with no grants, logs `ORGANIZATION_ROLE_UNKNOWN` once per process and name, and records `roleKnown: false` in the dev console. A project without `organizationRoles` behaves as before.
8. **One assignment rule** (D9). `decideRoleAssignment` (`src/shared/lib/auth/role-assignment.ts`) decides every role write; `assignableRoles` lists the roles the same rule allows, for the pickers. In order:
   - a requested role that is not declared (including comma lists, arrays, non-strings) → `INVALID_ORGANIZATION_ROLE`;
   - `owner` is never assignable, for any actor, through an invitation or a role change (no ownership transfer in this stage) → `ROLE_NOT_ASSIGNABLE`;
   - a global `admin`/`superadmin` may assign any other declared role, except to a member whose current role is `owner`;
   - an organization `owner` may assign any other declared role, to anyone, including another owner (better-auth allows an owner to change an owner);
   - anyone else needs an `admin` base, and the requested role must not be `ownerOnly`, its permissions must be a subset of the actor's, and for a change the target's current permissions must be a subset of the actor's (no demoting someone who can do more) and the target must not be `owner`.

   It runs in the `before` hook of `/organization/invite-member` and `/organization/update-member-role` (`orgRoleGuardPlugin` in `src/shared/lib/auth/org-role-guard-plugin.ts`, before better-auth writes), in `users.invite` and in `users.set-organization-role`.

9. **The better-auth endpoints** (D9, T4 review round). The guard reads the session (401 without one), the target organization (`body.organizationId`, empty or `null` falls back to the active organization, any other non-string is refused), the actor's membership in it and, for an update, the target member by `id` and `organizationId` (not found → `ROLE_NOT_ASSIGNABLE`). For `invite-member` with `resend: true` it also decides on the role stored on the pending invitation, because better-auth renews the invitation with that role.
10. **better-auth configuration** (D10). `organization({ roles: betterAuthOrganizationRoles(roleCatalog) })` (`src/shared/lib/auth/organization-access.ts`): better-auth's own `ownerAc`, `adminAc`, `memberAc`, and each custom role gets its base's statements, so member management follows the base. No `ac` for GatoJS permissions, no `dynamicAccessControl`.
11. **Events** (D14). `role` in `organizations.member-added`, `organizations.member-role-changed` and `users.invited` must be a declared role at emit time; `previousRole` and `organizations.member-removed.role` are any string of at most 64 characters (they may describe a removed role). Sign-up and accept keep a declared invitation role and turn an undeclared one into `member`.

### Owner decisions and known limits (2026-12-21)

- `owner` is never assignable through invitations or role changes, by anyone. An organization owner may change another owner's role, also when the stored value is a list containing `owner`, as better-auth allows. Global admins and admin-based actors cannot touch an owner: the rule refuses a target whose role is `owner`, better-auth refuses a non-owner changing a member whose role list contains `owner`, and `users.set-organization-role` refuses any stored list containing `owner` (`users.owner-role-locked`).
- An admin may change or demote the holder of an `ownerOnly` role when the holder's permissions are a subset of the admin's: `ownerOnly` restricts granting, not holding. `/organization/remove-member` has no assignment-style rule in this release; better-auth's own rules apply.
- Time of check to time of use: the better-auth guard reads roles and better-auth writes afterwards without a conditional update, so a concurrent change by an owner within that window can be overwritten. Accepted. `users.set-organization-role` updates with the read role as a condition and fails with `users.set-organization-role-failed` when it changed.
- A pending invitation whose stored role is no longer declared blocks `resend` for everyone (the stored role is refused as undeclared): cancel it and invite again.
- A global admin may change a superadmin's organization role and their own (D13): organization roles are not among the `ADMIN_TARGET_PATHS` protections of [ADR-19](19-superadmin-is-a-service-role-and-its-accounts-are-untouchable-for-admin.md).

## Rejected alternatives

- Dynamic roles per organization now (better-auth dynamic access control, an `organizationRole` table, a roles editor): `can()` would become async and need a database read in every check, including navigation in the browser; better-auth gives every organization `admin` the `ac` statement, so an admin could define what an admin may do; it needs user-entered labels, a migration and a delete policy. It can come later on top of the catalog and the assignment rule.
- Both static and dynamic roles now: twice the scope for one consumer.
- Deny lists (a custom role with fewer permissions than its base): permission sets would stop growing monotonically, so "A has no more than B" is no longer a subset test, and an admin-based role without `organizations.manage-settings` would still pass better-auth's `organization:update`, which GatoJS does not control. A narrower role is built on `member`.
- Custom names in module access lists (`roles`, `multiOrgRoles`) and slot `roles`, or a custom role as a new `orgRole` with no base: every shipped module would deny the role until listed everywhere, and `OrgRole` exhaustiveness breaks in project code; "only accountants open `/invoices`" is `requirePermission("invoices.view")`.
- Wildcard grants (`invoices.*`): a module's later version would silently grant its new actions; explicit lists plus TypeScript constants give reuse without that risk.
- A route-to-permission map in the proxy (the reference project's approach): it runs without the database, drifts from the pages, and a missing entry skips the check.
- Only owners assign custom roles: safe, but makes every role owner-only; the `ownerOnly` flag offers that per role.
- Relying on better-auth's checks alone: an admin could hand out a role with permissions the admin lacks.
- Roles declared in `module.ts` or a separate `src/gato.roles.ts`: two modules could declare one name and disabling a module would remove roles members hold; a sixth project file adds a generator change for no gain.

## Consequences

- Project code never compares `memberRole` or `orgRole` with a role name; it asks `can(context, key)`, `requirePermission(key)` or `checkPermission(key)`.
- A new path that writes `member.role` or `invitation.role` must call `decideRoleAssignment` before the write; a picker lists `assignableRoles`.
- Removing a role from the config: reassign its members first. Members still holding it act as `member`; pending invitations with it join as `member` and cannot be resent.
- Subscribers and webhook receivers must accept any string in event role fields.
- Existing projects may fail the new config checks: permission keys must be `<resource>.<action>` with one owning module per resource, and role names in `modules.<module>.permissions` and `modules.<module>.access` must be built-in roles (unknown names were ignored before).
- An organization owner can no longer grant `owner` through better-auth (better-auth alone allows it); ownership transfer waits for its own feature.
- All decision code lives under `src/shared/lib/auth/`, so the critical-file mutation gate covers it without a `mutation-gate.json` change.

## Enforcement

Paths below are under `src/shared/lib/auth/__tests__/` unless stated.

- Declaration checks (decision 1): `role-config.test.ts` ("organizationRolesProblems on role names", "… on a role's base", "… on a role's ownerOnly flag", "… on a role's permissions", "… on a role's label"); wiring and startup failure: `src/shared/lib/modules/__tests__/gato-config-organization-roles.test.ts` ("throws GatoConfigError naming a role whose base is owner").
- Base plus grants (2): `role-catalog.test.ts` ("buildRoleCatalog under config F", and the `test.prop` "role catalog invariants": a custom role holds at least its base's permissions); `project-roles.test.ts`; `org-context-member-role.test.ts` ("getOrgContext with a custom role built on member", "… built on admin"); `can-member-role.test.ts` ("can with a custom role that grants a permission", "can when the member role does not match the organization role"); `src/shared/lib/commands/__tests__/run-command-member-role.test.ts`.
- Key format and resource ownership (3): `role-config.test.ts` ("permissionKeyProblems", "rejects a resource declared by two modules"); no GatoJS key in better-auth statements: `organization-access.test.ts` ("adds no GatoJS permission to better-auth statements").
- One place per grant (4): `role-config.test.ts` ("roleNameProblems": "points a custom role in a permission override to its own definition", "rejects an undeclared role in a permission override").
- Guards (5): `require-permission.test.ts` ("requirePermission", "checkPermission"); `require-permission-module-disabled.test.ts` (module access first); `permission-module.test.ts`; `src/__tests__/server-entrypoints-guard.test.ts` ("requirePermission and checkPermission as session guards"); built-in names only in module access: `role-config.test.ts` ("explains that module access uses built-in roles for multiOrgRoles"); navigation: `src/shared/lib/modules/__tests__/nav-member-role.test.ts`, `src/shared/components/__tests__/app-sidebar-member-role.test.tsx`.
- Global admins (6): `can-member-role.test.ts` ("allows a global admin without an organization role as global-admin"); `role-assignment.test.ts` ("decideRoleAssignment: global admins under F").
- Undeclared stored roles (7): `org-context-member-role.test.ts` ("getOrgContext with an undeclared stored role": acts as member, warns once per name, `roleKnown: false`); `org-context-member-role-no-config.test.ts`; `can-member-role.test.ts` ("can with an undeclared member role"); `role-catalog.test.ts` ("resolveMemberRole"); `org-context-member-role.integration.test.ts` (the role of the active organization only).
- Assignment rule (8): `role-assignment.test.ts`: "may not assign owner" for every actor ("decideRoleAssignment: an organization owner under F": "may not assign owner to a new invitee", "… to a current member"), the subset rule ("an organization admin under F": "may not change a files-admin, who can do more, even to member"), `ownerOnly` ("may not assign the owner-only trusted-admin although its permissions are a subset"), undeclared names ("decideRoleAssignment: undeclared requested roles"), the owner changing an owner ("may change another owner to admin, since the owner branch decides before the target check"), the `test.prop` "decideRoleAssignment and assignableRoles agree". `users.invite` and `users.set-organization-role`: `src/features/users/services/commands/__tests__/set-organization-role-command.test.ts` ("roles that cannot be assigned", "the owner's role is locked", including `owner,member`), `set-organization-role-command.integration.test.ts`, `invite-user-custom-role.integration.test.ts`, `src/features/users/contracts/__tests__/organization-role.schemas.test.ts`; the pickers: `src/features/organizations/services/queries/__tests__/organization-members-assignable-roles.test.ts`.
- better-auth endpoints (9): `org-role-guard-assignment.test.ts` (invite, update, undeclared roles, "session and database", "invite-member with resend", "shapes of organizationId in the body"); `org-role-guard-plugin.test.ts`; `role-assignment-endpoints.integration.test.ts` and `role-assignment-endpoints-no-config.integration.test.ts` on real better-auth, including isolation between organizations and "refuses a request without a session with 401 and keeps the row".
- better-auth configuration (10): `organization-access.test.ts`; `auth-config.test.ts`.
- Events and invitations (11): `src/shared/lib/events/__tests__/core-events-custom-roles.test.ts`, `core-events-no-roles-config.test.ts`; `src/features/organizations/services/__tests__/signup-membership-custom-roles.test.ts`, `custom-role-invitations.integration.test.ts`.
- Known limits: an admin demoting an `ownerOnly` holder is pinned by `role-assignment.test.ts` ("may change a trusted-admin, whose permissions the admin has, to member"); the owner lock on lists in `users.set-organization-role` is pinned by `set-organization-role-command.integration.test.ts` (`owner,member`, `member, owner`); better-auth's own refusal of a non-owner changing a member whose list contains `owner`, the TOCTOU window, the blocked `resend` of an undeclared stored role and a global admin changing a superadmin's or their own organization role have no dedicated test (convention only, recorded here).
- The critical-file mutation gate (`mutation-gate.json`) covers `src/shared/lib/auth/`.

## Sources

- [Spec](../specs/2026-12-19-custom-roles-and-permissions.md), decisions D1 to D17.
- [Plan](../plans/2026-12-19-custom-roles-and-permissions.md), tasks T1 to T9 and the T4 review round.
- ClickUp task 1k61qurbx8v "Custom roles and permissions (RBAC)".
