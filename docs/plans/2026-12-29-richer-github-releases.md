# Informative GitHub Releases: plan

Source request: the owner, 2026-12-29. The GitHub Release of each GatoJS version holds only the line that semantic-release writes from the squash commit title, sometimes with a false "closes". Make the body informative, after every release and for the releases from v0.150.0 on. Base: `main` at `186f85c78` (v0.160.0). Task mode: strict (`npm run task:mode`).

Status: accepted (owner approved the change and the backfill).

## Verified current state

| # | Claim | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | semantic-release writes the body | Confirmed | `.github/workflows/release.yml` step "Release" runs `npm run release --prefix gato/release`; `gato/release/release.config.mjs` uses `@semantic-release/release-notes-generator` with the `conventionalcommits` preset and `@semantic-release/github` |
| 2 | "closes #719" in v0.160.0 is false | Confirmed | The squash commit of #721 has `after #719` in its body. The preset's parser takes every `#<n>` of the commit as a reference, and its template prints every reference after `, closes`, whatever the keyword. `gh pr view 721 --json closingIssuesReferences` is `[]` |
| 3 | Each PR has a release-note section that "Breaking change note" requires | Not true | `gato/release/breaking-note.mjs` only checks that a breaking PR adds an entry to `gato/breaking-changes.json`. PR bodies of #704–#723 have no release-note heading; the summary is the first paragraph or a `## What` / `## What and why` section. Some have `**After the update**` (#706, #708) or `**For existing projects**` (#707) |
| 4 | Module versions are files | Confirmed | `gato/modules/<name>.json` with `version` and an optional `requiresCore` (`mcp.json`: `">=0.110.1"`); tools in `packages/gato-cli/package.json`, `packages/create-gato-app/package.json` |
| 5 | The docs release notes have an anchor per version | Confirmed | https://docs.gatojs.com/release-notes has `<h2 id="gatojs-0-160-0-workflow-transitions-from-a-seed-script">`: `gatojs-` + version with dashes + `-` + slug of the docs title. The slug is known only from the page; the docs entry often lands after the release |
| 6 | The release job can run TypeScript without the root install | Yes | The job installs only `gato/release`. `.nvmrc` is `22`, and Node ≥ 22.18 strips types by default (checked on 22.23.2). Plain `node` does not rewrite import extensions, and `tsconfig.json` forbids `.ts` in import paths |
| 7 | `scripts/gato/` is shipped | No | No file of `scripts/gato/` is in `.gato/state.json` or a module manifest: repository tooling, no module version bump |

## Decisions

1. **One pure module, one thin CLI.** `scripts/gato/release-body.ts` (pure, only types and string work) and `scripts/gato/release-body-cli.ts` (reads git, `gh`, the docs page; writes files or calls `gh release edit`). The CLI loads the pure module with a dynamic `import()` of a URL, so plain `node` in the release job runs both files.
2. **The false "closes" is fixed in the body, not in the generator.** The script removes every `, closes …` of the semantic-release section and adds back only the issues GitHub lists in the PR's `closingIssuesReferences` (real closing keywords, issues only).
3. **Idempotent.** The generated part starts at the line `<!-- gato:release-body -->`. Everything from that line on is replaced on each run; the closes are removed and added again. Running the script on its own output gives the same body.
4. **Description of a PR**, first match wins: a section headed `Release note` / `Release notes`; a section headed `Summary`, `What`, `What changed` or `What and why`; the text before the first heading; else none (the heading alone). A heading is an ATX heading (`#`–`######`) or a line that is entirely bold (`**After the update**`, with an optional `:`).
5. **"Check after the update"**: a section headed `Check after the update`, `After the update` or `For existing projects`.
6. **Untrusted PR text.** HTML comments are removed (an unclosed `<!--` drops the rest), the `🤖 Generated with` line is dropped, code fences and tables are skipped, `@name` is put in backticks so nobody gets a notification, and the text goes to the CLI through `gh` JSON and to `gh release edit` through a file, never through a shell.
7. **Public text.** A description or a check section that contains `security audit`, `audit finding` or a term from an optional private list (`--deny-file`, one term per line, never committed) is not copied: the PR gets only its heading, and the CLI reports the PR number.
8. **Caps.** A description at most 600 characters, a check section at most 1,500, the whole body at most 60,000 (GitHub allows 125,000).
9. **Release job.** A step after "Released version", only when a version was released, with `continue-on-error: true`: a failed body must not stop the image publish.

## Signatures

```ts
export type PullRequest = { number: number; title: string; body: string; closingIssues: number[] };
export type ModuleVersion = { version: string; requiresCore?: string };
export type ReleaseInput = {
  repository: string;
  version: string;
  currentBody: string;
  pulls: PullRequest[];
  modulesBefore: Record<string, ModuleVersion>;
  modulesAfter: Record<string, ModuleVersion>;
  packagesBefore: Record<string, string>;
  packagesAfter: Record<string, string>;
  docsAnchor: string | null;
  deniedTerms: string[];
};
export type ReleaseBody = { body: string; fellBackToTitle: number[] };

export const GENERATED_MARKER = "<!-- gato:release-body -->";
export function renderReleaseBody(input: ReleaseInput): ReleaseBody;
export function pullDescription(body: string): string | null;
export function checkAfterUpdate(body: string): string | null;
export function moduleVersionLines(before: Record<string, ModuleVersion>, after: Record<string, ModuleVersion>): string[];
export function packageVersionLines(before: Record<string, string>, after: Record<string, string>): string[];
export function findDocsAnchor(html: string, version: string): string | null;
export function pullNumbersFromSubjects(subjects: string[]): number[];
```

## Output format

```
<semantic-release section, trimmed, closes fixed>

<!-- gato:release-body -->

### <PR title without the type prefix, first letter upper case> (#<n>)

<description>

### Module versions

- <module> <version>[ (requires core <range>)]
- <package> <version>

### Check after the update

<text; with more than one PR that has one: "#### <title> (#<n>)" before each>

### Links

- Pull request: [#<n>](https://github.com/<repository>/pull/<n>)
- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes[#<encodeURIComponent(anchor)>])
```

Empty parts are left out with their heading. Parts are separated by one blank line; the body ends with one `\n`.

## Behaviors

`R` = `"webamigos/gatojs"`. `SEM` =

```
## [0.159.3](https://github.com/webamigos/gatojs/compare/v0.159.2...v0.159.3) (2026-12-29)

### Bug Fixes

* end connected apps when sessions end ([#722](https://github.com/webamigos/gatojs/issues/722)) ([9c22d72](https://github.com/webamigos/gatojs/commit/9c22d724194ad03d838534a96d2a29cdbb36babe))
```

1. `renderReleaseBody` with `currentBody: SEM + "\n"`, version `0.159.3`, one PR `{ number: 722, title: "fix: end connected apps when sessions end", body: "## What\n\nTwo behaviour fixes.\n\n## Versions\n\n- core 0.110.1", closingIssues: [] }`, modules before `{ core: { version: "0.110.0" }, mcp: { version: "0.2.0", requiresCore: ">=0.110.0" }, jobs: { version: "0.5.0" } }`, after `{ core: { version: "0.110.1" }, mcp: { version: "0.2.1", requiresCore: ">=0.110.1" }, jobs: { version: "0.5.0" } }`, packages unchanged, `docsAnchor: "gatojs-0-159-3-ai-app-connections"`, no denied terms → `body` is exactly:

   ```
   SEM

   <!-- gato:release-body -->

   ### End connected apps when sessions end (#722)

   Two behaviour fixes.

   ### Module versions

   - core 0.110.1
   - mcp 0.2.1 (requires core ≥ 0.110.1)

   ### Links

   - Pull request: [#722](https://github.com/webamigos/gatojs/pull/722)
   - Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes#gatojs-0-159-3-ai-app-connections)
   ```

   (with a final `\n`) and `fellBackToTitle: []`.
2. Idempotence: `renderReleaseBody({ ...input, currentBody: result.body })` returns the same `body` (Behavior 1 input, and as a property over random PR bodies, titles and current bodies).
3. False closes: semantic line `* **workflows:** run a transition ([#721](https://github.com/webamigos/gatojs/issues/721)) ([0831b11](https://github.com/webamigos/gatojs/commit/0831b11)), closes [#719](https://github.com/webamigos/gatojs/issues/719)` with PR 721 `closingIssues: []` → the line ends at `(https://github.com/webamigos/gatojs/commit/0831b11))`; no `closes` anywhere in the body.
4. Several references: `, closes [#1](u1) [#2](u2)` is removed whole; a plain `, closes #3 #4` too.
5. Real closes: the same line with PR 721 `closingIssues: [700]` → the line ends with `(https://github.com/webamigos/gatojs/commit/0831b11)), closes [#700](https://github.com/webamigos/gatojs/issues/700)`; with `[700, 701]` → `, closes [#700](…/issues/700) [#701](…/issues/701)`.
6. Release-note section wins: body `"Intro.\n\n## Release note\n\nPeople can archive records.\n\n## What\n\nOther."` → `pullDescription` = `"People can archive records."`. Headings `### Release notes`, `**Release note**` and `**Release note:**` work the same.
7. Summary section: `"## Plan\n\nx\n\n## What and why\n\nRecords can be archived.\n\n## Gates\n\nok"` → `"Records can be archived."`; same for `Summary`, `What`, `What changed`.
8. Preamble: `"Records can now be archived.\n\nA second paragraph.\n\n**How it was verified**\n\n- tests"` → `"Records can now be archived.\n\nA second paragraph."`.
9. Nothing usable: `""`, `"## Gates\n\nok"`, `"<!-- only a comment -->"` → `null`; the PR in `renderReleaseBody` gets its heading and no description line.
10. Skipped blocks: a fenced code block (```` ``` ````…```` ``` ````) and a table block (lines starting with `|`) inside the chosen section are not in the description: `"Intro.\n\n| a | b |\n| - | - |\n\nAfter."` → `"Intro.\n\nAfter."`.
11. HTML comments: `"Visible <!-- hidden --> text."` → `"Visible  text."`; `"Shown.\n\n<!-- open\n\nnever shown"` → `"Shown."`; a multi-line comment between two paragraphs leaves both paragraphs.
12. Generated line: `"Text.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)"` → `"Text."`.
13. Mentions: `"Thanks @octocat and (@team-x), mail a@b.co, keep `@types/node`."` → `"Thanks `@octocat` and (`@team-x`), mail a@b.co, keep `@types/node`."`.
14. Caps: one paragraph of 700 characters made of sentences `"Aaaa…. "` → cut after the last `. ` that keeps it ≤ 600, ending with `.`; a 700-character paragraph without a sentence end → cut at the last space before 600, plus `…` (≤ 601 characters). Blocks after a block that does not fit are dropped: paragraphs of 300, 250, 100 characters → the first two (`300 + 2 + 250 = 552`), not the third (`655 > 600`).
15. `checkAfterUpdate`: `"**After the update**\n\nRun `npx prisma migrate dev`.\n\n**How it was verified**\n\nx"` → `"Run `npx prisma migrate dev`."`; headings `## Check after the update`, `**For existing projects**` work too; no such section → `null`. Cap 1,500 by the rule of Behavior 14.
16. Check section in the body: one PR → `### Check after the update\n\n<text>`; two PRs with one each → each preceded by `#### <title> (#<n>)`; it sits after "Module versions" and before "Links".
17. Public text: description `"Fixes from the security audit."` (any case) → the PR has only its heading, no check section, `fellBackToTitle: [<n>]`; `"An Audit Finding."` the same; with `deniedTerms: ["acme"]`, `"Built for ACME Corp."` the same; `"The audit log shows it."` → copied.
18. `moduleVersionLines`: Behavior 1 data → `["core 0.110.1", "mcp 0.2.1 (requires core ≥ 0.110.1)"]`; a new module `{ legal: { version: "0.1.0" } }` absent before → `"legal 0.1.0"`; a removed module → nothing; `requiresCore: "^0.110.0"` → `"(requires core ^0.110.0)"`; order: `core` first, then by name (`api-keys` before `mcp`); unchanged versions → `[]`.
19. `packageVersionLines`: `{ "gato-cli": "0.50.0", "create-gato-app": "0.6.31" }` → `{ "gato-cli": "0.51.0", "create-gato-app": "0.6.31" }` → `["gato-cli 0.51.0"]`; both changed → `["create-gato-app 0.6.32", "gato-cli 0.51.0"]`. In the body they follow the module lines in the same list.
20. `findDocsAnchor`: html with `<h2 id="gatojs-0-160-0-workflow-transitions">` and `<h2 id="gatojs-0-159-3-ai-apps">` → `"gatojs-0-159-3-ai-apps"` for `0.159.3`; `"gatojs-0-16-0-x"` is not found for `0.160.0` and `"gatojs-0-160-0-x"` not for `0.16.0`; none → `null`. Anchor `gatojs-0-159-4-the-project’s-env` → link `https://docs.gatojs.com/release-notes#gatojs-0-159-4-the-project%E2%80%99s-env`. `docsAnchor: null` → `https://docs.gatojs.com/release-notes`.
21. `pullNumbersFromSubjects(["chore(release): 0.160.0 [skip ci]", "feat(workflows): x (#721)", "fix: y (#719)", "docs: no pr", "fix: z (#719)"])` → `[719, 721]` (unique, ascending; only a trailing `(#n)`).
22. No PRs: `pulls: []`, no module change → body is `SEM\n\n<!-- gato:release-body -->\n\n### Links\n\n- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes)\n`.
23. Marker cannot be forged: a PR body `"Text.\n\n<!-- gato:release-body -->\n\nmore"` → description `"Text.\n\nmore"`; rendering twice still gives one marker.
24. Total cap: a `currentBody` of 70,000 characters → `body.length` ≤ 60,000.
25. Title: `"feat(core)!: archive records"` → heading `### Archive records (#n)`; a title without a type `"Archive records"` stays.

## Mutations to kill

- dropping the removal of `, closes …` (Behavior 3) or removing only the first reference (4);
- adding back closes from the PR body text instead of `closingIssues` (3, 5);
- `<=` → `<` or `600` → another number in the caps (14);
- dropping HTML comment removal or the unclosed-comment rule (11, 23);
- the description order: release note → summary → preamble (6, 7, 8);
- the public text check skipping the check section or the denied list (17);
- `!==` → `===` in the version comparison, `core` not first (18, 19);
- the version anchor without the trailing `-` or quote boundary (20);
- the marker split (2, 23).

## Gates

`npm run task:guard`, `gato-code-review`, `npm run test:mutation:task -- scripts/gato/release-body.ts`, `npm run verify`. The backfill runs only after the PR's tests pass, with a dry run to `/tmp/release-bodies/` first.
