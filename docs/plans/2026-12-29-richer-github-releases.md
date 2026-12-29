# GitHub Releases without false "closes", with module versions: plan

Source request: the owner, 2026-12-29. The GitHub Release of each GatoJS version is the semantic-release list (one bullet per change: scope, title, PR link, commit link). Keep that list as it is: it stays short and handles releases with many bullets after 1.0. Fix two things, after every release and for the releases from v0.150.0 on:

1. a false `closes #N` that the generator takes from any `#N` in the squash commit body;
2. one short line with the module versions that changed, and a link to the docs release notes.

Base: `main` at `186f85c78` (v0.160.0). Task mode: strict (`npm run task:mode`).

Status: accepted. A first, longer version of this plan (PR descriptions and "Check after the update" in the body) was dropped by the owner: release bodies must not be verbose.

## Verified current state

| # | Claim | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | semantic-release writes the body | Confirmed | `.github/workflows/release.yml` step "Release" runs `npm run release --prefix gato/release`; `gato/release/release.config.mjs` uses `@semantic-release/release-notes-generator` 14.1.1 with the `conventionalcommits` preset 9.3.1 and `@semantic-release/github` |
| 2 | "closes #719" in v0.160.0 is false | Confirmed | The squash commit of #721 has `after #719` in its body. `conventional-commits-parser` 6.4.0 takes every `#<n>` as a reference, with `action: null` when no keyword (`close(s/d)`, `fix(es/ed)`, `resolve(s/d)`) precedes it (`CommitParser.js` `parseReferences`). The preset's template prints every reference after `, closes` (`templates.js`). `gh pr view 721 --json closingIssuesReferences` is `[]` |
| 3 | The source can be fixed | Yes | `load-changelog-config.js` of the generator spreads the plugin's `writerOpts` over the preset's writer options, so `writerOpts.transform` replaces the preset's `transform`. `createPreset()` of the preset is synchronous and exposes `writer.transform` |
| 4 | Module versions are files | Confirmed | `gato/modules/<name>.json` with `version` and an optional `requiresCore` (`mcp.json`: `">=0.110.1"`); tools in `packages/gato-cli/package.json`, `packages/create-gato-app/package.json` |
| 5 | The release job can run TypeScript without the root install | Yes | The job installs only `gato/release`. `.nvmrc` is `22`, and Node ≥ 22.18 strips types by default (checked on 22.23.2). Plain `node` does not rewrite import extensions, and `tsconfig.json` forbids `.ts` in import paths |
| 6 | `scripts/gato/` is shipped | No | No file of `scripts/gato/` or `gato/release/` is in `.gato/state.json` or a module manifest: repository tooling, no module version bump |

## Decisions

1. **The source fix.** `gato/release/closing-references.mjs` exports `onlyClosingReferences(transform)`: it wraps the preset's `transform` and keeps only references with an action (a closing keyword). `release.config.mjs` passes it as `writerOpts.transform` of the release-notes generator. New releases then have no false `closes`.
2. **The body script** handles what the generator cannot know, and the backfill. `scripts/gato/release-body.ts` (pure) and `scripts/gato/release-body-cli.ts` (git, `gh`; writes files or calls `gh release edit` with `--notes-file`). The pure part:
   - removes every `, closes …` of the semantic-release list and adds back only the issues GitHub lists in the PR's `closingIssuesReferences` (a keyword before a PR number is not a closed issue);
   - appends `Modules: …` (changed modules and tool packages) and `Release notes: https://docs.gatojs.com/release-notes`.
   No PR text is copied into the body.
3. **Idempotent.** The generated part starts at the line `<!-- gato:release-body -->`; everything from it on is replaced on each run, and the closes are removed and added again. Running the script on its own output gives the same body. The backfill may run twice.
4. **Release job.** A step after "Released version", only when a version was released, with `continue-on-error: true`: a failed body must not stop the image publish. The CLI loads the pure module with a dynamic `import()` of a URL, so plain `node` runs both files.

## Signatures

```ts
// scripts/gato/release-body.ts
export type PullRequest = { number: number; closingIssues: number[] };
export type ModuleVersion = { version: string; requiresCore?: string };
export type ReleaseInput = {
  repository: string;
  currentBody: string;
  pulls: PullRequest[];
  modulesBefore: Record<string, ModuleVersion>;
  modulesAfter: Record<string, ModuleVersion>;
  packagesBefore: Record<string, string>;
  packagesAfter: Record<string, string>;
};
export const GENERATED_MARKER = "<!-- gato:release-body -->";
export const RELEASE_NOTES_URL = "https://docs.gatojs.com/release-notes";
export function renderReleaseBody(input: ReleaseInput): string;
export function moduleVersionLines(before: Record<string, ModuleVersion>, after: Record<string, ModuleVersion>): string[];
export function packageVersionLines(before: Record<string, string>, after: Record<string, string>): string[];
export function pullNumbersFromSubjects(subjects: string[]): number[];
```

```js
// gato/release/closing-references.mjs
export function onlyClosingReferences(transform) // returns (commit, context) => result of transform with references filtered
```

## Output format

```
<semantic-release list, trimmed, closes fixed>

<!-- gato:release-body -->

Modules: <item>, <item>, …

Release notes: https://docs.gatojs.com/release-notes
```

An item is `<module> <version>[ (requires core <range>)]` or `<package> <version>`. The `Modules:` line is left out when nothing changed. The body ends with one `\n`.

## Behaviors

`R` = `"webamigos/gatojs"`. `SEM` =

```
## [0.159.3](https://github.com/webamigos/gatojs/compare/v0.159.2...v0.159.3) (2026-12-29)

### Bug Fixes

* end connected apps when sessions end ([#722](https://github.com/webamigos/gatojs/issues/722)) ([9c22d72](https://github.com/webamigos/gatojs/commit/9c22d724194ad03d838534a96d2a29cdbb36babe))
```

1. `renderReleaseBody` with `currentBody: SEM + "\n"`, `pulls: [{ number: 722, closingIssues: [] }]`, modules before `{ core: { version: "0.110.0" }, mcp: { version: "0.2.0", requiresCore: ">=0.110.0" }, jobs: { version: "0.5.0" } }`, after `{ core: { version: "0.110.1" }, mcp: { version: "0.2.1", requiresCore: ">=0.110.1" }, jobs: { version: "0.5.0" } }`, packages `{ "gato-cli": "0.50.0", "create-gato-app": "0.6.31" }` → `{ "gato-cli": "0.51.0", "create-gato-app": "0.6.31" }` → exactly
   `SEM + "\n\n<!-- gato:release-body -->\n\nModules: core 0.110.1, mcp 0.2.1 (requires core ≥ 0.110.1), gato-cli 0.51.0\n\nRelease notes: https://docs.gatojs.com/release-notes\n"`.
2. Idempotence: `renderReleaseBody({ ...input, currentBody: output })` returns `output` (Behavior 1 input, and as a property over random current bodies, closes lists and `closingIssues`).
3. False closes: semantic line `* **workflows:** run a transition ([#721](https://github.com/webamigos/gatojs/issues/721)) ([0831b11](https://github.com/webamigos/gatojs/commit/0831b11)), closes [#719](https://github.com/webamigos/gatojs/issues/719)` with `pulls: [{ number: 721, closingIssues: [] }]` → the line ends at `(https://github.com/webamigos/gatojs/commit/0831b11))`; no `closes` anywhere in the body.
4. Several references: `, closes [#1](u1) [#2](u2)` is removed whole; a plain `, closes #3 #4` too; on every line, not only the first.
5. Real closes: the same line with `closingIssues: [700]` → the line ends with `(https://github.com/webamigos/gatojs/commit/0831b11)), closes [#700](https://github.com/webamigos/gatojs/issues/700)`; with `[700, 701]` → `, closes [#700](https://github.com/webamigos/gatojs/issues/700) [#701](https://github.com/webamigos/gatojs/issues/701)`. They go on the line that links `[#721](`; a PR without a line in the list adds nothing. Closed issues are listed in ascending order: `[10, 9]` → `, closes [#9](https://github.com/webamigos/gatojs/issues/9) [#10](https://github.com/webamigos/gatojs/issues/10)`.
6. No change: `pulls: []`, no module or package change → `SEM + "\n\n<!-- gato:release-body -->\n\nRelease notes: https://docs.gatojs.com/release-notes\n"`.
7. Marker: a `currentBody` that already has the marker and old lines after it (`SEM + "\n\n<!-- gato:release-body -->\n\nModules: core 0.1.0\n"`) → the old part is replaced, the output has exactly one marker line.
8. `moduleVersionLines`: Behavior 1 data → `["core 0.110.1", "mcp 0.2.1 (requires core ≥ 0.110.1)"]`; a new module `{ legal: { version: "0.1.0" } }` absent before → `"legal 0.1.0"`; a removed module → nothing; `requiresCore: "^0.110.0"` → `"(requires core ^0.110.0)"`, `">= 0.110.0"` → `"(requires core ≥ 0.110.0)"`; order: `core` first, then by name (`api-keys` before `mcp`); unchanged versions → `[]`.
9. `packageVersionLines`: `{ "gato-cli": "0.50.0", "create-gato-app": "0.6.31" }` → `{ "gato-cli": "0.51.0", "create-gato-app": "0.6.31" }` → `["gato-cli 0.51.0"]`; both changed → `["create-gato-app 0.6.32", "gato-cli 0.51.0"]`; unchanged → `[]`. In the body they follow the module items on the same line.
10. `pullNumbersFromSubjects(["chore(release): 0.160.0 [skip ci]", "feat(workflows): x (#721)", "fix: y (#719)", "docs: no pr", "fix: z (#719)", "fix: (#5) not at the end"])` → `[719, 721]` (unique, ascending; only a trailing `(#n)`, spaces after it allowed, any other text after it not).
11. Trailing space: a `currentBody` of `SEM + "\n\n\n"` gives the same output as `SEM + "\n"`. `SEM` without a trailing newline gives the same output too; an empty `currentBody` gives a body that starts with the marker line: `"<!-- gato:release-body -->\n\nModules: core 0.110.1, mcp 0.2.1 (requires core ≥ 0.110.1), gato-cli 0.51.0\n\nRelease notes: https://docs.gatojs.com/release-notes\n"` (Behavior 1 modules and packages).
12. `onlyClosingReferences(transform)`: with a `transform` that returns `{ subject: "x", references: [{ action: null, issue: "719" }, { action: "Closes", issue: "700" }] }` → the result has `references: [{ action: "Closes", issue: "700" }]` and the other fields unchanged; a `transform` that returns `undefined` (a hidden commit) → `undefined`; the wrapper passes `commit` and `context` to `transform` unchanged.
13. `release.config.mjs`: the release-notes generator's `writerOpts.transform` is a function; given a parsed commit `{ type: "feat", scope: "workflows", subject: "run a transition (#721)", hash: "0831b117ccdf", notes: [], references: [{ action: null, owner: null, repository: null, issue: "719", raw: "#719", prefix: "#" }] }` and the context `{ host: "https://github.com", owner: "webamigos", repository: "gatojs" }`, it returns an object whose `references` is `[]`; with `action: "Closes"` the reference stays.

## Mutations to kill

- dropping the removal of `, closes …` (3) or removing only the first reference or line (4);
- adding back closes for a PR other than the one the line links (5);
- the marker split, or a second marker (2, 7);
- `!==` → `===` in the version comparison, `core` not first, `>=` not turned into `≥` (8, 9);
- dropping the `Modules:` line condition (6);
- the trailing `(#n)` anchor in `pullNumbersFromSubjects` (10);
- `action` filter → keep all, or keep none (12, 13).

## Gates

`npm run task:guard`, `gato-code-review`, `npm run test:mutation:task -- scripts/gato/release-body.ts`, `npm test --prefix gato/release`, `npm run verify`. The backfill runs only after the PR's tests pass, with a dry run to `/tmp/release-bodies/` first.

## Addendum: a link to the version's own entry

The release notes page gives every version a stable anchor `gatojs-<major>-<minor>-<patch>` (`<a id="gatojs-0-159-0"></a>` above the entry, gatojs-docs PR #96). The heading anchor Mintlify builds from the full title is unknown when the release is cut; the version anchor is not. The body links to it.

### Signatures

```ts
export type ReleaseInput = { version: string; /* the fields above */ };
export const RELEASE_NOTES_URL = "https://docs.gatojs.com/release-notes";
export function releaseNotesUrl(version: string): string;
```

`version` is the released version without the `v` of the tag (`"0.159.3"`). The CLI passes the tag without its leading `v`.

### Behaviors

14. `releaseNotesUrl("0.159.0")` → `"https://docs.gatojs.com/release-notes#gatojs-0-159-0"`; `"1.0.0"` → `"https://docs.gatojs.com/release-notes#gatojs-1-0-0"`; `"0.132.10"` → `"https://docs.gatojs.com/release-notes#gatojs-0-132-10"`. Property: for any non-negative integers `a`, `b`, `c`, `releaseNotesUrl(`${a}.${b}.${c}`)` is `"https://docs.gatojs.com/release-notes#gatojs-" + a + "-" + b + "-" + c`.
15. Anything else throws an `Error` whose message contains the given value: `"v0.159.0"`, `"0.159"`, `"0.159.0.1"`, `""`, `"0.159.0-rc.1"`, `" 0.159.0"`, `"0.159.0 "`, `"0.159.x"`.
16. `renderReleaseBody` with Behavior 1 input and `version: "0.159.3"` → exactly
    `SEM + "\n\n<!-- gato:release-body -->\n\nModules: core 0.110.1, mcp 0.2.1 (requires core ≥ 0.110.1), gato-cli 0.51.0\n\nRelease notes: https://docs.gatojs.com/release-notes#gatojs-0-159-3\n"`.
    Every body literal of Behaviors 1, 6 and 11 ends with `Release notes: https://docs.gatojs.com/release-notes#gatojs-0-159-3\n` for `version: "0.159.3"`; `version: "0.160.0"` gives `…#gatojs-0-160-0\n`.
17. Refresh of an old body: a `currentBody` of `SEM + "\n\n<!-- gato:release-body -->\n\nRelease notes: https://docs.gatojs.com/release-notes\n"` with `version: "0.159.3"` and no module or package change → `SEM + "\n\n<!-- gato:release-body -->\n\nRelease notes: https://docs.gatojs.com/release-notes#gatojs-0-159-3\n"`: one marker line, one `Release notes:` line. Idempotence (Behavior 2) still holds.
18. `renderReleaseBody` with an invalid `version` (`"v0.159.3"`) throws.

### Mutations to kill

- the `-` separator or the `gatojs-` prefix of the anchor (14);
- the `^`/`$` anchors or a digit class of the version pattern, or dropping the throw (15, 18);
- the body still using the bare `RELEASE_NOTES_URL` (16, 17).
