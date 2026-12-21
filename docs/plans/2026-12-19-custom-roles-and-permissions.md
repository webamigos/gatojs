# Custom organization roles and permissions (RBAC): plan

Spec: [`2026-12-19-custom-roles-and-permissions.md`](../specs/2026-12-19-custom-roles-and-permissions.md). Base: `main` at `38c14a12` (GatoJS 0.122.0, core 0.76.0, `packages/gato-cli` 0.37.0, `gatoFormat` 22, better-auth 1.7.30). Task mode: strict (the GatoJS repository has `gato/gato.json`; `npm run task:mode` prints `strict`).

**The owner answered the spec's open questions 1 to 8 on 2026-12-19 with the recommended options, which this plan follows.** In short: static roles in `src/gato.config.ts` (no database roles), undeclared stored roles act as `member`, grants only (no deny lists), a non-owner cannot change a member who can do more, a new `users.set-organization-role` command for global admins, per-locale labels in the config, module access lists stay on built-in roles, event role fields carry the declared role name. A different answer to question 1 replaces this plan; a different answer to 2 to 8 changes the task named in the question's decision (D8 → T2, D3 → T1, D9 → T4, D13 → T6 and T7, D11 → T1 and T7, D6 → T1, D14 → T3).

Integration branch: `feat/rbac`, created from `origin/main` before T1. Every task is one branch and one PR into `feat/rbac`; versions are bumped once, in T10, which opens the PR from `feat/rbac` to `main`.

Owner decision 2026-12-19 (ClickUp 1k61qurbx8v): spec and plan now, before user events; implementation later. If the user events plan or the webhooks plan merge first, rebase `feat/rbac` on `main` before T1 and re-check the seams of T3 (events) and T6 (users commands): both plans edit `src/shared/lib/events/` and `src/features/users/services/commands/`.

## Who this plan is for

A developer joining in January 2027 should be able to take any task alone. Read in this order: the spec sections "Brief", "Terms used in this spec" and "Current state"; `AGENTS.md` sections "Data and organizations", "Auth" and "Tests that try to break the code"; then the task. Each task says why it exists, which files and signatures it touches, its behaviors with literal expected values, the mutations its tests must kill, what "done" means and how to check it yourself. Skills: `.agents/skills/gato-task/SKILL.md` runs a task, `.agents/skills/gato-ship/SKILL.md` takes it to a PR, `.agents/skills/gato-code-review/SKILL.md` and `.agents/skills/gato-security-review/SKILL.md` review it.

What the feature does, in three lines: a project declares extra organization roles in `src/gato.config.ts`, each built on `member` or `admin` and granting named permissions (`invoices.issue`); `can()`, a new `requirePermission()`, navigation and commands honour them; one rule (`decideRoleAssignment`) decides who may hand out which role, on every write path and in every role picker.

## Fixture used by the behaviors

Behaviors below use one config, called **F**, so expected values are literals. Tests build it in the test file (mock `@/gato.config` with `vi.mock`, or pass it to the pure functions); never compute expected values from the catalog code.

```ts
const F = {
  modules: { uploads: { permissions: { "uploads.delete-others": ["owner"] } } },
  organizationRoles: {
    accountant: { base: "member", label: { en: "Accountant", pl: "Księgowy" }, permissions: ["uploads.delete-others"] },
    "office-admin": { base: "admin", label: { en: "Office admin", pl: "Administrator biura" }, permissions: [] },
    "files-admin": { base: "admin", label: { en: "Files admin", pl: "Administrator plików" }, permissions: ["uploads.delete-others"] },
    "trusted-admin": { base: "admin", label: { en: "Trusted admin", pl: "Zaufany administrator" }, permissions: [], ownerOnly: true },
  },
};
```

Permission sets under F (from the two shipped permissions: `organizations.manage-settings` default `owner, admin`; `uploads.delete-others` overridden to `owner`):

| Role | Permissions |
| --- | --- |
| `owner` | `organizations.manage-settings`, `uploads.delete-others` |
| `admin` | `organizations.manage-settings` |
| `member` | none |
| `accountant` | `uploads.delete-others` |
| `office-admin` | `organizations.manage-settings` |
| `files-admin` | `organizations.manage-settings`, `uploads.delete-others` |
| `trusted-admin` | `organizations.manage-settings` (owner only) |

Test locales are `pl` and `en` (`src/test/test-locales.ts`).

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The orchestrator writes `implement` to `.gato/phase` in the implementer's worktree; the implementer makes the tests green with the tests locked and reports a wrong test instead of fixing it; the orchestrator removes the phase file.
3. `test-reviewer` runs its checklist and `npm run test:mutation:task -- <changed files>`; every surviving mutant in a changed line is killed, justified as equivalent, or message/log text. `src/shared/lib/auth/`, `src/features/organizations/services/`, `src/features/users/services/`, `src/shared/lib/events/` and `src/features/devtools/services/` are critical: no gaps there.
4. Gates, as listed in each task. Integration tests set `INTEGRATION_DATABASE_URL` (and `INTEGRATION_REDIS_URL` where used) to the agent's own containers.

## Messages and locale

User-visible messages are i18n keys with `pl` and `en` text from the first commit. Custom role labels are data in `src/gato.config.ts` (spec D11), not keys. Behaviors assert the `en` text unless they say `pl`.

| Key | pl | en |
| --- | --- | --- |
| `core.auth-errors.role-not-assignable` (`src/app/messages/`) | Nie możesz nadać tej roli | You cannot assign this role |
| `organizations.role-unknown` | {role} (usunięta rola, działa jak Członek) | {role} (removed role, acts as Member) |
| `users.role-label` (exists, reused as the column header) | Rola w organizacji | Organization role |
| `users.organization-role-none` | Nie jest członkiem | Not a member |
| `users.toast-organization-role-changed` | Zmieniono rolę w organizacji | Organization role changed |
| `users.errors.role-not-assignable` | Tej roli nie można tu nadać | This role cannot be assigned here |
| `users.errors.not-a-member` | Ten użytkownik nie jest członkiem organizacji | This user is not a member of the organization |
| `users.errors.owner-role-locked` | Tutaj nie można zmienić roli właściciela | The owner's role cannot be changed here |
| `users.errors.set-organization-role-failed` | Nie udało się zmienić roli w organizacji | Could not change the organization role |
| `devtools` `permissions.reason.role-grant` (`src/features/devtools/client/messages/`) | Nadane przez rolę członka | Granted by the member's role |
| `devtools` `permissions.reason.default-roles` (changed text) | Decydują domyślne role tego uprawnienia | Decided by the default roles of this permission |
| `devtools` `permissions.memberRoleLabel` | Rola członka | Member role |
| `devtools` `modules.sections.organizationRoles` | Role w organizacji | Organization roles |
| `devtools` `modules.permissionGrantedItem` | {key} · {roles} + {granted} | {key} · {roles} + {granted} |
| `devtools` `modules.roleItem` | {name} (na bazie {base}): {permissions} | {name} (based on {base}): {permissions} |

Config check messages (T1) and log lines (T2) are developer-facing English literals like the existing `gatoConfigProblems` messages; they are listed in the tasks.

## Waves

At most two lanes at a time.

| Wave | Tasks | Notes |
| --- | --- | --- |
| 1 | T1 | the catalog every other task reads |
| 2 | T2, T3 | disjoint files: T2 `org-context.ts`, `permissions.ts`, `devtools/kinds.ts`; T3 `events/core-events.ts`, `organization-events.ts`, `signup-membership.ts`, `member-commands.ts` |
| 3 | T4, T5 | T4 after T1 and T3 (its integration behaviors emit custom roles); T5 after T2 (`permissions.ts`, `kinds.ts`); disjoint files |
| 4 | T6, T8 | T6 after T3 and T4; T8 after T2 and T5 |
| 5 | T7 | UI, after T4 and T6 |
| 6 | T9 | ADR-108, amendments, AGENTS.md, skills, generator text |
| 7 | T10 | versions, release note, reviews, PR to `main` |
| after merge | T11 | gatojs-docs and gatojs-website |

## Task table

| Task | Title | Branch | Depends on | Size | Who | Estimate |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | Role catalog and `organizationRoles` config check | `feat/rbac-t1-catalog` | none | M | senior | 1.5 days |
| T2 | `memberRole` in the context and custom grants in `can()` | `feat/rbac-t2-can` | T1 | M | senior | 1.5 days |
| T3 | Custom role names through events, sign-up and invitations | `feat/rbac-t3-events` | T1 | M | senior | 1 day |
| T4 | Assignment rule and better-auth roles | `feat/rbac-t4-assignment` | T1, T3 | L | senior | 2 days |
| T5 | `requirePermission`, `checkPermission` and navigation | `feat/rbac-t5-require-permission` | T2 | S | senior with junior pairing | 1 day |
| T6 | Organization role in the users panel commands | `feat/rbac-t6-users-commands` | T3, T4 | M | senior | 1.5 days |
| T7 | Role pickers and labels in the UI | `feat/rbac-t7-ui` | T4, T6 | M | junior with senior review | 1.5 days |
| T8 | Dev console: role grants and organization roles | `feat/rbac-t8-devtools` | T2, T5 | S | junior | 0.5 day |
| T9 | ADR-108, amendments, AGENTS.md, skills, catalog text | `docs/rbac-t9-adr` | T1 to T8 | S | junior | 1 day |
| T10 | Versions, release note, reviews, PR to `main` | `chore/rbac-t10-release` | T1 to T9 | S | junior with senior review | 0.5 day |
| T11 | gatojs-docs and gatojs-website | (other repositories) | T10 merged | S | junior | 1 day |

Total: about 13 working days for one developer with review; with two lanes about 9. Critical path: T1, T3, T4, T6, T7, T9, T10 (about 9 days).

## T1. Role catalog and `organizationRoles` config check

**Branch:** `feat/rbac-t1-catalog` · Depends on: none · Status: done · Size: M · Who: senior · Estimate: 1.5 days

Why: every other task asks the same questions (which roles exist, what each may do, what a stored name means). One pure catalog answers them, and the config check stops a bad declaration before the app starts. Spec D2, D3, D4, D5, D6, D11, D15.

Versions: none (integration branch).

Seams:

- `src/shared/lib/modules/gato-config.ts`:
  - `export interface GatoOrganizationRole { base: "member" | "admin"; label: Partial<Record<Locale, string>>; permissions: readonly string[]; ownerOnly?: boolean }`.
  - `GatoConfig.organizationRoles?: Record<string, GatoOrganizationRole>`; `ProjectGatoConfig.organizationRoles?: Record<string, Omit<GatoOrganizationRole, "permissions"> & { permissions: readonly PermissionKey[] }>` (with `CatalogKeyedMap` semantics: `never` keys give `Record<string, never>`).
  - `gatoConfigProblems` appends `organizationRolesProblems(config, modules, locales)` and `permissionKeyProblems(modules)`; `moduleProblems` appends `roleNameProblems` for `modules.<m>.permissions.<key>`, `modules.<m>.access.roles` and `modules.<m>.access.multiOrgRoles`. No other logic moves into this file (it is not on the critical list).
- `src/shared/lib/auth/role-config.ts` (new, critical):
  - `export function organizationRolesProblems(config: GatoConfig, modules: readonly ModuleDef[], projectLocales: readonly string[]): string[]`.
  - `export function permissionKeyProblems(modules: readonly ModuleDef[]): string[]`.
  - `export function roleNameProblems(path: string, roles: readonly string[] | undefined, config: GatoConfig): string[]`.
- `src/shared/lib/auth/role-catalog.ts` (new, critical, client-safe: no server imports):
  - `export interface RoleCatalog { readonly roles: readonly CatalogRole[] }`, `export interface CatalogRole { name: string; base: OrgRole; builtIn: boolean; ownerOnly: boolean; permissions: ReadonlySet<string>; label: Partial<Record<string, string>> }`.
  - `export function buildRoleCatalog(input: { config: GatoConfig; modules: readonly ModuleDef[] }): RoleCatalog` (expects `modules` after `applyGatoConfig`, so overridden default roles are already in place).
  - `export interface ResolvedRole { name: string; base: OrgRole; known: boolean }`; `export function resolveMemberRole(catalog: RoleCatalog, stored: string | null): ResolvedRole`.
  - `export function isDeclaredRole(catalog: RoleCatalog, value: unknown): value is string`.
  - `export function rolePermissions(catalog: RoleCatalog, name: string): ReadonlySet<string>` (empty set for an undeclared name).
  - `export function roleNames(catalog: RoleCatalog): string[]` (`owner`, `admin`, `member`, then custom roles in config order).
- `src/shared/lib/auth/project-roles.ts` (new): `export const roleCatalog: RoleCatalog = buildRoleCatalog({ config: gatoConfig, modules })` from `@/gato.config` and `@/modules.data.generated` (precedent: `src/shared/lib/app/home-path.ts` imports `@/gato.config`). Client-safe.

### Behaviors

Catalog (pure, `role-catalog.test.ts`):

1. `buildRoleCatalog({ config: {}, modules: <shipped modules> })` -> `roleNames` = `["owner", "admin", "member"]`; `rolePermissions(c, "admin")` = `{"organizations.manage-settings", "uploads.delete-others"}`; `rolePermissions(c, "member")` = `{}`.
2. Under F -> `roleNames` = `["owner", "admin", "member", "accountant", "office-admin", "files-admin", "trusted-admin"]` and `rolePermissions` equals the F table for every row.
3. `resolveMemberRole(F, "accountant")` -> `{ name: "accountant", base: "member", known: true }`; `"files-admin"` -> `{ name: "files-admin", base: "admin", known: true }`; `"owner"` -> `{ name: "owner", base: "owner", known: true }`.
4. `resolveMemberRole(F, "gone")` -> `{ name: "gone", base: "member", known: false }`; `"admin,member"` -> `{ name: "admin,member", base: "member", known: false }`; `""` -> `{ name: "", base: "member", known: false }`; `null` -> `{ name: "", base: "member", known: false }`.
5. `isDeclaredRole(F, "trusted-admin")` -> `true`; `"Trusted-admin"`, `"gone"`, `"admin,member"`, `["admin"]`, `undefined` -> `false`.
6. `rolePermissions(F, "gone")` -> `{}`; `F.organizationRoles.accountant.ownerOnly` absent -> catalog `ownerOnly: false`; `trusted-admin` -> `ownerOnly: true`.
7. `test.prop` (fast-check): for any config built from the two shipped permissions, any role names matching the name rule, bases `member`/`admin` and grant subsets, `rolePermissions(c, r)` ⊇ `rolePermissions(c, base(r))` for every custom `r`, and `rolePermissions(c, "owner")` contains no key whose effective default roles lack `owner`.

Config check (`role-config.test.ts`, and one `gatoConfigProblems` test proving the wiring); locales `["pl", "en"]`:

8. `{}` and F -> `[]`.
9. Role `Accountant` -> `organizationRoles.Accountant: a role name is 1 to 32 characters: a lowercase letter, then lowercase letters, digits or hyphens`.
10. Role `admin` -> `organizationRoles.admin: owner, admin and member are built-in roles; change their permissions under modules.<module>.permissions`.
11. Role `superadmin` -> `organizationRoles.superadmin: user and superadmin are global roles and cannot be organization roles`.
12. `accountant.base: "owner"` -> `organizationRoles.accountant.base: must be "member" or "admin"`.
13. `accountant.permissions: ["invoices.void"]` -> `organizationRoles.accountant.permissions: unknown permission: invoices.void`.
14. `accountant.permissions: ["uploads.delete-others", "uploads.delete-others"]` -> `organizationRoles.accountant.permissions: duplicate permission: uploads.delete-others`.
15. `modules.uploads.enabled: false` and `accountant.permissions: ["uploads.delete-others"]` -> `organizationRoles.accountant.permissions: uploads.delete-others belongs to the disabled module uploads`.
16. `accountant.label: { en: "Accountant" }` -> `organizationRoles.accountant.label.pl: a label is required for every project locale`.
17. `accountant.label` with `de: "Buchhalter"` -> `organizationRoles.accountant.label.de: de is not a project locale`.
18. `accountant.label.en: "  "` -> `organizationRoles.accountant.label.en: a label is 1 to 40 characters`; a 41-character label -> the same message.
19. 21 custom roles -> `organizationRoles: at most 20 roles`.
20. `modules.uploads.permissions["uploads.delete-others"]: ["accountant"]` (cast) with F's roles -> `modules.uploads.permissions.uploads.delete-others: accountant is not a built-in role; grant it in organizationRoles.accountant.permissions`; `["boss"]` -> `modules.uploads.permissions.uploads.delete-others: unknown role: boss` (today this passes silently).
21. `modules.users.access.multiOrgRoles: ["office-admin"]` -> `modules.users.access.multiOrgRoles: office-admin is not a built-in role; module access uses built-in roles and a custom role passes through its base`.
22. A test module `invoices` declaring `Invoices.Issue` -> `modules invoices: permission key Invoices.Issue is not <resource>.<action> in lowercase kebab-case`.
23. Modules `billing` and `invoices` both declaring `invoices.*` keys -> `permission resource invoices is declared by more than one module: billing, invoices`.
24a. `accountant.ownerOnly: "true"` (cast) or `false` -> `organizationRoles.accountant.ownerOnly: must be true or left out` (security review: a non-boolean would otherwise act as "not owner-only").
24b. `project-roles.ts`: `roleNames(roleCatalog)` starts with `["owner", "admin", "member"]` and `isDeclaredRole(roleCatalog, "owner")` is `true`; built-in roles have `ownerOnly: false`.
24. `applyGatoConfig(<shipped modules>, <config with problem 12>)` -> throws `GatoConfigError` whose `problems` contain the literal of behavior 12.

### Mutations to kill

- Base permissions not merged into a custom role (`permissions = grants`) -> behavior 2 (`files-admin`).
- `resolveMemberRole` fallback base `admin` or the stored name's base guessed -> behavior 4.
- `isDeclaredRole` comparing case-insensitively or splitting on commas -> behavior 5.
- Name regex without anchors or with `{0,32}` -> behavior 9 (a 33-character name in the test).
- Built-in or global name check removed -> behaviors 10, 11.
- `base` check accepting `owner` -> behavior 12.
- Locale loop over the label's keys instead of the project locales -> behavior 16.
- `> 20` written as `>= 20` -> behavior 19 plus a 20-role config with no problem.
- Role name check in overrides removed -> behavior 20.
- Resource ownership check removed -> behavior 23.

Implementation notes (review round): `ProjectGatoConfig.organizationRoles[*].permissions` accepts `PermissionKey` or any string (an existing test passes a `GatoConfig` to `defineGatoConfig`), so an unknown key is caught by the config check at startup, not by the compiler. An undeclared stored role resolves to base `member` (`resolveMemberRole`) while `rolePermissions(catalog, <undeclared>)` is empty: T2 must use the resolved base (member's permissions), and pin it with a test.

Done when: behaviors pass, `npm run verify` is green, no other module changes behavior (the existing `can-gato-config.test.ts` and `access-matrix.test.ts` pass unchanged).

How to verify yourself: add F to `src/gato.config.ts` locally, run `npm run dev`, then break one name and see the `Invalid src/gato.config.ts` message; revert.

Gates: `npm run verify`; `npm run test:mutation:task -- src/shared/lib/auth/role-catalog.ts,src/shared/lib/auth/role-config.ts`; the `gato-code-review` skill.

## T2. `memberRole` in the context and custom grants in `can()`

**Branch:** `feat/rbac-t2-can` · Depends on: T1 · Status: done · Size: M · Who: senior · Estimate: 1.5 days

Why: a member's custom grants must reach every check that already exists (`can()` in commands, navigation, pages), and an undeclared stored role must never act as more than `member`. Spec D3, D7, D8, D16.

Versions: none (integration branch).

Seams:

- `src/shared/lib/auth/org-context.ts`: `OrgContext.memberRole: string`; `getOrgContext()` resolves with `resolveMemberRole(roleCatalog, member.role)`: `orgRole` = resolved `base`, `memberRole` = resolved `name`; service mode -> `memberRole: "owner"`. An unknown name logs once per process and name: `logger.warn("[AUTH] Organization role is not declared; acting as member", { code: "ORGANIZATION_ROLE_UNKNOWN", role })`. The `organizationId` filter of the membership read stays.
- `src/shared/lib/auth/permissions.ts`: `AccessContext.memberRole?: string | null`; `PermissionContext = Pick<AccessContext, "userRole" | "orgRole" | "memberRole">`; `decidePermission` order: unknown key -> `unknown-permission`; global admin -> `global-admin`; `orgRole === null` -> `no-org-role`; `orgRole` in effective default roles -> `default-roles` (allowed); `memberRole` declared, its base equals `orgRole`, and its grants contain the key -> `role-grant` (allowed); else `default-roles` (denied). `recordPermission` adds `memberRole`.
- `src/shared/lib/devtools/kinds.ts`: `PermissionEntryData.memberRole: string | null`, reason union gains `"role-grant"`; `ContextEntryData.memberRole: string | null`, `ContextEntryData.roleKnown: boolean`.

### Behaviors

Context (unit with Prisma mocked as I/O, plus one integration test), under F:

1. Membership row `role: "accountant"` -> `getOrgContext()` returns `orgRole: "member"`, `memberRole: "accountant"`, `serviceMode: false`.
2. Row `role: "files-admin"` -> `orgRole: "admin"`, `memberRole: "files-admin"`.
3. Row `role: "gone"` -> `orgRole: "member"`, `memberRole: "gone"`; `logger.warn` called once with `"[AUTH] Organization role is not declared; acting as member"` and `{ code: "ORGANIZATION_ROLE_UNKNOWN", role: "gone" }`; a second `getOrgContext()` in the same process -> no second warning; the dev console context entry has `memberRole: "gone"`, `roleKnown: false`.
4. Row `role: "admin,member"` -> `orgRole: "member"`, `memberRole: "admin,member"` (today: `member` too).
5. Superadmin without membership -> `orgRole: "owner"`, `memberRole: "owner"`, `serviceMode: true`.
6. No config (`{}`), row `role: "admin"` -> `orgRole: "admin"`, `memberRole: "admin"` (unchanged behaviour).
7. Integration, isolation: user U is `accountant` in organization A and `member` in organization B, active organization B -> `memberRole: "member"` and `can(context, "uploads.delete-others")` is `false`; active A -> `"accountant"` and `true`.

`can()` (pure, `can.test.ts`), under F:

8. `{ userRole: "user", orgRole: "member", memberRole: "accountant" }`, `"uploads.delete-others"` -> `true`; recorded `reason: "role-grant"`, `memberRole: "accountant"`.
9. `{ userRole: "user", orgRole: "member", memberRole: "member" }`, same key -> `false`, `reason: "default-roles"`.
10. `{ userRole: "user", orgRole: "admin", memberRole: "office-admin" }`, `"organizations.manage-settings"` -> `true`, `reason: "default-roles"`; `"uploads.delete-others"` -> `false`.
11. `{ userRole: "user", orgRole: "member", memberRole: "files-admin" }` (base mismatch), `"uploads.delete-others"` -> `false`.
12. `{ userRole: "user", orgRole: "member" }` (no `memberRole`), `"uploads.delete-others"` -> `false` (callers that build their own context behave as today).
13. `{ userRole: "user", orgRole: "member", memberRole: "gone" }` -> `false`.
14. `{ userRole: "user", orgRole: null, memberRole: "accountant" }` -> `false`, `reason: "no-org-role"`.
15. `{ userRole: "admin", orgRole: null, memberRole: null }` -> `true`, `reason: "global-admin"`; `userRole: "superadmin"` -> `true`.
16. Any context, `"invoices.nope"` -> throws `UnknownPermissionError` with message `unknown permission: invoices.nope`, after recording `reason: "unknown-permission"`.
17. A `defineCommand({ permission: "uploads.delete-others" })` run by an `accountant` -> reaches `run`; by a `member` -> `core.denied` ("You do not have permission"); the service-mode confirmation step still runs first (a superadmin in service mode without confirmation gets `core.service-mode-confirmation-required`).

### Mutations to kill

- `role-grant` branch removed -> behavior 8.
- Base equality check removed -> behavior 11.
- `memberRole` checked before `orgRole === null` -> behavior 14.
- Unknown role resolved to `admin` or to its stored name's base -> behaviors 3, 4.
- Warning logged on every call (the once-per-name set removed) -> behavior 3.
- `organizationId` filter removed from the membership read -> behavior 7.
- Service mode `memberRole` set to anything but `"owner"` -> behavior 5.

Done when: behaviors pass; every existing test in `src/shared/lib/auth/__tests__/` passes unchanged; `npm run verify` and `npm run test:integration` are green.

How to verify yourself: with F in `src/gato.config.ts`, set a member's `role` to `accountant` in the database (`npx prisma studio`), sign in as them, open the dev console "Context" and "Permissions" tabs.

Implementation notes (owner decision 2026-12-20): `OrgContext.memberRole` is optional in the type (`memberRole?: string`) for backward compatibility with project code and tests that build a context by hand; `getOrgContext()` always sets it (the resolved name, `"owner"` in service mode), and a context without it behaves in `can()` exactly as before.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- src/shared/lib/auth/org-context.ts,src/shared/lib/auth/permissions.ts`; the `gato-code-review` skill.

## T3. Custom role names through events, sign-up and invitations

**Branch:** `feat/rbac-t3-events` · Depends on: T1 · Status: done · Size: M · Who: senior · Estimate: 1 day

Why: today a custom role would fail every member event (the schemas allow three values) and an invitation with a custom role would join as `member` (`toOrgRole` in `signup-membership.ts`). Spec D12, D14.

Versions: none (integration branch).

Seams:

- `src/shared/lib/events/core-events.ts`: `role` fields of `organizations.member-added`, `organizations.member-removed`, `organizations.member-role-changed` and `users.invited` -> `z.string().refine((value) => isDeclaredRole(roleCatalog, value))`; `previousRole` -> `z.string().max(64)` (it may be a removed role, a legacy value or an empty stored value: T1 resolves an empty stored role to an undeclared role that acts as `member`, and such a member can still be changed). Worker-safe: `project-roles.ts` imports only data.
- `src/shared/lib/auth/organization-events.ts`: `unvalidatedRole(role: string): string` (comment stays a `// WHY:` about the bus validating).
- `src/features/organizations/services/signup-membership.ts`: the invitation role is kept when `isDeclaredRole(roleCatalog, invitation.role)`, else `"member"`; the membership type's `role` becomes `string`.
- Accept path (review round 2026-12-20, spec D12): better-auth's accept (`acceptInvitationCommand` and the `/organization/accept-invitation` endpoint) copies `invitation.role` into the member row; a role that is not declared when the invitation is used must join as `member`, like sign-up. Seam: a better-auth `before` hook on `/organization/accept-invitation` or `organizationHooks.beforeAcceptInvitation` in core auth code that rewrites an undeclared invitation role to `"member"` (implementer picks the one better-auth 1.7 supports; no Gato file edit without the extension-point rules).
- `organizations.member-removed.role` (review round 2026-12-20): describes the stored role being removed, which may be undeclared (removed role, legacy value, `""`), so it follows the `previousRole` rule (any string of at most 64 characters), not the declared-role `refine`; spec D14 amended accordingly.
- `src/features/organizations/services/commands/member-commands.ts`: `joinOrganizationCommand(input: { userId: string; organizationId: string; role: string; invitationId?: string })`.

### Behaviors

Under F unless stated:

1. `emitEvent(origin, "organizations.member-role-changed", { memberId, userId, previousRole: "member", role: "accountant" })` -> a test subscriber receives exactly that payload.
2. `previousRole: "gone"`, `role: "member"` -> delivered; `previousRole: "admin,member"`, `role: "member"` -> delivered.
3. `role: "gone"` -> rejected; the dev console event entry has `rejected: "invalid-payload"` and no subscriber runs.
4. `organizations.member-added` with `role: "admin,member"` -> rejected (comma lists stay refused).
5. `users.invited` with `role: "trusted-admin"` -> delivered.
6. Integration: sign-up with an invitation whose `role` is `"accountant"` -> the member row has `role: "accountant"`; `organizations.member-added` carries `role: "accountant"`.
7. Integration: invitation `role: "gone"` -> member row `role: "member"`; the event carries `"member"`.
8. Integration: an existing user accepts an invitation with `role: "office-admin"` through `acceptInvitationCommand` -> member row `role: "office-admin"`.
9. No config (`{}`): invitation `role: "admin"` -> member row `"admin"`; events with `"owner"`, `"admin"`, `"member"` delivered as today.
10. Isolation: accepting an invitation of organization A creates no member row in organization B and the event's origin has organization A's id.
11. Stored role `""`, role change to `"member"`: `emitEvent(origin, "organizations.member-role-changed", { memberId, userId, previousRole: "", role: "member" })` -> delivered with `previousRole: ""`; `previousRole` of 65 characters -> rejected (`rejected: "invalid-payload"`).

12. Integration: an existing user accepts an invitation with `role: "gone"` (undeclared under F) through `acceptInvitationCommand` -> member row `role: "member"`; `organizations.member-added` is delivered with `role: "member"` (not rejected).
13. `emitEvent(origin, "organizations.member-removed", { memberId, userId, role: "gone" })` -> delivered; `role: ""` -> delivered; `role` of 65 characters -> rejected with `invalid-payload`; `organizations.member-added` with `role: "gone"` -> still rejected.

### Mutations to kill

- `role` schema left as the three-value enum -> behavior 1.
- `previousRole` validated against the catalog -> behavior 2.
- `.min(1)` restored on `previousRole` -> behavior 11; `.max(64)` removed -> behavior 11.
- `refine` removed (any string accepted) -> behavior 3.
- `signup-membership` keeping an undeclared role -> behavior 7; still using `toOrgRole` -> behavior 6.
- the accept-path rewrite removed (undeclared role kept) -> behavior 12; rewrite applied to declared roles too (always `member`) -> behavior 8.
- `member-removed.role` left on the declared-role `refine` -> behavior 13; `.max(64)` removed there -> behavior 13.

Done when: behaviors pass; the audit log subscriber tests (`src/features/audit-logs/`) pass unchanged; `npm run verify` and `npm run test:integration` are green.

How to verify yourself: with F, invite `a@example.com` as `accountant` from the members screen in a `MULTI_ORG=true` dev setup (after T4) or with a test; check `/audit-logs`.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- src/shared/lib/events/core-events.ts,src/features/organizations/services/signup-membership.ts,src/shared/lib/auth/organization-events.ts`; the `gato-code-review` skill.

## T4. Assignment rule and better-auth roles

**Branch:** `feat/rbac-t4-assignment` · Depends on: T1, T3 · Status: done · Size: L · Who: senior · Estimate: 2 days

Why: better-auth refuses unknown role names, and when it accepts them it has no rule against an admin granting a role with more permissions than the admin has. One rule must decide every assignment, before better-auth writes. Spec D9, D10.

Versions: none (integration branch).

Seams:

- `src/shared/lib/auth/role-assignment.ts` (new, critical, client-safe):
  - `export type RoleAssignmentRefusal = "INVALID_ORGANIZATION_ROLE" | "ROLE_NOT_ASSIGNABLE"`.
  - `export interface RoleAssignmentActor { userRole: UserRole; memberRole: string | null }`.
  - `export function decideRoleAssignment(input: { catalog: RoleCatalog; actor: RoleAssignmentActor; targetCurrentRole: string | null; requestedRole: unknown }): { allowed: true } | { allowed: false; code: RoleAssignmentRefusal }`.
  - `export function assignableRoles(input: { catalog: RoleCatalog; actor: RoleAssignmentActor; targetCurrentRole: string | null }): string[]` (in `roleNames` order).
  - Rule: requested not declared (including comma lists, arrays, non-strings) -> `INVALID_ORGANIZATION_ROLE`. Requested `owner` -> `ROLE_NOT_ASSIGNABLE` for every actor (spec D9, owner decision 2026-12-19: no ownership transfer in this stage). Global `admin`/`superadmin` -> allowed unless target current is `owner`. Actor `owner` -> allowed. Actor's resolved base not `admin` -> refused. Requested `ownerOnly` -> refused. `rolePermissions(requested)` ⊄ `rolePermissions(actor)` -> refused. Target current not null and `rolePermissions(resolve(target))` ⊄ `rolePermissions(actor)`, or target current is `owner` -> refused.
- `src/shared/lib/auth/organization-access.ts` (new): `export function betterAuthOrganizationRoles(catalog: RoleCatalog): Record<string, Role>` using `ownerAc`, `adminAc`, `memberAc` from `better-auth/plugins/organization/access` and `defaultAc.newRole(<base>.statements)` for custom roles.
- `src/shared/lib/auth/index.ts`: `organization({ ..., roles: betterAuthOrganizationRoles(roleCatalog) })`; no `ac` for GatoJS permissions, no `dynamicAccessControl`.
- `src/shared/lib/auth/org-role-guard-plugin.ts`: for `/organization/invite-member` and `/organization/update-member-role`, read the session (`getSessionFromCtx`), the organization id (`body.organizationId ?? session.activeOrganizationId`), the actor's membership in it and, for an update, the target member by `id` **and** `organizationId`; call `decideRoleAssignment`; throw `APIError("BAD_REQUEST", { code: "INVALID_ORGANIZATION_ROLE", message: "Invalid organization role" })` or `APIError("FORBIDDEN", { code: "ROLE_NOT_ASSIGNABLE", message: "You cannot assign this role" })`. A target id not found in that organization -> `ROLE_NOT_ASSIGNABLE`. A missing session is left to better-auth (401).
- `src/shared/lib/auth/error-messages.ts`: `ROLE_NOT_ASSIGNABLE: "core.auth-errors.role-not-assignable"`; `src/app/messages/{en,pl}.json` key from the table.

### Behaviors

`decideRoleAssignment` under F (pure); "admin actor" = `{ userRole: "user", memberRole: "admin" }`, target `null` unless stated:

1. Admin actor, requested `"office-admin"` -> `{ allowed: true }`; `"member"` -> allowed; `"admin"` -> allowed.
2. Admin actor, `"accountant"` -> `{ allowed: false, code: "ROLE_NOT_ASSIGNABLE" }`; `"files-admin"` -> same.
3. Admin actor, `"trusted-admin"` (owner only, permissions a subset) -> `ROLE_NOT_ASSIGNABLE`.
4. Admin actor, `"owner"` -> `ROLE_NOT_ASSIGNABLE`.
5. Owner actor `{ userRole: "user", memberRole: "owner" }`: `"trusted-admin"`, `"accountant"` -> allowed; `"owner"` -> `{ allowed: false, code: "ROLE_NOT_ASSIGNABLE" }` (also with target current `"member"`).
6. `{ userRole: "user", memberRole: "files-admin" }`, `"accountant"` -> allowed (`uploads.delete-others` ⊆ files-admin).
7. Admin actor, target current `"files-admin"`, requested `"member"` -> `ROLE_NOT_ASSIGNABLE`; target current `"owner"` -> `ROLE_NOT_ASSIGNABLE`; target current `"office-admin"` -> allowed.
8. `{ userRole: "user", memberRole: "member" }`, `"member"` -> `ROLE_NOT_ASSIGNABLE`; `memberRole: "accountant"` -> `ROLE_NOT_ASSIGNABLE`; `memberRole: "gone"` -> `ROLE_NOT_ASSIGNABLE`; `memberRole: null` with `userRole: "user"` -> `ROLE_NOT_ASSIGNABLE`.
9. Requested `"boss"`, `"admin,member"`, `["admin"]`, `undefined`, `""` -> `{ allowed: false, code: "INVALID_ORGANIZATION_ROLE" }` (for any actor, including owner and global admin).
10. `{ userRole: "admin", memberRole: null }`: `"trusted-admin"` -> allowed; `"owner"` -> `ROLE_NOT_ASSIGNABLE`; target current `"owner"` -> `ROLE_NOT_ASSIGNABLE`. Same three for `userRole: "superadmin"`.
11. `assignableRoles` admin actor, target `null` -> `["admin", "member", "office-admin"]`; owner actor -> `["admin", "member", "accountant", "office-admin", "files-admin", "trusted-admin"]` (no `"owner"`); global admin -> `["admin", "member", "accountant", "office-admin", "files-admin", "trusted-admin"]`; member actor -> `[]`; admin actor with target current `"files-admin"` -> `[]`.
12. `test.prop`: for any actor, target and requested name drawn from F's names plus `"gone"`, `decideRoleAssignment(...).allowed` equals `assignableRoles(...).includes(requested)`.
13. No config (`{}`): admin actor -> `assignableRoles` = `["admin", "member"]`; owner -> `["admin", "member"]` (the members screen already hides `owner` today).

`betterAuthOrganizationRoles` (pure):

14. Under F -> keys `["owner", "admin", "member", "accountant", "office-admin", "files-admin", "trusted-admin"]`; `accountant.statements` deep-equals `{ organization: [], member: [], invitation: [], team: [], ac: ["read"] }`; `files-admin.statements` deep-equals better-auth `adminAc.statements`; `owner` is better-auth's `ownerAc`.
15. `{}` -> keys `["owner", "admin", "member"]` with better-auth's own objects.

better-auth endpoints (integration, real `auth.api`, `MULTI_ORG=true`, F):

16. Admin member calls `/organization/update-member-role` `{ memberId: <member M>, role: "accountant" }` -> HTTP 403, `code: "ROLE_NOT_ASSIGNABLE"`; M's row still `"member"`; no `organizations.member-role-changed` event.
17. Admin calls `/organization/invite-member` `{ email: "new@example.com", role: "office-admin" }` -> 200; invitation row `role: "office-admin"`.
18. Owner calls update-member-role `{ memberId: M, role: "files-admin" }` -> 200; row `"files-admin"`; event `organizations.member-role-changed` with `previousRole: "member"`, `role: "files-admin"`.
19. A `files-admin` member updates M to `"accountant"` -> 200 (better-auth's `member:update` comes from the admin base).
20. Invite with `role: "boss"` -> 400 `INVALID_ORGANIZATION_ROLE`; with `role: ["admin", "member"]` -> 400 `INVALID_ORGANIZATION_ROLE`; no invitation row.
21. Isolation: admin of organization A sends update-member-role with the `memberId` of a member of organization B -> 403 `ROLE_NOT_ASSIGNABLE`; B's row unchanged.
22. No config: admin invites `"member"` and `"admin"` -> 200; admin updates a member to `"owner"` -> refused (403, as today).
24. Owner calls update-member-role `{ memberId: M, role: "owner" }` -> 403 `ROLE_NOT_ASSIGNABLE`; M's row still `"member"`; no event. Owner calls invite-member `{ email: "new@example.com", role: "owner" }` -> 403 `ROLE_NOT_ASSIGNABLE`; no invitation row. Same with no config (a change: better-auth alone lets an owner grant `owner`).
23. `authErrorMessageKey({ code: "ROLE_NOT_ASSIGNABLE" })` -> `"core.auth-errors.role-not-assignable"`; the message renders `You cannot assign this role` (`pl`: `Nie możesz nadać tej roli`).

Review round (2026-12-21, security review and test review):

- Missing session: the guard refuses with 401 itself (fail closed) instead of leaving the request to better-auth; behaviors and tests that pinned the pass-through change accordingly.
- `invite-member` with `resend: true`: better-auth renews the existing invitation with its stored role, so the guard decides on the stored invitation's role as well (refuse when either is not assignable by the actor).
- `organizationId` in the body: `""` and `null` fall back to the active organization (better-auth's `||`); any non-string (number, object) is refused with 403 `ROLE_NOT_ASSIGNABLE`.
- Unreachable branches removed: the `INVALID_ORGANIZATION_ROLE` case after `decideRoleAssignment` (undeclared roles are refused earlier with the same catalog) and the separate empty-`memberId` check (the scoped lookup finds no member and refuses the same way).
- A catalog where `member` holds a permission `admin` lacks (allowed: module `defaultRoles: ["member"]`): an admin inviting (no target) as `admin` is allowed; `assignableRoles` lists it.
- Accepted and documented, not fixed (T9): the guard reads roles and better-auth writes afterwards without a conditional update, so a concurrent change by an owner within that window can be overwritten.
- Requirement for T6: `users.set-organization-role` writes through Prisma, so the rule is the only check there; a stored role list containing `owner` (for example `"owner,member"` or `"member, owner"`) counts as owner (never touched).

### Mutations to kill

- Subset test inverted or replaced by "base is admin" -> behaviors 2, 6.
- `ownerOnly` ignored -> behavior 3.
- Target-current check removed -> behavior 7.
- Global admin allowed to grant `owner` -> behavior 10.
- Owner branch placed after the `ownerOnly` refusal -> behavior 5 (`trusted-admin`).
- Decision returns `owner` (allowed or listed) for an owner actor, or the `owner` refusal moved after the owner branch -> behaviors 5, 11, 13, 24.
- Declared-name check removed or comma lists split -> behaviors 9, 20.
- Target looked up by `id` only -> behavior 21.
- `owner`, `admin` or `member` missing from `betterAuthOrganizationRoles` -> behaviors 14, 15, 22.
- `assignableRoles` and `decideRoleAssignment` drifting apart -> behavior 12.

Done when: behaviors pass; `org-role-guard-plugin.test.ts`, `auth-config.test.ts` and the organization event tests pass; `npm run verify` and `npm run test:integration` are green; the `gato-security-review` skill on the diff reports no open high or critical finding.

How to verify yourself: `MULTI_ORG=true npm run dev` with F; as an admin, try to set a member to `Accountant` from the browser console with `authClient.organization.updateMemberRole(...)`; expect the 403.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- src/shared/lib/auth/role-assignment.ts,src/shared/lib/auth/organization-access.ts,src/shared/lib/auth/org-role-guard-plugin.ts,src/shared/lib/auth/error-messages.ts`; the `gato-code-review` and `gato-security-review` skills.

## T5. `requirePermission`, `checkPermission` and navigation

**Branch:** `feat/rbac-t5-require-permission` · Depends on: T2 · Status: done · Size: S · Who: senior with junior pairing · Estimate: 1 day

Why: a page that only accountants may open needs a guard in one call; the sidebar must show the item exactly when the guard lets the user in. Spec D6.

Versions: none (integration branch).

Seams:

- `src/shared/lib/auth/require-permission.ts` (new, server only): `export async function requirePermission(key: PermissionKey): Promise<OrgContext>` (module access of the module that declares `key`, then `can`; `notFound()` when either denies; redirect to `/no-organization` without an organization, as `requireModuleAccess`); `export async function checkPermission(key: PermissionKey): Promise<OrgContext | null>`.
- `src/shared/lib/auth/permissions.ts`: `export function permissionModule(key: string): ModuleDef | null`.
- `src/shared/lib/devtools/kinds.ts`: `PermissionEntryData.source` gains `"requirePermission" | "checkPermission"`.
- `src/app/[locale]/(app)/layout.tsx`: `accessContext` gains `memberRole: orgContext.memberRole`; `src/shared/components/app-sidebar.tsx` passes it to `getNavEntries`.
- `src/__tests__/server-entrypoints-guard.test.ts`: `requirePermission` and `checkPermission` count as session guards (added to the guard list, not to `UNGUARDED_ALLOWED`).

### Behaviors

Under F:

1. Accountant, `requirePermission("uploads.delete-others")` -> returns the context with `memberRole: "accountant"`; dev console entry `source: "requirePermission"`, `reason: "role-grant"`.
2. Member, same key -> `notFound()` is called (the `NEXT_NOT_FOUND` error is thrown).
3. No active organization -> redirect to `/no-organization`.
4. A config with `modules.uploads.enabled: false` and no role granting an `uploads.*` key, `requirePermission("uploads.delete-others")` -> `notFound()`; entry `reason: "module-unknown"`.
5. Global admin -> returns the context.
6. `checkPermission("uploads.delete-others")` as member -> `null`; as accountant -> the context.
7. `getNavEntries({ userRole: "user", orgRole: "member", memberRole: "accountant", multiOrg: false }, [<module with nav item href "/files/all", permission "uploads.delete-others">])` -> contains `href: "/files/all"`; with `memberRole: "member"` -> does not.
8. The architecture test accepts a `"use server"` export that calls `requirePermission` then `assertServiceModeConfirmed` then Prisma, and still flags one that calls Prisma without a guard.

### Mutations to kill

- Module access step skipped -> behavior 4.
- `notFound()` replaced by returning the context -> behavior 2.
- `memberRole` not passed by the layout to the sidebar -> behavior 7 (component test of `AppSidebar` with an accountant context).

Done when: behaviors pass; `npm run verify` is green.

How to verify yourself: add a test page under a project module with `await requirePermission("uploads.delete-others")`; open it as member (404) and accountant (page).

Gates: `npm run verify`; `npm run test:mutation:task -- src/shared/lib/auth/require-permission.ts,src/shared/lib/auth/permissions.ts`; the `gato-code-review` skill.

## T6. Organization role in the users panel commands

**Branch:** `feat/rbac-t6-users-commands` · Depends on: T3, T4 · Status: done · Size: M · Who: senior · Estimate: 1.5 days

Why: with `MULTI_ORG=false` (the default) nothing can change an organization role after the invitation, and global admins can invite only as `admin` or `member`. Spec D9, D13.

Versions: none (integration branch).

Seams:

- `src/features/users/contracts/user-account.schemas.ts`: `inviteUserSchema.role` -> `z.string().default("member")` refined with `decideRoleAssignment` for a global admin actor (message `"users.role-not-assignable"`, so `invalidInputCode` returns that code); `export const setOrganizationRoleSchema = z.object({ userId: idSchema, role: z.string().min(1).max(64) })`.
- `src/features/users/services/commands/set-organization-role-command.ts` (new): `defineCommand({ key: "users.set-organization-role", module: "users", access: "global-admin", blockedWhenImpersonating: true, input: setOrganizationRoleSchema, failureCode: "users.set-organization-role-failed", deniedCode: "core.denied", invalidInputCode, events: ["organizations.member-role-changed"], run })`; `export async function setOrganizationRoleCommand(input: unknown, confirmation?: unknown): Promise<OperationResult<{ userId: string; role: string }>>` returning `runCommand(...)`. `run`: read the membership of `userId` in `context.organizationId` inside `prisma.$transaction`; none -> `failure("users.not-a-member")`; current `owner` -> `failure("users.owner-role-locked")`; `decideRoleAssignment` with the global admin actor refuses -> `failure("users.role-not-assignable")`; same role -> success without write or event; else update and emit (with `{ tx }` if the user events plan has merged).
- `src/features/users/services/commands/invite-user-command.ts`: calls `decideRoleAssignment` in `run` too (one rule on every path).
- `src/features/users/module.ts`: `commands` gains `"users.set-organization-role"`; `src/features/users/extension-points.json`: the command entry (`experimental`); `src/features/users/contracts/error-codes.ts`: the three new codes; `src/features/users/i18n/{en,pl}.json`: keys from the table.
- `src/features/users/services/queries/user-account-queries.ts`: each row gains `organizationRole: string | null` (the role in the active organization, read with an `organizationId` filter).

### Behaviors

Under F, actor a global admin with active organization A, user U a `member` of A:

1. `{ userId: U, role: "accountant" }` -> `{ success: true, data: { userId: U, role: "accountant" } }`; U's row in A is `"accountant"`; one event `organizations.member-role-changed` with `previousRole: "member"`, `role: "accountant"`.
2. `role: "owner"` -> failure code `users.role-not-assignable` ("This role cannot be assigned here"); row unchanged; no event (spec D9: `owner` is never assignable).
3. `role: "boss"` -> failure code `users.role-not-assignable`.
4. U is an owner of A -> failure `users.owner-role-locked` ("The owner's role cannot be changed here").
5. U not a member of A -> failure `users.not-a-member` ("This user is not a member of the organization").
6. `role: "member"` (unchanged) -> success; no `UPDATE` on `members` (the integration test counts statements through a Prisma query event listener); no event.
7. Actor is an organization `admin`, not a global admin -> failure `core.denied`.
8. Superadmin in service mode in A without confirmation -> failure `core.service-mode-confirmation-required`; with `{ serviceModeConfirmed: true, organizationId: A }` -> success.
9. Actor impersonating -> failure `core.impersonation-blocked`.
10. Isolation: U is `member` of A and B, active A, set `accountant` -> B's row stays `"member"`.
11. `users.invite` with `role: "accountant"` -> invitation row `role: "accountant"`, member row after registration `"accountant"`, event `users.invited` with `role: "accountant"`.
12. `users.invite` with `role: "owner"` -> failure `users.role-not-assignable`; no invitation, no user.
13. `users.invite` without `role` -> member row `"member"` (default unchanged).
14. User list query in A: U -> `organizationRole: "accountant"`; a user without membership in A -> `null`; a user who is `admin` only in B -> `null`.

### Mutations to kill

- Owner check removed -> behavior 4.
- `organizationId` filter removed from the membership read or the update -> behavior 10.
- Assignment rule skipped in `run` -> behaviors 2, 12.
- Decision returns `owner` as assignable -> behaviors 2, 12.
- Event emitted for an unchanged role -> behavior 6.
- `access` changed to `"member"` -> behavior 7.

Review round (2026-12-21, test review and security review):

- Race between read and write: the update is conditional on the role it read (`updateMany` with `id`, `organizationId`, `role`); when the row changed in between (for example it became `owner`), the command returns `users.set-organization-role-failed`, the row keeps the new value and no event is emitted.
- Success refreshes `/users` (`revalidatePath("/users")`); a refusal does not.
- A stored role longer than 64 characters (a legacy or hand-edited row) is refused before any write with `users.set-organization-role-failed`; row unchanged; no event (the event schema caps `previousRole` at 64, so a write would commit and the emit would fail).
- The owner-list check moves into the rule: `decideRoleAssignment` and `assignableRoles` treat a target current role whose comma list contains `owner` (any whitespace, for example `"owner,member"`, `"member, owner"`) exactly like `owner`: refused for global admins and admin-based actors (`assignableRoles` = `[]`), while an organization owner may change it as they may change another owner today (matches better-auth); so every caller of the rule is protected, not only this command.
- The assignment check in `users.invite` `run` is removed: the schema refine applies the same rule with the same catalog, `runCommand` re-parses after before-hooks, and `global-admin` access limits the actor to admin/superadmin, which the rule treats the same; the branch was unreachable (equivalent mutants). The schema refine is the one path.
- Documented in T9, not changed: a global admin may change a superadmin's organization role and their own organization role (spec D13; organization roles are outside `ADMIN_TARGET_PATHS`).

Done when: behaviors pass; the server-entrypoints architecture test passes without new exceptions; `npm run verify` and `npm run test:integration` are green.

How to verify yourself: `npm run dev` (single organization) with F, sign in as the first admin, open `/users`; after T7 the column is visible; before T7 call the action from a test.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- src/features/users/services/commands/set-organization-role-command.ts,src/features/users/services/commands/invite-user-command.ts,src/features/users/services/queries/user-account-queries.ts`; the `gato-code-review` skill.

## T7. Role pickers and labels in the UI

**Branch:** `feat/rbac-t7-ui` · Depends on: T4, T6 · Status: done · Size: M · Who: junior with senior review · Estimate: 1.5 days

Why: the pickers must offer exactly what the server allows (spec D9) and every role must show a translated label (D11).

Versions: none (integration branch).

Seams:

- `src/features/organizations/components/role-label.ts` (new, client-safe): `export function roleLabel(input: { role: string; locale: string; defaultLocale: string; catalog: RoleCatalog; t: (key: string, values?: Record<string, string>) => string }): string`; `src/features/organizations/components/use-role-label.ts` (new): `export function useRoleLabel(): (role: string) => string`.
- `src/features/organizations/services/queries/organization-queries.ts`: the members data gains `inviteRoles: string[]` (`assignableRoles` with target `null`, used as is: it never contains `"owner"`, spec D9) and each `OrganizationMemberRow` gains `assignableRoles: string[]` (the same function with the row's role as target; empty for oneself and when the actor may not change the row). No list is filtered in the query or the UI, so picker data and the server decision stay one source. `src/features/organizations/contracts/organization-members.types.ts` accordingly.
- `src/features/organizations/components/organization-members.tsx`: `ASSIGNABLE_ROLES` removed; pickers use the rows' lists and `useRoleLabel`; `canManage` = `inviteRoles.length > 0`.
- `src/features/users/components/invite-user-dialog.tsx`: options from a prop `roles: string[]`; `users-manager.tsx` and `src/app/[locale]/(app)/users/page.tsx` pass them; `user-account-columns.tsx`: an "Organization role" column with a select calling `useServiceModeAction().run(setOrganizationRoleCommand, { userId, role })`.

### Behaviors

Component tests (jsdom), F, `en` unless stated:

1. Members screen as admin: the invite role options read, in order, `Admin`, `Member`, `Office admin`.
2. As owner: `Admin`, `Member`, `Accountant`, `Office admin`, `Files admin`, `Trusted admin` (`Owner` is never offered: spec D9).
3. A row with role `files-admin` seen by an admin -> no select, text `Files admin`.
4. A row with role `gone` -> text `gone (removed role, acts as Member)`; `pl` -> `gone (usunięta rola, działa jak Członek)`.
5. `pl`: `accountant` -> `Księgowy`; a project with locales `["en", "de"]` and a label only in `en` cannot load (T1), so no fallback text is needed beyond `defaultLocale`.
6. Changing a member to `Office admin` calls `authClient.organization.updateMemberRole` with `{ memberId, role: "office-admin" }`.
7. The server answers `ROLE_NOT_ASSIGNABLE` -> toast `You cannot assign this role`.
8. Users table as global admin: column header `Organization role`; U shows `Accountant`; a user outside the organization shows `Not a member` with no select.
9. Choosing `Files admin` for U calls `run(setOrganizationRoleCommand, { userId: U, role: "files-admin" })`; `run` returning `null` (service-mode dialog cancelled) -> no toast; success -> toast `Organization role changed`.
10. Invite dialog for a global admin lists `Admin`, `Member`, `Accountant`, `Office admin`, `Files admin`, `Trusted admin`.
11. No config: members screen as admin offers `Admin`, `Member` (unchanged).
12. Screenshots (light, dark, desktop, mobile, `/en`) of the members screen with custom roles, the users table with the role column and the invite dialog, attached with the `gato-ui-screenshots` skill.
13. Members data query as owner (F): `inviteRoles` = `["admin", "member", "accountant", "office-admin", "files-admin", "trusted-admin"]`; a `member` row's `assignableRoles` = the same list; neither contains `"owner"`.

### Mutations to kill

- Picker list built from all roles instead of the row's list -> behaviors 1, 3.
- Decision returns `owner` for an owner actor (query lists `"owner"`) -> behaviors 2, 13.
- Write called without `useServiceModeAction` -> behavior 9.
- Unknown role rendered without the fallback text -> behavior 4.

Done when: behaviors pass; screenshots reviewed; `npm run verify` is green.

How to verify yourself: `npm run dev` with F (and once with `MULTI_ORG=true`), sign in as owner, admin and global admin, open `/users`.

Gates: `npm run verify`; `npm run test:mutation:task -- src/features/organizations/services/queries/organization-queries.ts,src/features/organizations/components/role-label.ts`; the `gato-code-review` and `gato-ui-screenshots` skills.

## T8. Dev console: role grants and organization roles

**Branch:** `feat/rbac-t8-devtools` · Depends on: T2, T5 · Status: done · Size: S · Who: junior · Estimate: 0.5 day

Why: "why can this person do that" must be answerable in the dev console (spec D16); today an allowed check shows "Not in the default roles of this permission".

Versions: none (integration branch).

Seams:

- `src/features/devtools/contracts/snapshot.types.ts`: module `permissions: { key: string; defaultRoles: string[]; grantedBy: string[] }[]`; snapshot `organizationRoles: { name: string; base: string; permissions: string[]; ownerOnly: boolean }[]`.
- `src/features/devtools/services/snapshot.ts`: fills both from the `organizationRoles` declarations (the catalog folds base permissions in).
- `src/features/devtools/contracts/views/permissions.ts`: `PermissionRowView.memberRole: string | null`.
- `src/features/devtools/client/tabs/permissions/index.tsx`, `client/tabs/modules/index.tsx`, `client/messages/{en,pl}.json`: keys from the table.

### Behaviors

Under F:

1. Snapshot, module `uploads` -> `permissions` = `[{ key: "uploads.delete-others", defaultRoles: ["owner"], grantedBy: ["accountant", "files-admin"] }]`.
2. Snapshot `organizationRoles` -> `[{ name: "accountant", base: "member", permissions: ["uploads.delete-others"], ownerOnly: false }, { name: "office-admin", base: "admin", permissions: [], ownerOnly: false }, { name: "files-admin", base: "admin", permissions: ["uploads.delete-others"], ownerOnly: false }, { name: "trusted-admin", base: "admin", permissions: [], ownerOnly: true }]`; with `{}` -> `[]`.
3. Permission details for a `role-grant` entry with `memberRole: "accountant"` -> lines `Granted by the member's role` and `Member role` / `accountant`.
4. An allowed `default-roles` entry -> `Decided by the default roles of this permission` (`pl`: `Decydują domyślne role tego uprawnienia`).
5. Modules tab, `uploads` -> `uploads.delete-others · owner + accountant, files-admin`; a permission without grants keeps `organizations.manage-settings · owner, admin` (no override in that case).
6. Modules tab section `Organization roles` with the item `accountant (based on member): uploads.delete-others`.

### Mutations to kill

- `grantedBy` computed from all custom roles -> behavior 1 (`office-admin` must be absent).
- `ownerOnly` not copied -> behavior 2.

Done when: behaviors pass; `npm run verify` is green.

How to verify yourself: `npm run dev` with F, open the dev console, tabs "Modules" and "Permissions".

Gates: `npm run verify`; `npm run test:mutation:task -- src/features/devtools/services/snapshot.ts,src/features/devtools/contracts/views/permissions.ts`; the `gato-code-review` skill.

## T9. ADR-108, amendments, AGENTS.md, skills, catalog text

**Branch:** `docs/rbac-t9-adr` · Depends on: T1 to T8 · Status: todo · Size: S · Who: junior · Estimate: 1 day

Why: the next developer and every agent must find the rules (where roles are declared, what a custom role means, who may assign it) without reading the code. Spec D17.

Versions: none (integration branch).

Seams:

- `docs/adrs/108-organization-roles-are-built-in-roles-plus-static-project-roles-built-on-a-base-and-one-rule-decides-who-may-assign-them.md` (from `docs/adrs/TEMPLATE.md`): spec D1 to D10 and D14; rejected alternatives (dynamic roles now, deny lists, custom names in module access, wildcards, a route map); enforcement: the tests of T1, T2, T4, T6.
- `docs/adrs/08-*.md`: section "Amendment: custom roles" (`memberRole`, base semantics, the unknown-role fallback now logs `ORGANIZATION_ROLE_UNKNOWN`).
- `docs/adrs/05-*.md`: section "Amendment: permissions and custom roles" (module access stays on built-in roles; `requirePermission`).
- `docs/adrs/README.md`: row for 108.
- `AGENTS.md`: in "Auth", one line on `organizationRoles` in `src/gato.config.ts`, `requirePermission(key)`, and the assignment rule (`decideRoleAssignment` in `src/shared/lib/auth/role-assignment.ts`); a Task Router row "Custom organization roles and permissions". Do not run prettier on `AGENTS.md`; keep it within the instruction budget (`npm run gato -- doctor --agents`).
- `.agents/skills/gato-extend/SKILL.md`: section "Add an organization role" (declare, labels per locale, grant keys, protect pages with `requirePermission`, check in commands with `permission`, never compare `memberRole` strings in code).
- `.agents/skills/gato-security-review/SKILL.md`: one check: role assignment paths go through `decideRoleAssignment`.
- `packages/gato-cli/src/generate/extension-points.ts`: the "Permissions" intro reads `Check with can(context, key) or requirePermission(key); change default roles under modules.<module>.permissions; add organization roles under organizationRoles.`; regenerate `EXTENSION_POINTS.md`.

### Behaviors

1. `npm run gato -- doctor --agents` -> passes.
2. `EXTENSION_POINTS.md` contains `add organization roles under organizationRoles`; `npm run gato -- generate` leaves no diff.
3. `.agents/skills/gato-extend/SKILL.md` contains `organizationRoles` and `requirePermission`; ADR-08 contains the heading `Amendment: custom roles`.
4. Every link in the new and amended ADRs resolves (`npm run verify` link checks).

### Mutations to kill

- None in documents; the generator change is covered by `packages/gato-cli/src/generate/__tests__/extension-points.test.ts` (expected intro literal updated by `test-writer`). The reviewer checks that every rule in ADR-108 names a test from T1 to T8.

Done when: the documents are merged into `feat/rbac`; `npm run verify` is green.

How to verify yourself: read ADR-108 next to spec D1 to D10; run `npm run gato -- doctor --agents`.

Gates: `npm run verify`; the `gato-code-review` skill.

## T10. Versions, release note, reviews, PR to `main`

**Branch:** `chore/rbac-t10-release` · Depends on: T1 to T9 · Status: todo · Size: S · Who: junior with senior review · Estimate: 0.5 day

Why: an integration branch bumps versions once (ADR-87).

Versions: see "Versions" below.

Seams:

- `gato/modules/core.json`, `packages/gato-cli/package.json`, release note under `gato/release/`.
- Release note lines: custom organization roles in `src/gato.config.ts` (`organizationRoles`, link to ADR-108); `OrgContext.memberRole`; `requirePermission`/`checkPermission`; the assignment rule (an organization admin can no longer hand out a role with permissions the admin lacks; nobody, owners included, can assign `owner` through invitations or role changes, so ownership transfer waits for its own feature); `users.set-organization-role` and the role column for global admins; role fields of member events may now carry custom role names (subscribers and webhook receivers must accept any string); config checks that may fail an existing project: permission keys must be `<resource>.<action>` in lowercase kebab-case with a resource owned by one module, and role names in `modules.<module>.permissions` and `modules.<module>.access` must be built-in roles (unknown names were ignored before); an undeclared stored role now logs `ORGANIZATION_ROLE_UNKNOWN`; the dev console reason text fix.

### Behaviors

1. `npm run gato -- generate` -> no diff; `npm run gato -- doctor --files` -> clean.
2. A fresh `create-gato-app` project with no `organizationRoles` -> `npm run verify` green (smoke); the same project with F added to `src/gato.config.ts` -> `npm run verify` green.
3. The `gato-security-review` skill on the whole `feat/rbac` diff -> no open high or critical finding.
4. `npm run test:mutation:gate` -> passes on the merged reports (no new `allowed` entry without a human approval in the PR).

### Mutations to kill

- None (release task).

Done when: the PR `feat/rbac` -> `main` is open with the release note, all checks are green and a human approves.

How to verify yourself: `npm run verify`; `npm run test:integration`; `npm run test:mutation:gate`.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:gate`; the `gato-code-review` and `gato-security-review` skills.

## T11. gatojs-docs and gatojs-website

**Branch:** in the gatojs-docs and gatojs-website repositories · Depends on: T10 merged · Status: todo · Size: S · Who: junior · Estimate: 1 day

Why: users learn features from the docs site, which describes the latest version.

- gatojs-docs `concepts/auth-and-roles.mdx`: custom organization roles (base plus grants, the F-like example with neutral names, who may assign which role, the unknown-role fallback, global admin bypass unchanged, why dynamic roles are not offered yet); `configuration/project-config.mdx`: `organizationRoles` reference with every config check message; `concepts/extension-points.mdx` or the permissions section: `<resource>.<action>`, `requirePermission`; `modules/users` or the users page: the organization role column; release notes.
- gatojs-website: a feature line "Custom roles and permissions".

Done when: both PRs are merged; links from `AGENTS.md` resolve.

## Versions (the one bump, in T10)

| Package or module | From | To | Why |
| --- | --- | --- | --- |
| core | 0.76.0 | 0.77.0 (or the next free minor if the user events or webhooks release took it) | role catalog and config checks, `memberRole`, `can()` grants, `requirePermission`, the assignment rule and better-auth roles, event role fields, users panel command and UI, dev console |
| `packages/gato-cli` | 0.37.0 | 0.38.0 (or next) | the "Permissions" intro text in the catalog generator |
| `gatoFormat` | 22 | 22 | no generated file changes shape (only a sentence of `EXTENSION_POINTS.md`); T10 confirms with `gato generate` on a project |
| `packages/create-gato-app` | 0.6.10 | 0.6.11 | pins `gato-cli` 0.38.0 (the pin must equal the workspace `gato-cli` version); no wizard choice |
| other modules, `@gatojs/env` | unchanged | unchanged | `uploads` and `organizations` permissions keep their keys |

ADRs: ADR-108 (new), ADR-08 and ADR-05 amendments, all in T9.

## Open questions

Spec open questions 1 to 8 were answered by the owner on 2026-12-19 (recommended options). Plan-specific:

1. [open] Should T6 and T7 ship in this release, or should a first release stop at T1 to T5 plus T8 (custom roles usable through `can()` and invitations from the members screen only)? Recommendation: ship them together, because without T6 a single-organization app cannot change a role after the invitation, which is the reference project's shape.
2. [open] Should `users.set-organization-role` be `stable` or `experimental` in the extension-point catalog? Recommendation: `experimental` for the first release, like other new commands, so its error codes may still change.
