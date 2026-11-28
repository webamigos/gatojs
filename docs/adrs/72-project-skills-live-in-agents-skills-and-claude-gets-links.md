# ADR-72: Project skills live in `.agents/skills`; Claude Code gets generated links in `.claude/skills`

**Status:** Proposed
**Date:** 2026-11-28
**Decided by:** an agent with Patryk (task approved 2026-11-28, plan `docs/plans/2026-11-28-agent-skills-layout.md`)

## Context

GatoJS ships its skills (`gato-task`, `gato-extend`, code review, new module, dependency upgrade) to every project. They lived in `.claude/skills/`, which only Claude Code reads. Codex and Cursor read `.agents/skills/<name>/SKILL.md` natively, so for them the skills were only Markdown files that `AGENTS.md` pointed at. Keeping two copies would drift. Three skills still had `wa-` names and Polish bodies, against the English-first and GatoJS naming rules.

Prior art: open-mercato (`scripts/install-skills.mjs`, MIT) makes the cross-agent `.agents/skills/` directory the canonical one and creates per-agent links only for agents that can't read it, Claude Code's `.claude/skills/` among them. GatoJS adopts the idea, not the code.

## Decision

- The one copy of every project skill is `.agents/skills/<name>/SKILL.md`, owned by `core` (`.agents/skills/**` in `kit/modules/core.json`). Projects add their own skills there too.
- `wa-new-module`, `wa-upgrade-dependency` and `wa-code-review` are renamed `gato-new-module`, `gato-upgrade-dependency` and `gato-code-review` and translated to English; descriptions keep Polish trigger phrases next to the English ones.
- Claude Code reads only `.claude/skills/`, so the CLI links each skill: `linkAgentSkills` in `packages/gato-cli/src/skills/links.ts` creates `.claude/skills/<name>` as a relative directory symlink (`../../.agents/skills/<name>`) on POSIX and a junction (absolute target, no admin rights needed) on Windows. It runs in `gato generate` / `npm run wa -- generate`, in the new `skills link` command, in the root `postinstall` (`node .wa/bin/wa.mjs skills link && prisma generate`) and in a `SessionStart` hook in `.claude/settings.json`, so a fresh clone without an install (Claude Code on the web) also gets the links.
- The step is idempotent: a correct link is left alone (compared by resolved target), a link to somewhere else or an empty directory is replaced, a link into `.agents/skills/` whose skill is gone is removed, and a real file or non-empty directory is never touched; the command prints a warning instead.
- The links are generated, so `.gitignore` ignores `/.claude/skills/`. `.dockerignore` drops `.agents` like `.claude`.
- Hooks (`.claude/hooks/`) and the test subagents (`.claude/agents/`) stay in `.claude/`: they are Claude Code features. `AGENTS.md` ("Agent tools") states the rules other agents follow by themselves: the `.gato/phase` test lock, no comments, no edits of Gato or generated files (`gato doctor --files` in `npm run verify` reports a changed Gato file), test agents as separate sessions.

## Rejected alternatives

- Two committed copies (`.agents/skills` and `.claude/skills`): they drift, and a project edit lands in one of them.
- Committed symlinks: Windows checkouts without `core.symlinks` get text files instead of links, and `wa create` copies files by content, not links.
- Keeping `.claude/skills` canonical and linking `.agents/skills` to it: Codex and Cursor would depend on the link step, and the open format would live under one vendor's directory.
- Copying the files into `.claude/skills` instead of linking: an edit through Claude Code would change the copy, not the skill.

## Consequences

- Change or add a skill in `.agents/skills/<name>/SKILL.md`; never in `.claude/skills/`.
- After a clone run `npm install` (or `npm run wa -- skills link`) before expecting Claude Code to list the skills; the `SessionStart` hook covers sessions that start without an install, and Claude Code may need a restart to pick up links created in the same session.
- A project still holding real directories in `.claude/skills/` gets a warning per directory; it moves them to `.agents/skills/`.
- `wa update` from an older kit deletes the old `.claude/skills/**` files; the following generate replaces the empty directories with links.
- The protect-gato-files hook resolves real paths, so an edit through `.claude/skills/<name>/SKILL.md` is checked as an edit of `.agents/skills/<name>/SKILL.md`.

## Enforcement

`packages/gato-cli/src/skills/__tests__/links.test.ts` (link creation, idempotency, safety rules, Windows junction target), `packages/gato-cli/src/__tests__/cli.test.ts` (`skills link` command), `src/__tests__/architecture/agent-skills-layout.test.ts` (skills exist with matching names, nothing tracked under `.claude/skills`, ignore and postinstall wiring, no `wa-*` skill names left), `src/__tests__/architecture/agent-workflow-is-shipped.test.ts`. `cited-paths-exist` and `documented-commands-exist` scan `.agents/**/*.md`.

## Sources

- Plan `docs/plans/2026-11-28-agent-skills-layout.md`.
- open-mercato `scripts/install-skills.mjs` header (MIT), read 2026-11-28.
- [ADR-57](57-the-agent-workflow-is-shipped-by-gatojs.md), [ADR-55](55-code-review-does-not-depend-on-coderabbit.md).
