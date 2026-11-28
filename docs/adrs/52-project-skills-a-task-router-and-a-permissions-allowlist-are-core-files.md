# ADR-52: Project skills, the Task Router and a `permissions` allowlist are core files

**Status:** Accepted
**Date:** 2026-11-21
**Decided by:** Patryk (the scope and the rejection of a plugin: the [Ragen harness spec](../specs/2026-11-21-harness-from-ragen-design.md) §5 and the [plan](../plans/2026-11-21-harness-from-ragen.md), Task 3); the plan executor (the list of `permissions` rules fitted to Claude Code syntax)

## Context

Agent instructions in GatoJS are `CLAUDE.md` and `AGENTS.md`. Links to documentation were scattered across the sections of `AGENTS.md`, and knowledge of recurring tasks (reviewing a change, upgrading a dependency, a new feature) lived only in long documents of the GatoJS repository, which a project does not have. Every gate and every read-only command required the user's approval, so the agent stopped work on `npm run verify` or `git diff`. Ragen (`ragen-app`) solves this with skills in `.claude/skills/`, a "Task Router" section in `AGENTS.md` and a `permissions.allow` list in `.claude/settings.json`; the spec moves those three elements into GatoJS.

## Decision

- Skills in `SKILL.md` files, owned by the core (listed in `files` in `kit/modules/core.json`), so they reach a project through `wa create`: code review (invariants `npm run verify` does not check), upgrading a dependency (with e2e as the gate, separately for better-auth, Prisma and Next.js), and a new module (a project feature in `projectModules` or a GatoJS module). Originally `wa-code-review`, `wa-upgrade-dependency` and `wa-new-module` in `.claude/skills/`; now `gato-code-review`, `gato-upgrade-dependency` and `gato-new-module` in `.agents/skills/` ([ADR-72](72-project-skills-live-in-agents-skills-and-claude-gets-links.md)).
- `AGENTS.md` has a "Task Router" section: a "task → where to look" table in which each cell points to a repository file, a documentation page or a skill. Rows for GatoJS modules point only at documentation, because a project without the module has no files of it.
- `.claude/settings.json` has `permissions.allow` with exact rules for gates and commands that write to no database: `npm run verify`, `lint`, `typecheck`, `npm test`, `npm run test`, `test:hooks`, `test:mutation:gate`, `npm run wa -- generate`, `npx tsc --noEmit`, `git status`, `git diff`, `git log`, `git show` (and later `npm run wa -- doctor --files`). Rules with `*` for test commands are excluded, because they would let through the integration configuration, which cleans the `_test` database (CodeRabbit's review in #25). The `hooks` section does not change.
- The plan listed the rule `Bash(npm run test:*)`. According to the Claude Code documentation a trailing `:*` means the same as ` *`, so the rule does not cover `test:<name>` scripts. Scripts that write to a database (`test:integration`, `test:mutation:integration`, `test:e2e`) or accept any Stryker configuration (`test:mutation`, `test:mutation:task`) stay off the list; `test:watch` too, because the process does not end.

## Rejected alternatives

- A Claude Code plugin shared by all Web Amigos projects: its versioning would be independent of GatoJS, so a skill could describe a different core version than the one in the project, and `wa kit sync` and GatoJS manifests do not cover it (plan, Task 3).
- The plan's `Bash(npm run test:*)` rule: it does not cover `test:<name>` scripts (the decision above).

## Consequences

- A skill is an instruction like `AGENTS.md`: a rule change in code is also a change to the skill that quotes it. A change to a skill in a project that helps others goes back to GatoJS as a pull request.
- A new Task Router row replaces a link in another `AGENTS.md` section rather than duplicating it, because Codex silently truncates instructions above 32 KiB.
- The agent runs gates and repository reads without asking. Commands that change a database other than the test one, install packages, delete files or push still need approval. A project adds its own rules in `.claude/settings.local.json`.
- Skills work as skills only in Claude Code (and, since [ADR-72](72-project-skills-live-in-agents-skills-and-claude-gets-links.md), in agents that read `.agents/skills/`). Other tools read them as plain Markdown through links in the router.

## Enforcement

- `npm run test:hooks` in `npm run verify` checks the hooks in `.claude/hooks/`, but not the content of `permissions`.
- The existence of `npm run` commands and paths cited in `AGENTS.md` and `.claude/**/*.md`, and the size of `AGENTS.md`, are guarded by the architecture tests of [ADR-50](50-repository-architecture-tests-ship-in-the-core.md); the skills layout by `src/__tests__/architecture/agent-skills-layout.test.ts`.
- Agreement of skill content with the code: convention only.

## Sources

- [Ragen harness spec](../specs/2026-11-21-harness-from-ragen-design.md) §5 and §6; [plan](../plans/2026-11-21-harness-from-ragen.md), Task 3; `ragen-app/.claude/skills/`, the "Task Router" section in `ragen-app/AGENTS.md` and `ragen-app/.claude/settings.json` as described in the spec; the [Claude Code permissions documentation](https://code.claude.com/docs/en/permissions).
