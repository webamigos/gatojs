# Release note: custom organization roles and permissions (RBAC) (squash body for `feat(auth):`)

GatoJS releases are cut by semantic-release from the squash commits (ADR-54), so this text is the body of the squash merge of `feat/rbac` and the source for the GitHub release. Decision: [ADR-108](../adrs/108-organization-roles-are-built-in-roles-plus-static-project-roles-built-on-a-base-and-one-rule-decides-who-may-assign-them.md) (organization roles are the built-in roles plus static project roles built on a base, and one rule decides who may assign them), with amendments to ADR-05 and ADR-08. Spec `docs/specs/2026-12-19-custom-roles-and-permissions.md`, plan `docs/plans/2026-12-19-custom-roles-and-permissions.md`.

## New

- **Custom organization roles in `src/gato.config.ts`**: `organizationRoles: { <name>: { base: "member" | "admin", label: { <locale>: string }, permissions: PermissionKey[], ownerOnly?: true } }`. A custom role behaves as its base everywhere and adds its permissions (grants only, nothing is taken away). Roles are static: the same for every organization, changed with a deploy. A wrong declaration stops startup with a `<path>: <problem>` line. See [ADR-108](../adrs/108-organization-roles-are-built-in-roles-plus-static-project-roles-built-on-a-base-and-one-rule-decides-who-may-assign-them.md).
- **`OrgContext.memberRole`**: `getOrgContext()` returns the stored role name in `memberRole` (`"owner"` in service mode) next to `orgRole`, which stays the base (`owner | admin | member`), so every existing check on built-in roles keeps its answer. `can(context, key)` honours a custom role's grants. Project code asks `can()`, never compares role names.
- **`requirePermission(key)` and `checkPermission(key)`** (`src/shared/lib/auth/require-permission.ts`): a page guard (module access, then `can()`, `notFound()` when either denies) and an action guard (context or `null`). Both count as session guards in the server entry point test; neither replaces `assertServiceModeConfirmed`. Navigation entries with a `permission` follow the member role.
- **`users.set-organization-role`** (command, `experimental` in the extension-point catalog) and an **"Organization role" column** in the users panel: with `MULTI_ORG=false` (the default) a global admin can now change a member's organization role and invite with any assignable role, custom roles included. Service-mode confirmation through `runCommand`, blocked while impersonating, conditional update (a concurrent change fails with `users.set-organization-role-failed`), emits `organizations.member-role-changed`.
- **Role pickers and labels**: the members screen and the invite dialogs offer exactly the roles the assignment rule allows (`assignableRoles`), with the per-locale labels from the config. The `users.invite-dialog` component handle gets an optional `roles` prop.
- **Dev console**: the Permissions tab explains a custom role's grant ("Granted by the member's role", the member role); the Modules tab lists the roles that grant each permission and a new "Organization roles" section. The `default-roles` reason now reads "Decided by the default roles of this permission".
- Versions: core 0.77.0, `gato-cli` 0.38.0 (the "Permissions" intro text of `EXTENSION_POINTS.md` mentions `requirePermission` and organization roles), `gatoFormat` stays 22 (no generated file changes shape). `create-gato-app` 0.6.11 (pins `gato-cli` 0.38.0); `@gatojs/env` and other modules are unchanged.

## Behaviour changes for projects

- **One assignment rule decides every role write** (`decideRoleAssignment` in `src/shared/lib/auth/role-assignment.ts`), in better-auth's `/organization/invite-member` and `/organization/update-member-role` (before better-auth writes), in `users.invite` and in `users.set-organization-role`. **An organization admin can no longer hand out a role with permissions the admin lacks**, change a member who can do more, or grant an `ownerOnly` role. **Nobody, owners included, can assign `owner` through invitations or role changes** (`ROLE_NOT_ASSIGNABLE`); ownership transfer waits for its own feature. An undeclared requested role (including comma lists such as `admin,member`) is refused with `INVALID_ORGANIZATION_ROLE`. better-auth alone allowed both.
- **Role fields of member events may carry custom role names**: `role` in `organizations.member-added`, `organizations.member-role-changed` and `users.invited` is a declared role, `previousRole` and `organizations.member-removed.role` any string up to 64 characters. Subscribers and webhook receivers must accept any string, not only `owner | admin | member`.
- **Config checks that may fail an existing project at startup**: permission keys must be `<resource>.<action>` in lowercase kebab-case, and a resource belongs to exactly one module; role names in `modules.<module>.permissions` and `modules.<module>.access` must be built-in roles (unknown names were ignored before; a custom role's grants go in its own definition).
- **An undeclared stored role** (a removed role, a comma list, an empty value) acts as `member` with no grants and logs `ORGANIZATION_ROLE_UNKNOWN` once per process and name; the dev console records `roleKnown: false`. A project without `organizationRoles` behaves as before.
- **Removing a role from the config**: reassign its members first. Members still holding it act as `member`; pending invitations with it join as `member` and cannot be resent (cancel and invite again).
- **Module access lists stay on built-in roles**: `roles`, `multiOrgRoles` and slot `roles` take only `owner | admin | member`; a custom role passes them through its base. "Only accountants open `/invoices`" is `requirePermission("invoices.view")`.

## Owner decisions (2026-12-21)

1. **`owner` is never assignable** (spec D9): not through an invitation, a role change or the users panel, by any actor. An organization owner may still change another owner's role, as better-auth allows (also when the stored value is a list containing `owner`); global admins and admin-based actors cannot touch an owner, and `users.set-organization-role` refuses such a member with `users.owner-role-locked`.
2. **`ownerOnly` restricts granting, not holding**: an organization admin may change or demote the holder of an `ownerOnly` role when the holder's permissions are a subset of the admin's.
3. **`resend` of an invitation**: the guard also decides on the role stored on the pending invitation, because better-auth renews it with that role; a pending invitation whose stored role is no longer declared blocks `resend` for everyone (cancel and invite again).
4. **A global admin may change a superadmin's organization role and their own** (spec D13): organization roles are not among the `ADMIN_TARGET_PATHS` protections (ADR-19).
5. **`/organization/remove-member` is unchanged** in this release: no assignment-style rule, better-auth's own rules apply.
6. **Time of check to time of use is accepted** on the better-auth endpoints: the guard reads the roles and better-auth writes afterwards without a conditional update, so a concurrent change by an owner within that window can be overwritten. `users.set-organization-role` updates conditionally and fails instead.
7. **`OrgContext.memberRole` is optional in the type** (2026-12-20), so project code and tests that build contexts by hand keep compiling.

## Known follow-ups

- An assignment-style rule for `remove-member` and `cancel-invitation` (an admin removing or cancelling for someone who can do more).
- Normalise legacy comma-list roles (`admin,member`) in stored memberships, reported by `gato doctor`.
- Drop the unused `currentRole` prop of `OrganizationMembers` (`src/features/organizations/components/organization-members.tsx`).
- Show `ownerOnly` in the dev console's "Organization roles" section, and compute `organizationRoles` once in `buildSnapshot`.
- `src/shared/lib/auth/permissions.ts` pulls the role catalog into the client bundle; it is config (public data, labels and permission keys, no secrets), but a server-only split would shrink the bundle.
- Stale `mutation-gate.json` entry for `src/features/organizations/services/queries/organization-queries.ts` (`{ select: { id: true, name: true, email: true } }` → `{}`): the gate reports it once the code it described is gone; removed in a separate commit on the release PR, for the owner's approval.

## Merge checklist

- [ ] `npm run test:mutation:gate` passes on the merged reports; any new `allowed` entry is proposed in a separate commit and approved by a human.
- [ ] `gato-security-review` on the whole `feat/rbac` diff: no open high or critical finding.
- [ ] Smoke: a fresh `create-gato-app` project with no `organizationRoles` and the same project with the plan's fixture F pass `npm run verify`.
- After the merge (owner approves tags): publish `gato-cli` 0.38.0, then `create-gato-app` 0.6.11; then gatojs-docs and gatojs-website (RBAC T11).

Task PRs: #575 (T1), #576 (T2), #577 (T3), #579 (T4), #578 (T5), #581 (T6), #582 (T7), #580 (T8), #583 (T9: ADR-108, amendments, `AGENTS.md`, skills); T10 (versions, this note) on the `feat/rbac` branch.
