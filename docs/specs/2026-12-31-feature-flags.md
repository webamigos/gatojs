# Feature flags: spec

Date: 2026-12-31 · Status: accepted 2026-12-31

A team wants to turn a part of the app on for one organization, watch it, and then turn it on for everybody. It also wants a switch that stops a costly or broken part at once, without a deployment. Today GatoJS has only settings that need a new deployment.

## Goals

1. Code asks one function whether a flag is on, in a page, a command, a route and a job. A wrong name is a type error.
2. A global admin turns a flag on or off for the whole app or for one organization, and it works within seconds in every process.
3. Every change says who made it, when and why.
4. A database problem never turns a flag on by accident and never breaks a page because of a flag.
5. Old flags do not stay for years: the team sees flags that are past their date.
6. A project without the module pays nothing: no table, no query.

## Non-goals

- A share of people (10%), A/B tests, results of experiments.
- A flag for one person or for a role. Roles are permissions.
- Values other than on and off. A setting with a number or a text is configuration.
- A connection to a flag service. The function has one place where a project can replace the source later.
- Protection. A flag hides a feature that is not ready; `requireModuleAccess` and permissions protect data, with or without a flag.
- Turning a whole module on and off. That stays in `src/gato.config.ts`, because a module changes routes, tables and jobs.

## Current state

| Claim                                                                              | Status   | Evidence or correction                                                                                                                        |
| ---------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| GatoJS can switch something at run time for one organization                       | wrong    | A module is enabled in `src/gato.config.ts` for the whole app; environment variables are read at start                                        |
| A module can have a page for global admins only                                    | verified | `adminOnly: true` in `src/features/jobs/module.ts`, page `src/app/[locale]/(app)/admin/jobs`                                                  |
| A command can be limited to global admins                                          | verified | `access: "global-admin"` in `src/shared/lib/commands/define-command.ts`                                                                       |
| A command can write for an organization other than the active one                  | assumed  | Commands of `users` do it for accounts; the scope of an organization must be checked in the plan, see D6                                      |
| An organization job can read a table without `organizationId`                      | verified | `isWhereWithin` in `src/shared/lib/tenant-scope/organization-scope-check.ts`: such a model has no pin field, and a job skips the other checks |
| `gato generate` finds files such as `events.ts` in each feature and registers them | verified | `packages/gato-cli/src/generate/registry.ts`                                                                                                  |
| React `cache` already limits the read of the context to one per request            | verified | `resolveOnce` in `src/shared/lib/auth/org-context.ts`                                                                                         |
| Subscribers, jobs and command hooks run in the worker without Next.js              | verified | `AGENTS.md`, "Background jobs"; an architecture test checks it                                                                                |

## Decisions

### D1. Where is a flag described?

- (a) in code, in `src/features/<x>/flags.ts`; the database holds only the changes;
- (b) in the database, created on a screen.

Recommendation: (a). The key is checked by TypeScript, a review sees a new flag, a new environment needs no setup, and a removed flag disappears with its code. With (b) a typing mistake shows only at run time.

```ts
export const aiSummary = defineFlag({
  key: "projects.ai-summary",
  label: { en: "AI summary", pl: "Podsumowanie AI" },
  default: false,
  removeBy: "2027-06-30",
});

export const flags = [aiSummary];
```

`removeBy` is required, or `permanent: "<reason>"` for a switch that stays, such as an emergency stop. The first part of the key is the key of the feature.

### D2. Which value wins?

The value for the organization, then the value for the whole app, then `default` from the code. The emergency stop is a separate state for the whole app: `off for everybody` wins over the values of organizations. So the whole app has three states: no value, on, off for everybody.

Without the third state an admin who stops a broken feature would also have to find every organization that has it on.

### D3. How does code ask?

```ts
await isFlagEnabled(aiSummary, context.organizationId);
```

One function for pages, commands, routes and jobs. The organization is an argument, not read from the session, so it works in a job. `isFlagEnabled(flag, null)` answers for a place without an organization, such as the sign-in page.

A client component gets the answer as a prop from the server. There is no hook and no public route in the first version: a route would show the names of unfinished features to everybody.

### D4. How fast does a change work?

- (a) a query at each question;
- (b) all values in the memory of the process for 10 seconds;
- (c) Redis.

Recommendation: (b). One small query every 10 seconds in each process, whatever the traffic, and no new service. A change works everywhere within 10 seconds; the process that made it sees it at once. In one request all questions get the same answer.

The memory holds the values for the whole app and, for each organization that asked, its own values, up to 1000 organizations.

### D5. What happens when the database does not answer?

The last known values, for up to 5 minutes, also when they say "off for everybody"; then `default` from the code. An error is logged once per minute, not at every question.

A flag that stops something dangerous should have `default: false`: this is the answer after a start without a database.

### D6. Two tables

`FeatureFlagValue` (key, state, note, who, when) for the whole app, and `FeatureFlagOrganizationValue` (organization, key, on or off, note, who, when), unique on organization and key, deleted with the organization. The second follows the normal tenant rules. One table with an empty organization would need an exception from them at each read.

The command that writes a value for an organization takes its id, runs in the scope of that organization, and writes the audit entry there.

### D7. Who can change a flag and where?

Page `/admin/flags`, only for global admins and superadmins: a list with the state for the whole app, the number of organizations with an own value, the date of removal, and a page of a flag with its organizations. A reason is required for "off for everybody" and optional elsewhere.

Every change writes an audit entry `feature-flag.changed` with the old and the new value. A person who acts as another person cannot change flags.

An owner of an organization does not see flags in the first version.

### D8. How do old flags go away?

The page marks a flag after `removeBy`. `npx gato doctor` lists them as a warning. A test does not fail because of a date: a build that worked yesterday must work today.

A value in the database for a flag that is no longer in the code is shown as "not in the code" with a button that removes it.

### D9. Tests of a project

`setFlagsForTest({ "projects.ai-summary": true })` in `@/features/feature-flags/testing`. Without it a test gets `default`, without a database.

### D10. Messages

The texts of the module are i18n keys in `en` and `pl`. The label of a flag is a text for each language in the code, as in `navGroups`.

## Phases

1. Definition, registry in `gato generate`, both tables, `isFlagEnabled` with memory and failure rules, helper for tests.
2. Commands, audit, the two pages.
3. Doctor, documentation, a tab of the dev console, first use in a project.

## Answered questions

The owner accepted every recommendation on 2026-12-31.

1. **Is "off for everybody" stronger than the value of an organization (D2)?** Recommendation: yes. Consequence: one click stops the feature everywhere.
2. **Is a delay of up to 10 seconds fine (D4)?** Recommendation: yes. Consequence: no Redis is needed, and a change is not instant in other processes.
3. **Can only a global admin change flags (D7)?** Recommendation: yes. Consequence: an owner of an organization asks the team that runs the app. A switch for owners can come later as a setting of a flag.
4. **Is the date of removal required (D1)?** Recommendation: yes, or a written reason why the flag stays.
