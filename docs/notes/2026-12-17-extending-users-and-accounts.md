# Extending users and accounts: audit and guideline

Date: 2026-12-17 · Base: `main` at 0.114.1 (`507569ec`) · Type: research note, no code changes.

Question: how can a project or a module extend **users** (the identity record and its administration) and the
**account** area (the user's own page) today, does the design follow DDD to a sensible degree, and where is the risk of a
god `User` that every feature keeps growing?

Updated 2026-12-22 for ADR-101 (user events, self commands): the entries about `/update-user`, name and password changes,
and self-service commands say what changed. The rest describes the base above.

Every claim below is marked **exists** (verified in code, path cited) or **proposed** (not in code).

## 1. Summary

- `User` is a better-auth table in a Gato file (`prisma/schema/auth.prisma`). It is thin today: identity columns plus
  the `admin` plugin columns (`role`, `banned`, `banReason`, `banExpires`). Writes to it are concentrated in better-auth,
  `src/features/users/services/commands/account-write.ts` and two admin scripts. There is no god class yet.
- The pattern GatoJS already uses is the right one: modules own their tables with a `userId` (and `organizationId`)
  foreign key and add only a back-relation line to `User` through `schemaRelations` (`uploads`, `api-keys`,
  `audit-logs`). Nothing documents this as the way to "extend the user".
- The open doors to a god `User`: (a) `schemaRelations.field` is a free-form line, so a manifest can put a **scalar
  column** on `User` without ejecting (the unexecuted 2FA plan does exactly that); (b) a module `authPlugin` can declare
  better-auth `user` fields; (c) a project can eject `auth.prisma` and `src/shared/lib/auth/index.ts`. None of these is
  guarded or documented.
- Behaviour extension is rich for organization-scoped facts (22 events, 15 commands with `before` hooks, better-auth
  path hooks) but has **no user-scoped channel**: profile and password changes emit nothing (ADR-71), the global role
  change emits nothing, and there is no `after` command hook (events play that role).
- UI extension is uneven: `account.sections` (server, bottom of the page) and the users table slots exist, but the
  account cards, the sign-up form and the organization members view have no extension point; table column cells get
  only the fixed `UserAccountListItem`, so a column that needs module data must fetch per row.

## 2. Data

### 2.1 What is in the schema (exists)

| Model | File | Owner | Notes |
| --- | --- | --- | --- |
| `User` | `prisma/schema/auth.prisma` | better-auth core + `admin` plugin | `id, name, email, role, emailVerified, image, banned, banReason, banExpires, createdAt, updatedAt`; no `organizationId`, so the tenant-scope guard does not apply |
| `Session` | same | better-auth | `activeOrganizationId` (organization plugin), `impersonatedBy` (admin plugin), `impersonationReason` (GatoJS `session.additionalFields` in `src/shared/lib/auth/index.ts`) |
| `Account` | same | better-auth | credentials per provider (password hash lives here, not on `User`) |
| `Verification` | same | better-auth | tokens |
| `Organization`, `Member`, `Invitation` | `prisma/schema/organizations.prisma` | better-auth organization plugin | `Organization.timezone` added through `organization({ schema: { organization: { additionalFields } } })`; `Member` and `Invitation` are exempt from the tenant guard (`src/shared/lib/tenant-scope/tenant-scope.ts:15`) |
| `OrganizationModuleSetup` | same | GatoJS | module setup state per organization |

Both schema files are Gato files: listed in `gato/modules/core.json` `files` and hashed in `.gato/state.json`. The
`// gato:relations:start/end` regions are stripped before hashing (`packages/gato-cli/src/assemble/hash.ts`,
`stripRegions`), so the generator may rewrite them without tripping the Gato file check.

### 2.2 How modules attach their data (exists)

- A module ships `prisma/schema/<module>.prisma` with its own model and a foreign key to `User` and/or `Organization`.
  Examples: `Upload.uploadedById` (`onDelete: SetNull`), `ApiKey.createdById` (`SetNull`), `AuditLog.userId`
  (`SetNull`), all with `organizationId` (`Cascade`).
- The back-relation lines come from the manifest `schemaRelations` (`gato/modules/uploads.json`:
  `{ "model": "User", "field": "uploads Upload[]" }`). The generator writes them into the region
  (`packages/gato-cli/src/generate/targets.ts`, `relationsBody`).
- Project modules can do the same: `projectModules.<x>.manifest` uses the same `moduleManifestSchema`
  (`packages/gato-cli/src/manifest/schema.ts`), and `generate` uses `registeredModules(state)`, which includes them
  (`packages/gato-cli/src/manifest/state.ts`, `packages/gato-cli/src/generate/index.ts:138`).
- The `gato-new-module` skill (`.agents/skills/gato-new-module/SKILL.md`, step 4) tells modules to use
  `schemaRelations` for the back-relation on `Organization` "(or `User`)". It does not say what a module must not put on
  `User`.

### 2.3 Can a project add columns to `User` without ejecting?

| Route | Status | How | Consequences |
| --- | --- | --- | --- |
| Edit `auth.prisma` outside the region | exists (blocked) | needs `npm run gato -- eject prisma/schema/auth.prisma --reason ...` | the file becomes the project's; `gato update` merges three-way; `protect-gato-files.mjs` blocks the edit before eject; `doctor --files` flags it |
| Scalar line in `schemaRelations` | exists (loophole) | `"field": "phone String? @map(\"phone\")"` on `model: "User"`; `relationsBody` copies the line verbatim, the schema accepts any non-empty string | column lands in a Gato file region, no review, no type flow into better-auth's `session.user`; the 2FA plan (`docs/plans/2026-12-04-auth-methods.md`, T7) already relies on it for `twoFactorEnabled` |
| better-auth `user.additionalFields` | exists only by eject | the option sits in `betterAuth({...})` in `src/shared/lib/auth/index.ts` (a Gato file); GatoJS itself uses `additionalFields` only for `session` and `organization` | needs the Prisma column too (another eject or the loophole); with `input: true` the field is writable through a server-side `auth.api.updateUser` call; since ADR-101 the user cannot call `/update-user` over HTTP |
| better-auth plugin `schema.user.fields` in a module `auth.ts` | exists (mechanism) | `authPlugin` is merged through `...authPlugins` (`src/server-registry.generated.ts`) | same column problem; typing of `session.user` does not follow reliably because `authPlugins` is a generated array (`never[]` when empty), client needs `inferAdditionalFields` (unverified in this repo) |

Two consequences worth stating in docs:

- **Impersonation.** (Updated 2026-12-22.) `/update-user` is refused for every HTTP call (`ACCOUNT_PAGE_ONLY`, ADR-101).
  A server-side `auth.api.updateUser` call during impersonation may write only `name` and `image`
  (`src/shared/lib/auth/impersonation-block.ts`, `isImpersonationBlockedPath`), and it emits `account.profile-updated`
  with the administrator in `impersonatedBy`. A module command sets `blockedWhenImpersonating`
  (`src/shared/lib/commands/define-command.ts`); a better-auth field cannot.
- **Migrations.** A column on `users` is a migration on the table every request reads (session lookup). A module table
  is created and dropped with the module.

## 3. Behaviour: extension points around users and accounts

### 3.1 Inventory (exists)

| Kind | Keys relevant to users and accounts | Source |
| --- | --- | --- |
| Events | `auth.signed-up`; `users.invited`, `users.invitation-accepted`, `users.invitation-canceled`, `users.banned`, `users.unbanned`, `users.password-reset-sent`, `users.sessions-revoked`, `users.removed`, `users.impersonation-started`, `users.impersonation-stopped`; `organizations.member-added`, `member-removed`, `member-role-changed`, `created`, `deleted` | `src/shared/lib/events/core-events.ts`, `EXTENSION_POINTS.md` "Events" |
| Queued subscribers | any event above, run in the worker; must not import Next or React | `subscribers.ts`, ADR-73 |
| Command `before` hooks | `users.invite`, `ban`, `unban`, `set-role`, `send-password-reset`, `revoke-sessions`, `remove`, `start-impersonation` | `src/features/users/module.ts` `commands`, `command-hooks.ts`; `CommandHook` has only `before` |
| better-auth path hooks | `/organization/*` paths listed in `EXTENSION_POINTS.md`; any other path (`/sign-up/email`, `/change-password`) by convention. Since ADR-101 a name or password change is an event, not a reason to hook `/update-user` | module `auth.ts` exporting `authPlugin`, merged after the core plugins |
| `databaseHooks` | core uses `user.create.before/after` (invite email verification, sign-up membership, `auth.signed-up`) and `session.create/update` | `src/shared/lib/auth/index.ts`; a project cannot add its own without a plugin (plugins may declare hooks) or an eject |
| Permissions | only `organizations.manage-settings`, `uploads.delete-others`; `can(context, key)` is organization-role based | `src/shared/lib/auth/permissions.ts` |
| Module access | `users` is `adminOnly` with `multiOrgRoles: ["owner","admin"]`; `account` is open to every signed-in user | `src/features/users/module.ts`, `src/features/account/module.ts` |
| Nav | `account.home`, `users.list` (reorder or hide) | `EXTENSION_POINTS.md` "Nav items" |
| Slots | `account.sections` (server, `{ userId }`), `users.table.columns` (client, experimental), `users.table.row-actions` (client, stable), `app.sidebar.footer` (server) | `src/features/account/slots.ts`, `src/features/users/slots.ts` |
| Component handles | `users.invite-dialog` | `src/features/users/components.ts` |
| Email templates | `users.welcome`, `users.impersonation-notice`, `auth.password-reset`, `organizations.invitation` | `EXTENSION_POINTS.md` "Email templates" |
| Messages | every key, per locale | `src/gato.messages.ts` (ADR-97) |

### 3.2 Gaps in behaviour

| Gap | Evidence | Effect |
| --- | --- | --- |
| No user-scoped event channel (closed 2026-12-22 by ADR-101) | ADR-71: events needed an `organizationId` origin; the name change and the password change emitted nothing | a module that keeps a denormalized name, a CRM contact or a search index subscribes to `account.profile-updated`; before, it needed a better-auth `after` hook on `/update-user` |
| Global role change emits no event (closed 2026-12-22 by ADR-101) | `set-user-role-command.ts` declared no `events`; it now emits `users.role-changed` | a billing or seat module could not react to "user became admin" |
| No `after` command hook | `CommandHook` only has `before` (`define-command.ts`) | acceptable: events are the after-channel, but only for commands that emit |
| `users.removed` is emitted with the actor's organization as origin (closed 2026-12-22 by ADR-101) | `remove-user-command.ts`; the event is now user-scoped, `organizationId` is `null` | a module with user-global data still cleans up its rows by FK cascade; the event is for data outside the database |
| Self-service commands have no shape (closed 2026-12-22 by ADR-101: `access: "self"`) | `defineCommand` required an `OrgContext` (`CommandContext = Readonly<OrgContext>`); `update-account-name-command.ts` was hand-written | each module wrote its own guard, validation and impersonation check for "my profile" actions |
| Member removal does not touch user-keyed module data | by design | a per-member module table needs `organizationId` + `userId` and a subscriber on `organizations.member-removed` (or cascade from `Member` if keyed by `memberId`) |

### 3.3 Service mode and impersonation constraints (exists)

- Account actions are user-level: no `getOrgContext()`, no service-mode confirmation (ADR-71). A module section on the
  account page that writes **organization** data must still use `getOrgContext()` and `useServiceModeAction().run`.
- Admin account actions are audited commands; impersonation is refused for credential and access changes
  (ADR-82, ADR-92; `IMPERSONATION_BLOCKED_PATHS`, `blockedWhenImpersonating`). A module that owns sensitive user data
  (payout details, consents) should set `blockedWhenImpersonating: true` on its commands.

## 4. UI

| Want | Today | Status |
| --- | --- | --- |
| Section on the account page | `slots.ts` contribution to `account.sections`, gets `{ userId }`, rendered after the details and password cards | exists |
| Change or replace the details card, name form or password form | no handle; `AccountDetails` and `ChangePasswordForm` are hard-wired in `src/app/[locale]/(app)/account/page.tsx` | gap (eject) |
| Account sessions list, email change | not in the account page; admin side has `users.revoke-sessions` only | not built |
| Column in the admin users table | `defineColumnContribution("users.table.columns", ...)`; the cell receives `{ row: UserAccountListItem, organizationId }` | exists, experimental |
| Column with module data | no batch loader: the row is the fixed shape from `getUserAccountsQuery`; the cell must fetch per row | gap |
| Row action in the admin users table | `users.table.row-actions`, `{ userId, organizationId }` | exists |
| Column or action in the organization members view (owners, non-global admins) | `/users` renders `OrganizationMembers` from the `organizations` feature for them, with no slot | gap |
| Replace the invite dialog | `users.invite-dialog` handle | exists |
| Field on the sign-up form | fixed `name`, `email`, `password` (`src/features/auth/components/sign-up-form.tsx`); `auth.methods` slot planned in `docs/plans/2026-12-04-auth-methods.md` T3, not executed; DX 5 "auth customization: form slots, sign-up fields, social providers, auth settings" is a backlog item (ClickUp) without a spec | proposed |
| Item in the user menu | `app.user-menu` client slot, Account link as a contribution: `docs/specs/2026-12-17-dx4-project-config.md` D11, plan T6 (`feat/dx4-config-t6-user-menu`) | in review |

## 5. DDD fit

### 5.1 Implicit bounded contexts

| Context | Owns | Where | Shares `User` how |
| --- | --- | --- | --- |
| Identity and authentication | `User` identity columns, `Account`, `Session`, `Verification`, sign-in, sign-up gate, password reset | better-auth + `src/shared/lib/auth/index.ts`, `src/features/auth/` | owner of the row |
| Organization membership | `Organization`, `Member`, `Invitation`, org roles, active organization, timezone | better-auth organization plugin + `src/features/organizations/`, `events-plugin.ts` | references `userId` |
| User administration (global) | global role, suspension, removal, admin invite, password reset by admin | `src/features/users/` (`account-write.ts`, commands) | writes `role`, `banned*`, deletes the row |
| Impersonation | session flags, reason, notice, blocked surface | `src/shared/lib/auth/impersonation-*.ts` (7 files), `users.start-impersonation`, subscribers | reads role, writes `Session` |
| Account self-service | display name, password | `src/features/account/`, `ChangePasswordForm` in `features/auth` | writes `name` through `auth.api.updateUser` |
| Audit | `AuditLog` | `src/features/audit-logs/` | references `userId` (`SetNull`) |
| Module contexts | `Upload`, `ApiKey`, future profile, billing customer, employee | each module | reference `userId`, own their rows |

### 5.2 What is already good

- **Anti-corruption at the edges.** better-auth paths are translated into GatoJS domain events in one place
  (`events-plugin.ts`, `organization-events.ts`, ADR-42, ADR-61); admin actions on accounts go through GatoJS commands
  with codes, audit and guards instead of raw `/admin/*` calls (ADR-82). `getOrgContext()` is the read model of "who
  acts where", so features never read `activeOrganizationId` themselves.
- **Invariants live with their owner.** Last active admin and sole owner (`last-admin-guard.ts`), superadmin protection
  (`admin-access.ts`, `admin-guard.ts`), compare-and-set on bans and removal (`account-write.ts`), org isolation
  (tenant-scope guard).
- **Modules model their own aggregates** keyed by user and organization (`Upload`, `ApiKey`) and add one relation line
  to `User`.

### 5.3 God-class risks in current code

| Risk | Where | Why |
| --- | --- | --- |
| The auth configuration as a hub | `src/shared/lib/auth/index.ts` (341 lines) | one file wires sign-up policy (`features/auth`), membership (`features/organizations`), service-mode tracking, impersonation, mail, rate limit, admin guards; it imports two features from `shared/lib`, the reverse of the usual dependency direction; every new identity rule lands here |
| `src/shared/lib/auth/` as a catch-all | 37 files | identity, impersonation, admin guards, sign-up, org events and permissions share one folder named "auth"; the contexts in 5.1 are not visible in the layout |
| `/users` page merging two contexts | `src/app/[locale]/(app)/users/page.tsx` | global admins get `UsersManager` (user administration, with slots), others get `OrganizationMembers` (membership, no slots); one nav item, two models, two extension stories |
| Fixed list item type | `UserAccountListItem` (`src/features/users/contracts/user-account.types.ts`) | the only way to show more per user is to widen this type in a Gato file, or fetch per cell |
| `User` columns through `schemaRelations` | generator accepts any field line | the cheapest path to put "just one more field" on `User` bypasses review |

Today none of these is a god class. They are the places where one will grow if the guideline below is not written down.

## 6. Recommendations

### 6.1 Guideline (proposed text for docs and skills)

> Extend the user by owning a model in your module, keyed by `userId` (user-global facts) or by `organizationId` +
> `userId` (facts about a member in one organization). Add only the back-relation to `User` through `schemaRelations`.
> React to identity and membership changes through events and better-auth `after` hooks, change behaviour with command
> `before` hooks and better-auth `before` hooks, show your data through slots. Put a column on `User` only when
> better-auth or a better-auth plugin reads it during authentication (2FA flag, passkey, ban), and only through a
> GatoJS release or an eject with a reason.

### 6.2 Decision table

| You need | Do | Not |
| --- | --- | --- |
| Profile data shown in every organization (phone, avatar crop, bio, locale preference) | `UserProfile { userId @unique, ... }` in your module, `onDelete: Cascade` to `User`; read with the session `userId` | a column on `User` |
| Data about a person in one organization (employee number, department, rate) | `MemberProfile { organizationId, userId, ... }`, `@@unique([organizationId, userId])`, tenant guard applies; clean up on `organizations.member-removed` | user-global table, or a field on `Member` |
| An external account (billing customer, CRM contact) | own table keyed by `userId` or `organizationId`; create it in a subscriber on `auth.signed-up` or `organizations.member-added` | storing the external id on `User` |
| A field read during sign-in by better-auth | plugin schema in GatoJS (a module like `auth-2fa`), reviewed column | a project `schemaRelations` scalar |
| Collect data at sign-up | today: after sign-up (onboarding page, `account.sections`); later: DX 5 sign-up slot writing to your table in an `after` hook | `user.additionalFields` with `input: true` |
| React to a name or password change | a subscriber of `account.profile-updated` or `account.password-changed` (ADR-101) | an `after` hook on `/update-user`, or an org event from the account page |
| Block an admin action on users | `before` hook on `users.*` commands (`command-hooks.ts`) | ejecting the command |
| Show module data per user in admin | `users.table.columns` (accept per-row fetch for now) or a row action opening your dialog | widening `UserAccountListItem` |
| Self-service settings page for your module | `account.sections` contribution, a command with `access: "self"` and an explicit `blockedWhenImpersonating` (ADR-101) | `getOrgContext()` for user-global data |

### 6.3 Concrete GatoJS changes worth considering

| # | Proposal | Kind | Effort |
| --- | --- | --- | --- |
| 1 | Document the "own model keyed by user" pattern: a gatojs-docs guide (section 7), a row in the AGENTS.md task router, a paragraph in `gato-new-module` and `gato-extend` with the decision table | docs | S (2 to 3 h) |
| 2 | Restrict `schemaRelations.field` on `User`, `Session`, `Account`, `Organization`, `Member` to relation fields (`<name> <Model>[]` or `<Model>?`) in `moduleManifestSchema`; allow scalars only for GatoJS modules with an explicit `userColumns` list reviewed in the GatoJS repo | CLI validation | S to M (3 to 5 h) |
| 3 | Architecture test: no `prisma.user.update*/create/delete*` outside `src/features/users/`, `src/shared/lib/auth/` and `scripts/lib/admin-*`; projects get the same check through `doctor` | test | S (2 h) |
| 4 | User-scoped events: `account.profile-updated`, `account.password-changed`, `users.role-changed`, delivered without an organization (or once per membership with a clear rule); closes the gap ADR-71 left open | core feature + ADR | M to L (1 to 2 days) |
| 5 | `access: "self"` for `defineCommand`: context `{ userId, impersonatedBy }`, no service mode, `blockedWhenImpersonating` honoured, before-hooks and events; port `updateAccountNameCommand` | core feature | M (1 day) |
| 6 | Component handles for the account cards (`account.details`, `account.password`) and an `account.sections` position option (top or bottom) | slots | S (3 to 4 h) |
| 7 | Batch data for users table columns: a server `users.table.data` provider per contribution (`(userIds) => Record<userId, T>`) passed to the cell | slot API | M (1 day) |
| 8 | Slots on the organization members view (`organizations.members.columns`, `.row-actions`), so owners in multi-org get the same extension story as global admins | slots | M (4 to 6 h) |
| 9 | Make `impersonation-block` refuse `/update-user` with any field other than `name` and `image` while impersonating | security hardening | S (2 h, critical file, strict mode) |
| 10 | DX 5 spec: a sign-up slot plus a typed `onSignUp` hook that writes extra fields to the module's own table in the same flow as `applySignupMembership` | spec then feature | M spec, L feature |
| 11 | Split `src/shared/lib/auth/` by context (`identity/`, `impersonation/`, `admin/`, `signup/`) and move feature imports out of `index.ts` behind hooks | refactor, Gato files | M (1 day), only with a version bump note |

Order suggestion: 1, 3, 9 now (cheap, prevent growth); 2 before the 2FA module lands; 4 and 5 together with an ADR
superseding ADR-71; 6, 7, 8 with DX 5.

### 6.4 Method and limits of this note

- Read: `prisma/schema/*.prisma`, `src/shared/lib/auth/` (config, impersonation, guards), `src/features/account/`,
  `src/features/users/`, `src/app/[locale]/(app)/{account,users}/page.tsx`, `src/shared/lib/{events,commands,modules}/`,
  `packages/gato-cli/src/{manifest,generate,assemble}/`, `EXTENSION_POINTS.md`, ADR-42, 61, 71, 82, 92, the DX 4 spec
  and plan, the auth methods plan.
- Not run: no build, no migration, no test. The typing claim for plugin-declared user fields (2.3, last row) is
  unverified; check it with a spike before writing it into docs.
- `User` write sites were counted with a grep for `(prisma|tx).user.(update|create|delete|upsert)`: writes only in
  `account-write.ts`, `scripts/lib/admin-create.ts` and the integration test helper, plus better-auth itself.

## 7. Outline for a gatojs-docs guide

**Title:** Extending users and accounts

1. **The rule in one paragraph.** `User` belongs to authentication. Your module owns its own data about a user.
2. **Where user data lives.** Diagram: `User` (identity), `Member` (membership), module tables pointing at them.
   Table of the contexts from 5.1, short.
3. **Add a profile to every user.** Code:
   - `prisma/schema/profiles.prisma` with `model UserProfile { id String @id @default(uuid(7)) @db.Uuid; userId String @unique @map("user_id") @db.Uuid; phone String?; user User @relation(fields: [userId], references: [id], onDelete: Cascade); @@map("user_profiles") }`;
   - manifest `schemaRelations: [{ "model": "User", "field": "profile UserProfile?" }]`, `npm run gato -- generate`,
     `npx prisma migrate dev --name user_profiles`;
   - a query `getMyProfile()` with `requireUser()` and `where: { userId: user.id }`.
4. **Data about a member of one organization.** `MemberProfile` with `organizationId` + `userId`, the tenant guard,
   `getOrgContext()`, an isolation test with two organizations, a subscriber on `organizations.member-removed`.
5. **Show it on the account page.** `slots.ts` with `defineContribution("account.sections", ...)`, a server component
   that receives `{ userId }`, a form calling a self command (`access: "self"`); when to block it during impersonation.
6. **Show it to admins.** `users.table.columns` with `defineColumnContribution`, `users.table.row-actions`; the
   per-row fetch caveat.
7. **React to user lifecycle.** `subscribers.ts` on `auth.signed-up`, `organizations.member-added`, and the user events
   `account.profile-updated`, `account.password-changed`, `users.role-changed`, `users.removed`, `users.banned`; a queued subscriber creating a billing customer; why subscribers must not use Next or React.
8. **Change or block admin actions.** `command-hooks.ts` with a `before` hook on `users.remove` refusing while the user
   has open invoices.
9. **Hook better-auth.** `auth.ts` with a hook on a path that has no event or command, the warning that these are not
   GatoJS commands. Name changes are the event `account.profile-updated`, and a rule on the name is a self hook on
   `account.update-name`.
10. **When a column on `User` is right.** Only for fields better-auth reads during authentication; shipped by GatoJS or by
    an eject with a reason; consequences (migration on a hot table, no HTTP `/update-user`, typing).
11. **Sign-up fields and the user menu.** Link to DX 5 and the `app.user-menu` slot once released.
12. **Checklist.** Own table, back-relation only, events not fields, slots not edits, isolation test, no `User` writes.
