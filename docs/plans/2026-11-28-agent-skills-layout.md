# Agent skills layout: `.agents/skills` with `.claude/skills` links

Owner-approved 2026-11-28. Decision record: ADR-72.

## Goal

One canonical place for project skills that every agent reads: `.agents/skills/<name>/SKILL.md` (Codex and Cursor read
`.agents/skills` natively). Claude Code reads only `.claude/skills`, so GatoJS creates `.claude/skills/<name>` as a link to
`.agents/skills/<name>`: a relative directory symlink on POSIX, a junction on Windows. The links are generated and
git-ignored. Hooks (`.claude/hooks`) and subagents (`.claude/agents`) stay in `.claude`.

The `wa-*` skills are renamed to `gato-*` and translated to English: `wa-new-module` → `gato-new-module`,
`wa-upgrade-dependency` → `gato-upgrade-dependency`, `wa-code-review` → `gato-code-review`.

## Files

- Create: `packages/gato-cli/src/skills/links.ts` (link logic, messages), `packages/gato-cli/src/skills/__tests__/links.test.ts`.
- Modify: `packages/gato-cli/src/generate/index.ts` (`generate()` also links skills and returns the report),
  `packages/gato-cli/src/bin.ts` (new `skills link` command, prints the report of `generate`),
  `packages/gato-cli/src/cli.ts` (`skills link` is a known command, usage line).
- Move: `.claude/skills/*` → `.agents/skills/*` (renamed and translated where needed).
- Modify: root `package.json` `postinstall`, `.gitignore`, `.dockerignore`, `.claude/settings.json` (`SessionStart` hook),
  `kit/modules/core.json` (`.agents/skills/**`), `.wa/kit.json` (`wa kit sync`), `scripts/lib/architecture/*` (scan `.agents`),
  architecture tests, docs and instructions.

## Signatures

```ts
// packages/gato-cli/src/skills/links.ts
export const AGENT_SKILLS_DIR = ".agents/skills";
export const CLAUDE_SKILLS_DIR = ".claude/skills";

export type SkillLinkReport = {
  linked: string[];   // ".claude/skills/<name>" created where nothing was
  replaced: string[]; // a link to somewhere else or an empty directory, now the right link
  removed: string[];  // a link into .agents/skills whose skill no longer exists
  skipped: string[];  // a real file or a non-empty real directory: left alone
};

export async function linkAgentSkills(input: {
  projectDir: string;
  platform: NodeJS.Platform;
}): Promise<SkillLinkReport>;

export function skillLinkMessages(report: SkillLinkReport): {
  info: string[];
  warnings: string[];
};
```

`generate(projectDir)` returns `{ changed: string[]; skillLinks: SkillLinkReport }` and calls
`linkAgentSkills({ projectDir, platform: process.platform })` after writing the generated files. `changed` keeps listing
only generated files.

## Behaviours

All paths in reports are project-relative with `/`, each list sorted by code point.

1. No `.agents/skills` directory → report `{ linked: [], replaced: [], removed: [], skipped: [] }`; `.claude/skills` is not created.
2. `.agents/skills/a/SKILL.md` and `.agents/skills/b/SKILL.md`, no `.claude` directory, platform `darwin` →
   `linked: [".claude/skills/a", ".claude/skills/b"]`; `.claude/skills/a` is a symlink, `readlink` returns
   `../../.agents/skills/a`; reading `.claude/skills/a/SKILL.md` returns the content of `.agents/skills/a/SKILL.md`.
3. Platform `linux` behaves like `darwin` (relative symlink `../../.agents/skills/a`).
4. Platform `win32` → the link is created with type `junction` and an absolute target: `readlink` returns
   `<projectDir>/.agents/skills/a` (on a POSIX test host the type is ignored, the absolute target is what is checked).
5. Only directories that contain `SKILL.md` are skills: `.agents/skills/README.md` (a file) and `.agents/skills/empty/`
   (a directory without `SKILL.md`) get no link.
6. Second run with nothing changed → all four lists empty; the links still point to the same targets.
7. A second run after a `win32` run (absolute target) on `win32` → all lists empty (the existing junction is recognised as
   correct by its resolved target, not by the literal string).
8. `.claude/skills/a` is a symlink to `../../somewhere/a` while `.agents/skills/a/SKILL.md` exists →
   `replaced: [".claude/skills/a"]`, `readlink` now `../../.agents/skills/a`.
9. `.claude/skills/a` is an empty real directory → `replaced: [".claude/skills/a"]`, now a symlink.
10. `.claude/skills/a` is a real directory with `SKILL.md` containing `mine` → `skipped: [".claude/skills/a"]`, the
    directory and its file are unchanged (content still `mine`), it is not a symlink.
11. `.claude/skills/a` is a regular file → `skipped: [".claude/skills/a"]`, file unchanged.
12. `.claude/skills/old` is a symlink to `../../.agents/skills/old` and `.agents/skills/old` does not exist (renamed skill) →
    `removed: [".claude/skills/old"]`, the link is gone.
13. `.claude/skills/mine` is a symlink to `../../elsewhere/mine` (exists or not) and no `.agents/skills/mine` → untouched,
    in no list.
14. `.claude/skills/own` is a real directory with files and no `.agents/skills/own` → untouched, in no list.
15. `.agents/skills` exists but is empty and `.claude/skills/old` links into `.agents/skills/old` → `removed: [".claude/skills/old"]`.
16. `skillLinkMessages({ linked: [".claude/skills/a"], replaced: [".claude/skills/b"], removed: [".claude/skills/c"], skipped: [".claude/skills/d"] })` →
    `info: ["linked .claude/skills/a", "relinked .claude/skills/b", "removed stale link .claude/skills/c"]`,
    `warnings: [".claude/skills/d is not a link to .agents/skills/d; left as is (move it to .agents/skills/d to share it with every agent)"]`.
17. `skillLinkMessages` of an empty report → `{ info: [], warnings: [] }`.
18. `generate(projectDir)` on a project fixture with `.agents/skills/a/SKILL.md` → `skillLinks.linked` equals
    `[".claude/skills/a"]` and `changed` contains no `.claude/` path; a project without `.agents/skills` → `skillLinks` is
    the empty report.
19. CLI: `runMetaCommand(["skills", "link"], identity)` returns `null` (known command); `runMetaCommand(["skills"], identity)`
    and `runMetaCommand(["skills", "nope"], identity)` return exit code 1 with `Unknown command: skills` /
    `Unknown command: skills nope`; `usage("gato")` contains the line `  gato skills link`.

## Mutations to kill

- Relative target computed from the wrong base (`../.agents/skills/a`, `.agents/skills/a`).
- `win32` check inverted or removed (junction with relative target, or absolute target on POSIX).
- `SKILL.md` presence check removed (a plain directory or file gets a link).
- Idempotency compares the literal `readlink` string instead of the resolved target (a `win32` rerun reports `replaced`).
- Existing correct link reported as `replaced` or recreated.
- Non-empty directory or regular file overwritten or removed (the safety rule).
- Empty directory not replaced (the upgrade path from the old layout).
- Stale-link removal reaching links that point outside `.agents/skills`, or real directories.
- Stale link kept when its skill is gone.
- Lists not sorted; a path reported with the absolute project prefix.
- `skills link` missing from known commands or usage; `skills` alone accepted.

## Non-code steps

- `postinstall`: `node .wa/bin/wa.mjs skills link && prisma generate`.
- `.gitignore`: `/.claude/skills/` (generated links). `.dockerignore`: `.agents`.
- `.claude/settings.json`: `SessionStart` hook `node "$CLAUDE_PROJECT_DIR/.wa/bin/wa.mjs" skills link` so a fresh clone
  (Claude Code on the web) gets the links even before an install.
- AGENTS.md: skills location, link step, the rules other tools must follow without the Claude hooks (phase lock, no
  comments, protected Gato files checked by `gato doctor --files` in `npm run verify`).
- Versions: `gato-cli` 0.17.0 (minor), `create-gato-app` pin; `core` next free minor.
