# ADR-28: The CLI ships as a committed bundle `.wa/bin/wa.mjs`, and GatoJS is distributed by `git clone` of a tag

**Status:** Partly superseded by [ADR-56](56-workspace-packages-replace-d29.md): the CLI is the workspace `packages/gato-cli` (a tool package on the `kitOnly` list) with no lockfile of its own, published to npm as `gato-cli` (binary `gato`). The committed bundle and distribution by tag stand.
**Date:** 2026-10-28
**Decided by:** Jakub (decisions D1 and D2 of plan 2)

## Context

A project should come from GatoJS with one command and add modules later, and GatoJS is not published to any package registry. In plan 1 the CLI was an npm workspace in a `packages/cli` directory (no longer there): the root lockfile and the `Dockerfile` (a `COPY` of its `package.json`) depended on it, so a project without the CLI would have a different lockfile and could not build its Docker image (plan 2, D1).

## Decision

- The CLI source is a self-contained package with its own build. esbuild (`packages/gato-cli/bundle.mjs`) builds one file `.wa/bin/wa.mjs` from `packages/gato-cli/src/bin.ts`. The bundle is committed and belongs to the `core` module (`kit/modules/core.json`). The same file runs in GatoJS and in a project as the script `wa` (`"wa": "node .wa/bin/wa.mjs"` in `package.json`), so a project does not build the CLI and needs none of its `node_modules`.
- The CLI sources are on the `kitOnly` list in `kit/kit.json`, so they reach neither a project nor the Docker image.
- GatoJS is fetched with `git clone --depth 1 --branch v<version>` ([ADR-46](46-the-kit-is-released-by-a-v-version-tag-and-a-project-fetches-it-only-in-its-own-version.md)). A new project is created from the clone: `node <clone>/.wa/bin/wa.mjs create <name>`, and the default GatoJS source for `create` is the root of the clone the bundle was run from. In a project `wa add` and `wa list` clone the tag of the version recorded in `.wa/kit.json` (`packages/gato-cli/src/kit/source.ts`).
- The command is called `wa create`; `create-gato-app` is the name of the one-liner and of the npm package ([ADR-56](56-workspace-packages-replace-d29.md)).

## Rejected alternatives

- Publishing the CLI to the npm registry or GitHub Packages (plan 2, D2: the only requirement should be a signed-in `git` or `gh`). Since then the CLI is published as `gato-cli` ([ADR-56](56-workspace-packages-replace-d29.md)); the project bundle still runs offline.
- The CLI as an app workspace, as in plan 1 (reason in the context).
- A separate `create-wa-app` program (design doc §5; a deviation recorded in plan 2, D2).

## Consequences

- After each change in `packages/gato-cli/src`, rebuild the bundle (`npm run build -w gato-cli`; see `packages/gato-cli/package.json`) and commit it with the change (`kit/CLAUDE.md`, "Bundel CLI").
- Without a tag `v<version>` on GitHub the one-liner and the default `wa add` source do not work; `wa list` then shows only installed modules ([ADR-46](46-the-kit-is-released-by-a-v-version-tag-and-a-project-fetches-it-only-in-its-own-version.md)). Cloning an annotated tag with `--depth 1` prints a git warning and a detached-HEAD message; that is not an error.
- `npm run verify` of a project does not test the CLI: CLI tests live in `packages/gato-cli` and run only in the GatoJS repository.
- CLI `dependencies` (`zod`, and since 2026-11-03 `@inquirer/checkbox` with Jakub's consent) go into the bundle and enlarge it. A new dependency needs Jakub's consent. CommonJS dependencies call `require`, so `bundle.mjs` prepends `createRequire(import.meta.url)` to the bundle. Without it the ESM bundle fails at start with `Dynamic require of "stream" is not supported`, and unit tests do not see it because they do not run the bundle.

## Enforcement

- Bundle freshness: the `cli` job in `.github/workflows/kit.yml`. The "Verify CLI" step rebuilds the bundle, and the next step "Kit state and generated files are up to date" runs `git diff --exit-code` on the whole tree, so a stale bundle stops the job there.
- The bundle has an owner, `core`: the ownership test ([ADR-38](38-file-and-dependency-ownership-lives-in-module-manifests-and-a-test-checks-it.md)).
- Distribution by tag: convention only ([ADR-46](46-the-kit-is-released-by-a-v-version-tag-and-a-project-fetches-it-only-in-its-own-version.md)).

## Sources

- [Plan 2](../plans/2026-10-27-wa-kit-plan-2-cli.md), decisions D1 and D2; commit `cdeb794`; `kit/CLAUDE.md`, "Bundel CLI".
