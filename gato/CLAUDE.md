# gato/CLAUDE.md

`gato/` is this repository's directory (GatoJS-only files); `.gato/` is a project's directory (state and bundle). Rules for GatoJS-only files (`gato/`, the tool packages `packages/gato-cli` and `packages/create-gato-app`). They don't ship to projects (`.dockerignore`, own workflow).

## GatoJS gate

- `npm run verify --prefix packages/gato-cli` (lint → typecheck → tests → bundle build); in CI the `cli` job in `.github/workflows/gatojs.yml`.
- Install: `npm ci` at the root (the CLI is a workspace, one shared `package-lock.json`); new CLI dependencies:
  `npx -y npm@11.21.1 install <package> --workspace gato-cli`.
- CLI mutations: `npm run test:mutation:task --prefix packages/gato-cli -- <files>` and `npm run test:mutation:gate --prefix packages/gato-cli`;
  a human adds entries to `packages/gato-cli/mutation-gate.json`.

## CLI bundle

- After every change in `packages/gato-cli/src`, run `npm run build --prefix packages/gato-cli` and commit `.gato/bin/gato.mjs` with the change.
- A project runs the CLI as `npx gato <command>` after `npm install`, and without `node_modules` as `node .gato/bin/gato.mjs <command>`; no build.
- In this repository `npm install`/`npm ci` runs `prepare` (`link-workspace-bin.mjs`; npm 10 also with `--ignore-scripts`): it writes `dist/gato.mjs`
  as a redirect to the committed bundle, so `npx gato` works; after `npm run build`, `dist` holds the real npm build until the next install.
- CI checks `git diff --exit-code -- .gato/bin/gato.mjs`: a stale bundle stops the job.
- The same build creates `packages/gato-cli/dist/gato.mjs` (npm package `gato-cli`, command `gato`; we don't commit it). The bundles differ
  only in `create` (the GatoJS source and the `gato-cli` entry in `devDependencies`); the version from `packages/gato-cli/package.json` is built into both. The `cli-package` job in `gatojs.yml` packs the CLI
  (`npm pack`) and runs `gato` from the tarball. Publishing: `packages/gato-cli/README.md` ("Publishing").

## create-gato-app

- Gate: `npm run verify --prefix packages/create-gato-app` (lint → typecheck → tests → `dist/` build); in CI the
  `create-gato-app` job in `.github/workflows/packages.yml`. Mutations: `npm run test:mutation:task --prefix packages/create-gato-app -- <files>`.
- `create-gato-app` depends on `gato-cli` at an exact version (no range) and runs its `dist/gato.mjs create`;
  the pin must equal `version` in `packages/gato-cli/package.json` (test `package.test.ts` and CI). You bump `gato-cli` →
  bump the pin in the same PR. A library export `createProject` from `gato-cli` may later replace running the bin.
- Smoke test on packed tarballs (never from the registry): `SMOKE_INSTALL=1 bash packages/create-gato-app/scripts/smoke-pack.sh "$PWD"`;
  in CI the `smoke` job in `packages.yml`. `npm pack --pack-destination` doesn't create the directory: create it first.

## Publishing to npm (`gato-cli`, `create-gato-app`)

- The `.github/workflows/publish-packages.yml` workflow publishes on a tag a human sets: `gato-cli@<x.y.z>` or
  `create-gato-app@<x.y.z>`, through npm trusted publishing (OIDC, no `NPM_TOKEN` secret) with `--provenance`. The tag must
  point to a commit on `main` where the package's `version` equals the tag's version.
- The workflow publishes with `npm stage publish` (staged), because the package's trusted publisher has the "npm stage publish"
  permission; a plain `npm publish` with OIDC ends in 403 "OIDC permission denied for this action".
- The tag must not point to a release commit `chore(release): … [skip ci]`: GitHub then doesn't run the workflow. Point it to
  the merge commit of the PR with the package version (`git tag gato-cli@<v> <sha> && git push origin gato-cli@<v>`).
- **Order:** when both change, `gato-cli` first (tag, publish, approval on npmjs.com), only then
  `create-gato-app`. The workflow refuses to publish `create-gato-app` until the pinned `gato-cli` version is available
  in the registry.
- **A GatoJS release waits for both packages** ([ADR-119](../docs/adrs/119-a-gatojs-release-waits-until-its-packages-are-on-npm.md)):
  merge → tags → approvals on npmjs.com → GatoJS releases by itself. Until npm has the `gato-cli`
  and `create-gato-app` versions of `main`, `release.yml` releases nothing, urgent fixes included; the "Release held" warning
  in the run names the missing tags. It checks again every 15 minutes, and right after "Run workflow". Way out of the hold:
  approve the package or revert its version change.
- **Staged publishing** (the npm account of the package owner): a publish waits for approval on npmjs.com, and until then the registry
  serves only a `0.0.0-stage` placeholder. Release runbook:
  1. Tag push → the `publish` job publishes the version (staged).
  2. The package owner approves it on npmjs.com: profile menu → "Staged Packages"
     (`https://www.npmjs.com/settings/<login>/staged-packages`) → version → "Approve". Or in a terminal with npm 11:
     `npx --yes npm@11 stage approve <staged-id>` (the id is in the `publish` job log: "staged with id …"). A version approved
     in the browser leaves the list, so `stage approve` then returns 404.
     Right after publishing, npm checks the package automatically (yellow "Validating" box, the "Approve" button
     disabled); approval is possible only after a few minutes.
  3. The `confirm` job waits up to 10 minutes until `npm view <package>@<v> version` returns `<v>` and `dist-tags.latest` points to `<v>`.
     After a longer time: "Re-run failed jobs" or a manual "Run workflow" with the `tag` field (e.g. `gato-cli@0.2.0`).
  - Publishing through trusted publishing is staged (checked with `gato-cli` 0.2.2 and `create-gato-app` 0.1.1,
    2026-11-23). When the approval comes after 10 minutes, the `confirm` job fails: run "Run workflow" by hand
    with the `tag` field.
  - The `0.0.0-stage` placeholder stays in the version list; `latest` moves to the first real release.
- **One-time setup on npmjs.com** (the package owner, for `gato-cli` and for `create-gato-app`):
  1. npmjs.com → sign in → avatar → "Packages" → package → "Settings".
  2. Section "Trusted Publisher" → "GitHub Actions": Organization or user `webamigos`, Repository `gatojs`,
     Workflow filename `publish-packages.yml`, Environment empty → save ("Set up connection").
  3. After the first successful publish from CI: in "Publishing access" choose "Require two-factor authentication and disallow
     tokens", so publishing works only from the workflow or with 2FA.
  4. A second owner of both names (the package owner's decision), so approval doesn't depend on one account:
     `npm owner add <login> gato-cli` and `npm owner add <login> create-gato-app`.

## Modules and manifest

- You change a module's files: bump its `version` in the manifest (`gato/modules/<x>.json`).
- You change a contract the CLI reads (the `.gato/state.json` or manifest schema, `gato:*` regions, the layout of generated files,
  the hash vocabulary such as `managed`/`seed`): bump `gatoFormat` in `gato/gato.json` and add the new value to `SUPPORTED_GATO_FORMATS`
  in `packages/gato-cli/src/source/format.ts` ([ADR-59](../docs/adrs/59-gato-files-are-protected-and-ejected-with-a-reason.md)).
  A project without the field is format 1. Filling a list (`seedFiles`, `managedFiles`) doesn't change the format.
- A file a project gets once and then changes as its own (`README.md`, `src/theme.css`) is an entry in `seedFiles`
  in `gato/gato.json` (hash `"seed"`: `gato update`, `doctor --files` and the `protect-gato-files.mjs` hook skip it), never an exception
  in file protection. The file still needs an owner in a module's `files`.
- Projects edit `.env.example` and `.env.selfhost.example` (`managedFiles`, [ADR-31](../docs/adrs/31-file-hashes-ignore-region-content-and-generated-files-have-no-owner.md)). Do not add a new variable
  directly next to `MULTI_ORG` or `AUTH_PUBLIC_SIGNUP`, which projects change most often: `gato update` reports a change on a neighbouring
  line as a merge conflict. A test that pins a shipped value goes to `scripts/gato/__tests__/`, never to a test that projects get.
- A GatoJS module doesn't change core files in its own commits. Make a core change the module needs (a seam in `src/shared/`,
  `src/test/integration/setup-env.ts`, `e2e/env.ts`, `mutation-gate.json`, `stryker.integration.config.json`) in
  a separate commit with a `version` bump in `gato/modules/core.json`; a project gets it with the core, also without the module.
- `gato/modules/*.json` describe the modules (files, schema, env); `gato/gato.json` describes the GatoJS state. Both are the source for the generator and for projects.

## Dependabot PRs

- Dependabot updates `package.json` and `package-lock.json` only, but the module manifests pin the same versions, so the
  ownership check (`dependencyMismatch`) and the `state sync` diff stay red until the manifests follow.
- Fix on the PR branch: `npm ci && npx tsx scripts/gato/sync-manifest-deps.ts`, then
  `git commit -am "chore(kit): sync manifests with the dependency bumps"` and push. The script copies every root version
  into the owning manifest (same section), bumps each changed module's `version` by a patch once, then runs
  `gato generate` and `gato state sync`. A second run changes nothing.
- The bump is decided against `git merge-base origin/main HEAD` (`--base <ref>` for another base): a module whose
  `version` already differs from the merge base is not bumped again. A workspace package a module owns
  (`packages/env/**`, `packages/observability/**` in core) bumps its owner when its dependency pins changed; the script
  never edits workspace `package.json` files and warns when one still pins the old version.
- CI: job `dependabot-manifests` in `gatojs.yml` runs `--check` on PRs opened by `dependabot[bot]` and prints the exact
  command. It is read-only on purpose: no write-back, no secret, `npm ci --ignore-scripts`.
- The script lives in `scripts/gato/` (GatoJS-only, `gatoOnly` in `gato/gato.json`) and has no root `npm run` entry, because the
  root `package.json` is copied into projects.

## Assembly and release

- The `assemble` job in `.github/workflows/gatojs.yml` assembles a project from GatoJS (`gato create`) for every module combination in the `combo` matrix and runs `verify`, integration tests and `docker build` in it. Add a new GatoJS module to the matrix.
- The `.github/workflows/docker-platforms.yml` workflow builds the image from `Dockerfile` natively on amd64 (`ubuntu-latest`) and arm64 (`ubuntu-24.04-arm`) and runs `prisma --version` in it, because Prisma engines are per architecture. A change to `Dockerfile`, `.dockerignore` or the dependencies triggers it.
- Egress check ([ADR-66](../docs/adrs/66-the-app-calls-only-configured-endpoints-and-the-build-fetches-only-packages.md)):
  the `gato/egress-check/` package (not a workspace; `npm ci --prefix gato/egress-check`, tests `npm test --prefix gato/egress-check`,
  types `npm run typecheck --prefix gato/egress-check`). Locally: `npm run check --prefix gato/egress-check -- --storage local`
  (or `s3`); it builds the image from the checkout, runs `docker-compose.selfhost.yml` on an `internal: true` network in its own
  Compose project from a temporary directory and exits with code 1 when any container tried to leave the network. `--keep`
  leaves the stack up, `--image`/`--tools-image` use ready images. CI: `.github/workflows/egress-check.yml` on PRs
  that change `Dockerfile`, `docker-compose.selfhost.yml`, `.env.selfhost.example`, the mailer, `src/features/uploads/**`,
  `packages/env/**`, `package-lock.json` or the check itself, and by hand (`workflow_dispatch`); two legs: `local` and `s3`.
- The service example `gato/examples/service/` (Python, FastAPI): the files the "external backend" guide tells you to copy.
  Tests: `npm run test:python --prefix gato/examples/service` and `npm run test:client --prefix gato/examples/service`
  (needs `uv`; the `service-example` job in `gatojs.yml`). After changing the files, update the guide in `gatojs-docs`.
- The project module fixture (`packages/gato-cli/src/__tests__/fixtures/project-module/`) is used by `assemble`; a change to the `projectModules` contract requires updating it.
- The `invoices` fixture (`packages/gato-cli/src/__tests__/fixtures/invoices-module/`, manifest in `manifest.json`) is the contract test of the extension points: `assemble` for the `uploads` and `all` combinations copies it into the project, runs `generate`, the migration, `doctor --files` (no changed Gato files), the fixture's unit and integration tests and `build`. Changing or removing a `stable` key it uses (`dashboard.sections`, `uploads.delete`, `organizations.member-removed`, `dashboard.home`) requires updating the fixture in the same PR.
- Fixture `people` (`packages/gato-cli/src/__tests__/fixtures/people-module/`) adds one `users.table.columns` column and one `users.table.row-actions` action; `scripts/gato/ci/assemble-fixtures.sh` copies it into a generated project and runs its test there. Update it when either slot, its props or the props of `UsersManager` change.
- semantic-release cuts the release (`.github/workflows/release.yml`, the `gato/release/` package, [ADR-54](../docs/adrs/54-kit-releases-are-cut-by-semantic-release.md)) from Conventional Commits on a push to `main`, once npm has the versions of both packages (checked by `gato/release/npm-ready.mjs`, [ADR-119](../docs/adrs/119-a-gatojs-release-waits-until-its-packages-are-on-npm.md)): `feat` → minor, `fix`/`perf` → patch, breaking below 1.0 → minor, `[no release]` in the subject → no release. It writes the version to `gato/gato.json`, runs `state sync`, commits `chore(release): <version> [skip ci]` and sets the `v<version>` tag on that commit.
- After a release, `release.yml` runs `scripts/gato/release-body-cli.ts`, which removes false "closes" from the GitHub Release and adds the changed module and tool versions and the docs release notes link; `gato/release/closing-references.mjs` keeps only references that follow a closing keyword (`closes`, `fixes`, `resolves`) in the semantic-release notes.
- A pull request with a breaking change adds an entry with `"release": "next"` (`module`, `change`, `action`) to `gato/breaking-changes.json`; `gato update` prints it, and the release writes the number
  ([ADR-121](../docs/adrs/121-breaking-changes-are-entries-in-one-file-that-gato-update-reads-from-the-target.md)). The `Breaking change note` workflow checks it: any line of the pull request text that starts with the words of the footer counts, also after GitHub wraps the text at 72 characters.
- After a release, `release.yml` calls `.github/workflows/docker-publish.yml` (`workflow_call`) with the released version and publishes the `ghcr.io/webamigos/gatojs` image (`X.Y.Z`, `X.Y`, `latest`); the `v<version>` tag alone triggers nothing, because it points to a `[skip ci]` commit ([ADR-67](../docs/adrs/67-projects-publish-their-own-multi-arch-image.md)).
- `version` in `gato/gato.json` (and `gatoVersion` in `.gato/state.json`) changes only through a release; don't edit them by hand. You bump `version` of changed modules in `gato/modules/*.json` by hand, then `npx gato state sync`.
- The `gato/release/` package: `npm ci --prefix gato/release`, tests `npm test --prefix gato/release` (the `release-scripts` job in `gatojs.yml`). Don't add semantic-release to the root `package.json`: it would ship to projects.
- Description for CLI users: `gato/README.md`.

## Agent skills

### Layout

Skills shipped to projects live in `.agents/skills/<name>/SKILL.md` (owned by `core`, read natively by Codex and Cursor).
`.claude/skills/<name>` is a git-ignored link created by `npx gato skills link`, `generate` and `postinstall`
([ADR-72](../docs/adrs/72-project-skills-live-in-agents-skills-and-claude-gets-links.md)). Edit skills only in `.agents/skills/`.

### Issue tracker

Issues live in GitHub Issues of `webamigos/gatojs` (`gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default roles: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the root (created lazily), decisions as ADR files in `docs/adrs/` (ADR-01 to ADR-52 are the former D01–D52 log; new ones continue from ADR-53). See `docs/agents/domain.md`.

## Decisions and lessons

- A new decision is an ADR file in `docs/adrs/NN-<decision-as-a-title>.md`, in English, from `docs/adrs/TEMPLATE.md`, with the next free number. Format and numbering: `docs/adrs/README.md`.
- Before nontrivial work, skim the titles in `docs/lessons.md` for the area you touch and read the matching lessons.
- After a nontrivial correction or a non-obvious gotcha, add or extend a lesson in `docs/lessons/` and its line in `docs/lessons.md` (format in that file).

- One mutation ratchet step (a stricter gate in one small PR): skill `gato-ratchet` (`.agents/skills/gato-ratchet/SKILL.md`, `gatoOnly`), `npx tsx scripts/gato/ratchet.ts`; ADR-90.
