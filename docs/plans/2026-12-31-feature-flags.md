# Feature flags: plan

Spec: [`2026-12-31-feature-flags.md`](../specs/2026-12-31-feature-flags.md), accepted. Base: `main` at `8f703f620` (0.177.0). Task mode: strict.

Integration branch: none. T1 is useful alone: a project can use flags with defaults and set a value in the database.

## Checked in the code

| Claim                                                              | Status   | Evidence                                                                                                                                                                                                        |
| ------------------------------------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A command of a global admin can write for another organization     | verified | `runForOrganization(organizationId, reason, fn)` in `src/shared/lib/tenant-scope/run-for-organization.ts`. Without it the scope of the command refuses the write                                                |
| A file that a feature exports can be registered for the worker too | verified | `workflows.ts`: `hasWorkflows` in `packages/gato-cli/src/generate/{index,registry}.ts` → `moduleWorkflows` in `src/server-registry.generated.ts`. A file without the export gives a note, not a broken registry |
| In one request all questions get the same answer (spec, D4)        | narrowed | React `cache` works only while a page renders. It does not work in a server action, a route or the worker. So the promise holds for a page; other code asks once and passes the answer on. See T1               |
| React must not be imported by code that runs in the worker         | verified | `AGENTS.md`, "Background jobs". `request-organization.ts` shows the way around: `request-auth.ts` registers a reader                                                                                            |
| An audit entry needs an organization                               | verified | `OrganizationAuditEvent` in `src/shared/lib/audit.ts`. A change for the whole app is written in the active organization of the admin, as in `jobs.run-now`                                                      |
| A command can refuse a person who acts as another person           | verified | `blockedWhenImpersonating: true`, code `core.impersonation-blocked`                                                                                                                                             |
| A command that writes needs an event                               | verified | `src/__tests__/command-events-guard.test.ts`                                                                                                                                                                    |

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked.
3. `test-reviewer` runs its checklist and mutation testing on the changed files.
4. Gates, as listed in each task.

## Messages and locale

Namespace `feature-flags`, in `src/features/feature-flags/i18n/{en,pl}.json`.

| Key                           | pl                                                              | en                                                        |
| ----------------------------- | --------------------------------------------------------------- | --------------------------------------------------------- |
| `nav`, `title`                | Flagi funkcji                                                   | Feature flags                                             |
| `description`                 | Włącz część aplikacji dla jednej organizacji lub dla wszystkich | Turn a part of the app on for one organization or for all |
| `state-default`               | Domyślnie                                                       | Default                                                   |
| `state-on`                    | Włączona                                                        | On                                                        |
| `state-off-for-everybody`     | Wyłączona dla wszystkich                                        | Off for everybody                                         |
| `value-on`                    | Włączona                                                        | On                                                        |
| `value-off`                   | Wyłączona                                                       | Off                                                       |
| `past-date`                   | Do usunięcia od {date}                                          | Due for removal since {date}                              |
| `not-in-code`                 | Nie ma jej w kodzie                                             | Not in the code                                           |
| `remove-values`               | Usuń zapisane wartości                                          | Remove the saved values                                   |
| `note`                        | Powód                                                           | Reason                                                    |
| `audit-changed`               | Zmieniono flagę funkcji                                         | Feature flag changed                                      |
| `errors.unknown-flag`         | Tej flagi nie ma w kodzie                                       | This flag is not in the code                              |
| `errors.note-required`        | Podaj powód wyłączenia dla wszystkich                           | Give a reason for turning it off for everybody            |
| `errors.organization-missing` | Nie ma takiej organizacji                                       | There is no such organization                             |
| `errors.still-in-code`        | Ta flaga jest w kodzie                                          | This flag is in the code                                  |
| `errors.change-failed`        | Nie udało się zmienić flagi                                     | The flag was not changed                                  |

## Waves

| Wave | Tasks | Notes                                                           |
| ---- | ----- | --------------------------------------------------------------- |
| 1    | T1    | Definition, registry, tables, `isFlagEnabled`, helper for tests |
| 2    | T2    | Commands, audit, event                                          |
| 3    | T3    | Two pages                                                       |
| 4    | T4    | Doctor, tab of the dev console, documentation                   |

## T1. Definition, tables and the question

**Branch:** `feat/feature-flags` · Depends on: none · Status: done

Versions: new module `feature-flags` 0.1.0; `gato-cli` minor (it registers `flags.ts`); core gets `request-memo.ts`.

Seams:

- `src/features/feature-flags/define-flag.ts`: `export function defineFlag<const Key extends string>(flag: FlagDefinition<Key>): Flag<Key>`. `FlagDefinition` is `{ key; label: Record<string, string>; default: boolean } & ({ removeBy: string } | { permanent: string })`.
- `src/features/feature-flags/registry.ts`: reads `moduleFlags`; `export function registeredFlags(): readonly Flag[]`; refuses two flags with one key, and a key whose first part is not the key of its feature.
- `src/features/feature-flags/effective-value.ts`: `export function effectiveValue(flag, saved: { app: AppState | undefined; organization: boolean | undefined }): boolean`, pure. `type AppState = "on" | "off-for-everybody"`.
- `src/features/feature-flags/services/flag-values.ts`: the memory of the process, without Prisma, so tests need no waiting and no database.
  - `export interface FlagValuesSource { readApp(): Promise<{ key: string; state: string }[]>; readOrganization(organizationId: string): Promise<{ key: string; enabled: boolean }[]> }`
  - `export interface FlagValues { app(): Promise<ReadonlyMap<string, AppState>>; organization(organizationId: string): Promise<ReadonlyMap<string, boolean>>; forget(): void }`
  - `export function createFlagValues(source: FlagValuesSource, options: { now(): number; reportFailure(error: unknown): void }): FlagValues`. A failure gives the last known values for 5 minutes, then an empty map.
- `src/features/feature-flags/services/saved-flag-values.ts`: `export function savedFlagValues(): FlagValues`, the one memory of the process with the Prisma source. It lives on `globalThis`, because the build has several copies of a file.
- `src/features/feature-flags/api.ts`: `export async function isFlagEnabled(flag: Flag, organizationId: string | null): Promise<boolean>`; also exports `defineFlag`. No Next.js and no React.
- Core, `src/shared/lib/request-memo.ts`: `export function registerRequestMemo(reader: () => Map<string, unknown>): void` and `export function currentRequestMemo(): Map<string, unknown> | undefined`. `src/shared/lib/auth/request-auth.ts` registers a map from React `cache`, as it does for the organization. Outside the render of a page `cache` gives a new map each time, so nothing is remembered there.
- `src/features/feature-flags/testing.ts`: `export function setFlagsForTest(values: Partial<Record<string, boolean>>): void`, cleared after each test.
- `packages/gato-cli/src/generate/{index,registry}.ts`: `hasFlags`, `moduleFlags`, and a note for a `flags.ts` without the export `flags`. A project without the module gets no import of it.
- `prisma/schema/feature-flags.prisma`: `FeatureFlagValue` (`key` unique, `state`, `note`, `updatedById`, `updatedAt`), `FeatureFlagOrganizationValue` (`organizationId`, `key`, `enabled`, `note`, `updatedById`, `updatedAt`; unique on organization and key; deleted with the organization). The author becomes empty when the user is removed.
- `gato/modules/feature-flags.json`, as `numbering.json`.

### Behaviors

`defineFlag`: key `projects.ai-summary` → the same definition, frozen; `AiSummary`, `projects`, `projects.` → error with the key in the text; `removeBy: "2027-02-30"` → error; `permanent: " "` → error; neither `removeBy` nor `permanent` → type error.

`effectiveValue`:

| default | app                 | organization | result  |
| ------- | ------------------- | ------------ | ------- |
| `false` | none                | none         | `false` |
| `true`  | none                | none         | `true`  |
| `false` | `on`                | none         | `true`  |
| `false` | `on`                | `false`      | `false` |
| `true`  | none                | `false`      | `false` |
| `false` | none                | `true`       | `true`  |
| `true`  | `off-for-everybody` | `true`       | `false` |

`isFlagEnabled`:

1. The first question reads the database; a second one 9.999 s later does not; one at 10 s does.
2. Ten questions at once with an empty memory → one read, not ten.
3. `null` as the organization → no read of the table of organizations.
4. Organization A has the flag on, B has no value → A `true`, B `false`.
5. Inside the scope of A, a question about B → `TenantScopeError`, also when the memory has the answer.
6. In a job of organization A, a question about A → its value, with no exit from the scope.
7. The database fails after a good read (`on`) → `true` until 5 minutes after that read, then `default`. With `off-for-everybody` → `false` for those 5 minutes, also for an organization that has it on.
8. The database fails at the first question → `default`, no exception. The next question within 10 s does not ask the database again.
9. The database fails for 3 minutes with a question each second → 3 entries in the log, without an address or a password of the database.
10. A saved state that the code does not know, such as `maybe` → as if there were no value.
11. 1001 organizations asked → the one that was not asked for the longest time leaves the memory; its next question reads the database.
12. While a page renders, a value that changes between two questions → both answers are the first one.
13. `setFlagsForTest({ "projects.ai-summary": true })` → `true` without a database; the next test gets `default`. A key that no flag has → error.

`gato generate`: `flags.ts` with `export const flags = [...]` → an entry in `moduleFlags`; without the export → the note; without the module `feature-flags` → no list and no import. A disabled feature has no flags.

### Mutations to kill

- Removing the `organizationId` filter → behaviors 4 and 5.
- The value of the organization before `off-for-everybody` → the last row of the table.
- `<` instead of `<=` at 10 s and at 5 minutes → behaviors 1 and 7.
- `TenantScopeError` treated as a database failure → behavior 5.
- No shared read for questions at once → behavior 2.

Gates: `npm run verify`; `npm run test:integration` for the new files; `gato-code-review`; the worker build.

## T2. Commands and audit

**Branch:** `feat/feature-flags-commands` · Depends on: T1 · Status: done

Versions: `feature-flags` 0.2.0.

Seams, in `src/features/feature-flags/services/commands/`:

- `set-app-value-command.ts`: `setAppValueCommand(input, confirmation?)`, input `{ key, state: "default" | "on" | "off-for-everybody", note? }`.
- `set-organization-value-command.ts`: `setOrganizationValueCommand(input, confirmation?)`, input `{ key, targetOrganizationId, value: "default" | "on" | "off", note? }`. The field is not called `organizationId`, because a command refuses that name when it is not the active organization. The write goes through `runForOrganization`.
- `remove-flag-values-command.ts`: `removeFlagValuesCommand(input, confirmation?)`, input `{ key }`, only for a key that is not in the code.
- All: `access: "global-admin"`, `blockedWhenImpersonating: true`, event `feature-flags.changed` with `{ key, targetOrganizationId: string | null, previous, next }` in the same transaction, audit `feature-flag.changed` with the old and the new value and the note, then the memory of this process is cleared.
- An unknown field in the input is refused with `core.invalid-input`. `default` without a saved value changes nothing. A saved state that this version does not know counts as no value. A note sent with `default` is not saved, because the row goes away.
- Result: `OperationResult<{ key: string }>`. A note is trimmed; an empty one is saved as `null`; at most 500 characters.
- Errors: `src/features/feature-flags/contracts/error-codes.ts`, `FEATURE_FLAGS_ERROR_CODES`. Failure code of all: `feature-flags.change-failed`.
- Audit: `entityType: "feature-flag"`, `entityId` is the key. Whole app: `{ state, note }`, in the active organization of the admin. One organization: `{ value, note }`, in that organization. No value is `{ state: "default", note: null }`. Removal of old values: `{ state, note, organizations: <number of rows> }` → `null`.
- Event: `previous` and `next` are the same words as in the input (`"default"`, `"on"`, `"off"`, `"off-for-everybody"`). Removal: `next: "removed"`, `previous` is the state of the app. The event belongs to the active organization of the admin, and it does not go out as a webhook.
- Two changes of one key wait for each other: an advisory lock on the key in the transaction, inside `withoutTenantScope`.

### Behaviors

1. `on` for the whole app → the table has one row, the next `isFlagEnabled` in this process is `true` at once, one audit entry, one event.
2. `default` → the row is gone; the entry has `on` → `default`.
3. The same state again with the same note → success, no write, no entry, no event. The same state with another note → the note is saved, one entry, one event.
4. `off-for-everybody` without a note, or with spaces only → `feature-flags.note-required`; nothing is saved.
5. A note of 501 characters → `core.invalid-input`.
6. A key that is not in the code → `feature-flags.unknown-flag`.
7. A value for organization B while A is active → the row and the audit entry belong to B; A has neither.
8. An organization that does not exist → `feature-flags.organization-missing`.
9. An owner of an organization who is not a global admin, a member, no session → `core.denied` or the sign-in page; nothing is saved.
10. A person who acts as another person → `core.impersonation-blocked`.
11. Service mode without the confirmation → `core.service-mode-confirmation-required`.
12. Two admins save at the same time → one row, two entries, and the second entry has the first value as the old one.
13. `removeFlagValues` for a key in the code → `feature-flags.still-in-code`; for another key → rows of all organizations are gone, one entry.
14. The transaction fails → the memory is not cleared and there is no audit entry.

### Mutations to kill

- `access: "module"` instead of `"global-admin"` → behavior 9.
- Audit in the active organization → behavior 7.
- Clearing the memory left out → behavior 1.

Gates: as in T1.

## T3. Pages

**Branch:** `feat/feature-flags-pages` · Depends on: T2 · Status: done

Versions: `feature-flags` 0.3.0.

Seams:

- `module.ts`: `adminOnly: true`, `nav: [{ id: "feature-flags.admin", href: "/admin/flags", labelKey: "nav", icon: "flag", order: 96 }]`, `routePrefixes: ["/admin/flags"]`.
- `src/app/[locale]/(app)/admin/flags/page.tsx` and `[key]/page.tsx`; a key that is not in the code → not found.
- `flag-label.ts`: `flagLabel(flag, locale, defaultLocale): string`.
- `removal.ts`: `isPastRemoval(flag, today): boolean`, `today` is `calendarDayInTimeZone(now, context.timezone)`.
- `services/queries/flags-overview-query.ts`:

```ts
export type AppStateChoice = "default" | "on" | "off-for-everybody";

export interface FlagOverview {
  key: string;
  label: string;
  state: AppStateChoice;
  default: boolean;
  organizations: number;
  removeBy: string | null;
  isPastRemoval: boolean;
}

export interface FlagsOverview {
  flags: FlagOverview[];
  leftovers: { key: string; organizations: number }[];
}

export function getFlagsOverviewQuery(locale: Locale): Promise<FlagsOverview>;
```

`flags` in the order of the keys. `leftovers` are saved keys that are not in the code, of both tables. It counts across organizations in `withoutTenantScope`.

- `services/queries/flag-details-query.ts`: `getFlagDetailsQuery(key, input, locale): Promise<FlagDetails | null>`; `null` for a key that is not in the code. `FlagDetails` is `FlagOverview` with `note`, `permanent: string | null`, `updatedAt: Date | null`, `updatedBy: string | null` (the name) and `list: PaginatedResult<FlagOrganization>`.

```ts
export interface FlagOrganization {
  id: string;
  name: string;
  value: "default" | "on" | "off";
  note: string | null;
  isOn: boolean;
}
```

`input` holds `search` (a part of the name, any letter case) and `page`; 20 per page. Organizations with an own value come first, each part by name (two groups of `loadPage`). `isOn` is what `isFlagEnabled` answers.

- `components/flags-table.tsx` (`{ overview }`), `components/flag-state-form.tsx` (`{ flag: { key, state, note, default } }`), `components/flag-organizations.tsx` (`{ flagKey, isOffForEverybody, list, search }`), `components/remove-values-button.tsx` (`{ flagKey }`). Writes only through `useServiceModeAction().run`; after a saved change a toast and `router.refresh()`.

### Behaviors

1. A member or an owner opens `/admin/flags` → the same answer as `/admin/jobs` gives them.
2. No flags in the code → an empty state that says how to add the first one.
3. `removeBy` yesterday → "Due for removal since …"; today → nothing. "Today" is counted in the time zone of the organization.
4. Choosing "Off for everybody" → a field for the reason and a red button; without the reason the message is next to the field.
5. A flag that is off for everybody → the list of organizations says that their values do not count now.
6. A label without the language of the page → the label of the default language, then the key.
7. Cancel in the service mode dialog → nothing is sent and the form keeps its values.
8. Keyboard and screen reader: the state is a group of radio buttons with a name; the state is text, not only a color.
9. `flagsOverview`: `projects.ai-summary` on for the app, two organizations with an own value, `projects.pdf-export` without values, `projects.old-export` only saved (one organization) → two flags with 2 and 0 organizations, one leftover with 1.
10. Organizations: 21 of them, one with an own value → page 1 has that one first and 19 others by name, page 2 has one. `search=ALF` finds "Alfa". An own value "off" with the app on → `isOn: false`; no own value → `isOn: true`; off for everybody → all `false`.
11. A leftover → its key, the number of organizations and "Remove saved values" with a question first; a flag in the code has no such button.
12. The value of an organization changes in its row: a select "Default / On / Off" and Save; the reason is optional. The row says the result in words: "On" or "Off".
13. An error of a command is a message next to the form, and the chosen value stays.

### Texts

| Key                       | en                                                                                      | pl                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `nav`, `title`            | Feature flags                                                                           | Flagi funkcji                                                                       |
| `description`             | Turn parts of the app on or off without a deployment. A change works within 10 seconds. | Włączaj i wyłączaj części aplikacji bez wdrożenia. Zmiana działa w ciągu 10 sekund. |
| `empty`                   | There are no flags in the code yet                                                      | W kodzie nie ma jeszcze flag                                                        |
| `empty-hint`              | Add the first one with defineFlag in src/features/<feature>/flags.ts                    | Dodaj pierwszą przez defineFlag w pliku src/features/<funkcja>/flags.ts             |
| `column-flag`             | Flag                                                                                    | Flaga                                                                               |
| `column-state`            | State                                                                                   | Stan                                                                                |
| `column-organizations`    | Own values                                                                              | Własne wartości                                                                     |
| `column-removal`          | Remove by                                                                               | Do usunięcia                                                                        |
| `state-default-on`        | Default: on                                                                             | Domyślnie włączona                                                                  |
| `state-default-off`       | Default: off                                                                            | Domyślnie wyłączona                                                                 |
| `state-on`                | On for everybody                                                                        | Włączona dla wszystkich                                                             |
| `state-off-for-everybody` | Off for everybody                                                                       | Wyłączona dla wszystkich                                                            |
| `past-removal`            | Due for removal since {day}                                                             | Do usunięcia od {day}                                                               |
| `permanent`               | Stays in the app: {reason}                                                              | Zostaje w aplikacji: {reason}                                                       |
| `state-legend`            | State for the whole app                                                                 | Stan dla całej aplikacji                                                            |
| `on-hint`                 | An organization with the value Off stays off                                            | Organizacja z wartością „Wyłączona” ma ją nadal wyłączoną                           |
| `note`                    | Reason                                                                                  | Powód                                                                               |
| `save`                    | Save                                                                                    | Zapisz                                                                              |
| `turn-off`                | Turn off for everybody                                                                  | Wyłącz dla wszystkich                                                               |
| `saved`                   | Saved                                                                                   | Zapisano                                                                            |
| `organizations`           | Organizations                                                                           | Organizacje                                                                         |
| `organizations-off`       | The flag is off for everybody, so these values do not count now                         | Flaga jest wyłączona dla wszystkich, więc te wartości teraz nie działają            |
| `search`                  | Search organizations                                                                    | Szukaj organizacji                                                                  |
| `no-organizations`        | No organization fits the search                                                         | Żadna organizacja nie pasuje do wyszukiwania                                        |
| `value-of`                | Value for {name}                                                                        | Wartość dla: {name}                                                                 |
| `value-default`           | Default                                                                                 | Domyślna                                                                            |
| `value-on`                | On                                                                                      | Włączona                                                                            |
| `value-off`               | Off                                                                                     | Wyłączona                                                                           |
| `works-as`                | Works as: {value}                                                                       | Działa jako: {value}                                                                |
| `leftovers`               | Saved values without a flag                                                             | Zapisane wartości bez flagi                                                         |
| `leftovers-hint`          | These flags are no longer in the code. Their values do nothing.                         | Tych flag nie ma już w kodzie. Ich wartości nic nie robią.                          |
| `remove-values`           | Remove saved values                                                                     | Usuń zapisane wartości                                                              |
| `remove-question`         | Remove the saved values of {key}?                                                       | Usunąć zapisane wartości flagi {key}?                                               |
| `remove-warning`          | It removes the value of the app and of every organization. You cannot undo it.          | Usunie to wartość dla aplikacji i dla każdej organizacji. Tego nie da się cofnąć.   |
| `cancel`                  | Cancel                                                                                  | Anuluj                                                                              |

### Mutations to kill

- `requireModuleAccess` left out in a query → behavior 1.
- `<=` instead of `<` in the date of removal → behavior 3.

Gates: as in T1, and `gato-ui-screenshots`.

## T4. Doctor, dev console and documentation

**Branch:** `feat/feature-flags-tools` · Depends on: T3 · Status: in progress

Versions: `feature-flags` 0.4.0; `gato-cli` minor.

Seams, doctor (`gato doctor` and `gato doctor --files`, so also `npm run verify`):

- `packages/gato-cli/src/doctor/flags.ts`: `flagsDoctorLines({ today, files }: { today: string; files: readonly { path: string; source: string }[] }): string[]`. It reads the text of `flags.ts`; comments do not count.
- `packages/gato-cli/src/commands/doctor.ts`: `doctorFlags({ projectDir, log, today }: { projectDir: string; log: (line: string) => void; today?: string }): Promise<void>`. It reads `src/features/*/flags.ts` in the order of the names, only when the module `feature-flags` is in the state of the project. Without `today` it is the day of the computer.
- The lines:
  - `flags: projects.ai-summary in src/features/projects/flags.ts was due for removal on 2026-12-30. Remove the flag and its old code, or give it a later removeBy.`
  - `flags: src/features/projects/flags.ts has a removeBy that is not written as a day, so it was not checked.` (once per file)

Seams, dev console:

- `src/features/feature-flags/effective-value.ts`: `explainValue(flag, saved): { isOn: boolean; source: ValueSource }`, `type ValueSource = "off-for-everybody" | "organization" | "app" | "code"`; `effectiveValue` is its `isOn`.
- `api.ts`: `isFlagEnabled` records `devtoolsProbe.record("feature-flags.question", () => ({ key, organizationId, isOn, source }))` for each question, also for a remembered answer. When the saved values could not be read, `source` is `"not-read"`.
- `services/commands/devtools-flags.ts` (`"use server"`): `devtoolsFlags(confirmation?: unknown): Promise<OperationResult<DevtoolsFlag[]>>`, as `devtoolsJobsOverview`: `requireModuleAccess("feature-flags")`, the confirmation of service mode, `runInRequestOrganization`; a failure → the code `feature-flags.devtools-failed`. It reads the database, not the memory. `interface DevtoolsFlag { key: string; isOn: boolean; source: ValueSource; removeBy: string | null; isPastRemoval: boolean }` in `contracts/flag-pages.types.ts`, in the order of the keys, for the active organization.
- `devtools.ts`: the tab `feature-flags.flags`, label "Flags", labelKey `feature-flags.devtools-tab`, kinds `["feature-flags.question"]`, priority 55. `devtools-tab.tsx`: two tables and a link to `/admin/flags`: the console itself changes nothing, so each change has its permission check and its entry in the change log. The list is loaded on opening and again when the active organization changes (`useServiceMode().organizationId`).
- `AGENTS.md` (Task Router row), skill `gato-extend`, pages in gatojs-docs, a release note.

### Behaviors

1. `removeBy: "2026-12-30"`, today `2026-12-31` → the first line above; the exit code stays 0. `removeBy: "2026-12-31"` → no line.
2. `permanent` → no line. The module is not installed → no line. Two flags in one file, one of them late → only its key. A late flag in a comment → no line. `removeBy: END` → the second line.
3. The tab in production → absent, as every tab.
4. The list has every flag of the code. Nothing saved → the default and `code`. The app on → on and `app`. A value of the organization → that value and `organization`, also with the app on. Off for everybody → off and `off-for-everybody`, also with a value of the organization.
5. One request asks twice about the same flag → two entries with the same answer. A question with `null` as the organization → `organizationId: null`.
6. Another organization becomes active → the list shows its values, not the ones of the previous organization, also when the older answer comes later.
7. An owner or a member calls `devtoolsFlags` → the same refusal as `devtoolsJobsOverview` gives. A superadmin in service mode without the confirmation → `core.service-mode-confirmation-required`.
8. The list could not be read, or the person is not a global admin → "The list of flags is not available" and the questions are still there.
9. The questions of the chosen request: key, organization, "On" or "Off", the source in words. No questions → "No flag was asked about in this request".
10. The database is down → the question is recorded with the default and `not-read`.

### Texts

| Key                        | en                                      | pl                                          |
| -------------------------- | --------------------------------------- | ------------------------------------------- |
| `devtools-tab`             | Flags                                   | Flagi                                       |
| `devtools-list`            | Flags in the active organization        | Flagi w aktywnej organizacji                |
| `devtools-questions`       | Questions in this request               | Pytania w tym żądaniu                       |
| `devtools-no-questions`    | No flag was asked about in this request | To żądanie nie pytało o żadną flagę         |
| `devtools-unavailable`     | The list of flags is not available      | Lista flag jest niedostępna                 |
| `devtools-open`            | Open the page of the flags              | Otwórz stronę flag                          |
| `column-source`            | Where from                              | Skąd                                        |
| `source-off-for-everybody` | Off for everybody                       | Wyłączona dla wszystkich                    |
| `source-organization`      | The organization                        | Organizacja                                 |
| `source-app`               | The whole app                           | Cała aplikacja                              |
| `source-code`              | The default in the code                 | Domyślna z kodu                             |
| `source-not-read`          | The default: saved values were not read | Domyślna: nie odczytano zapisanych wartości |
| `errors.devtools-failed`   | Could not read the flags                | Nie udało się odczytać flag                 |

### Mutations to kill

- A warning that changes the exit code → behavior 1.
- The source of a value always "code" → behavior 4.

Gates: as in T1.
