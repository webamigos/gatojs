---
name: gato-plan
description: Turn an accepted spec or a clear request into a phased plan of tasks for a GatoJS project - seams, behaviors as literals, mutations to kill, versions, gates. Use before running tasks with gato-task. Triggers - "plan this feature", "write a plan", "break this into tasks", "zaplanuj funkcję", "napisz plan", "rozbij na zadania".
---

# A plan for a feature

A plan turns a spec into tasks that `gato-task` can run one by one (`.agents/skills/gato-task/SKILL.md`). The spec comes from the `gato-spec` skill (`.agents/skills/gato-spec/SKILL.md`).

## Output

Write `docs/plans/YYYY-MM-DD-<slug>.md` (today's date, a short English slug) from `.agents/skills/gato-plan/template.md`, linking the accepted spec in `docs/specs/` when one exists. When no spec exists, the plan records the source request instead: who asked, in one or two sentences. Create `docs/plans/` when it is missing. Plans are committed documents: never put them under the git-ignored state directory.

## Steps

1. **Mode.** Run `npm run task:mode`. Light: leave out "Mutations to kill", unless a person asks for mutation tests. Strict: it is required in every task.
2. **Read.** The accepted spec when one exists (otherwise the source request is recorded in the plan), `AGENTS.md`, `AGENTS.project.md` when it exists, the code each task touches. Check every file and signature you name.
3. **Split.** One task is one branch and one PR, independently shippable. Give each task `Depends on:` and a `Status:` line (`todo`, `in progress`, `done`) and order tasks into waves; tasks that edit the same file are serialized. Name the plan's `Integration branch:` (`none` by default, or `feat/<feature>`); with one, tasks of a wave may run in parallel even when they edit the same version files. Tasks on an integration branch do not bump versions.
4. **Seams.** Per task name files, exported signatures and types, no code bodies.
5. **Behaviors.** Per task, input to expected result as a literal (a value or a string typed in the plan). Include negative cases: invalid input, no session, another organization, too low a role, a failing dependency. Data code gets an organization isolation case; a command on organization data states its service-mode confirmation.
6. **Mutations to kill.** Code changes a test must catch, such as "removing the `organizationId` filter".
7. **Messages.** Messages visible to users of the feature are i18n keys with text for every locale the project declares (`gato locales` lists them; GatoJS itself: `pl` and `en`); Behaviors assert the literals. A table of keys with their texts belongs in the plan.
8. **Versions and gates.** Which manifests or packages change, and which gates run: `npm run verify`, `npm run test:integration` for data code, the `gato-code-review` skill. With an integration branch, versions are bumped once, in the final pull request; each task's `Versions:` line says `none (integration branch)`, and the plan's `## Versions` section lists that one bump.
9. **Hand over.** Report the path; execution is the `gato-task` skill.

Exploration notes may live in a directory outside the repository; pass the path to agents as a pointer, and never commit the notes.
