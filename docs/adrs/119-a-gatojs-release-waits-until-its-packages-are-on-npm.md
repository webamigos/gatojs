# ADR-119: A GatoJS release waits until its packages are on npm

**Status:** Accepted (amends [ADR-54](54-kit-releases-are-cut-by-semantic-release.md))
**Date:** 2026-12-26
**Decided by:** the owner, with an agent

## Context

A merge to `main` released GatoJS at once ([ADR-54](54-kit-releases-are-cut-by-semantic-release.md)). `gato-cli` and `create-gato-app` reach npm later: a person pushes a tag, and a person approves the staged version on npmjs.com. In between, the released GatoJS asked for a package that npm did not have.

- `gato update` writes `^<version of the new CLI>` to `package.json` of the project, and `npm install` failed with `ETARGET`. `^0.46.0` does not accept `0.47.0`, so this happened on every minor version of `gato-cli`. On 2026-12-25 and 2026-12-26 the gap was between 39 minutes and 7 hours.
- A release with a new `gatoFormat` was refused by the `create-gato-app` that was on npm.

The approval on npm has to stay.

## Decision

`.github/workflows/release.yml` asks npm for both packages before it releases.

- `gato/release/npm-ready.mjs` reads the versions of `gato-cli` and `create-gato-app` from the checkout and looks for exactly those versions in the package lists that `npm install` reads. It compares with the published versions, not with `latest`.
- A version is missing: the run is green, the step "Release" is skipped, and the run has the warning "Release held" with the tags to push and the versions to approve.
- npm does not answer, or answers with something unexpected: the run fails and releases nothing. An answer that is not clear is never "ready".
- A schedule runs the workflow every 15 minutes, so the release follows the approval by itself. "Run workflow" checks at once. With nothing to release, semantic-release ends without a release.
- The job runs only in `webamigos/gatojs`, so the schedule does nothing in a fork.

The order is: merge, tag and approve `gato-cli`, tag and approve `create-gato-app`, and then GatoJS releases itself.

During a hold, npm has the new packages and GitHub has the old GatoJS. That pair has to work, so the job `released-gatojs` in `packages.yml` creates a project from the newest release with the packages of the checkout (`scripts/gato/ci/create-from-release.sh`).

## Rejected alternatives

- Publishing the packages from the pull request, before the merge: npm would get code that is not on `main`, and two open pull requests would compete for a version number.
- `gato update` keeps the old `gato-cli` range until npm has the new version: after a change of `gatoFormat` the old CLI refuses the project, and `create-gato-app` still has the gap.
- An override for urgent fixes: it would release exactly the broken combination.
- Pushing the tags automatically: not decided against, only left out. The held run prints the commands.

## Consequences

- While a package version waits for its tag or approval, **no** change on `main` is released, urgent fixes included. The way out is to approve the package, or to revert the change of its version.
- Nothing is lost in a hold: semantic-release reads all commits since the last `v` tag, so the next run releases them together.
- A pull request that bumps `gato-cli` or `create-gato-app` needs the tags soon after its merge.
- The new packages must keep working with the GatoJS released before them.
- npm lets caches keep a package list for 5 minutes, so `ETARGET` is still possible for a few minutes after a release. A second `npm install` fixes it.
- The check compares versions, not contents: a change in `packages/gato-cli/src` without a new version is not noticed.
- GitHub can start scheduled runs late, and it turns schedules off in a public repository after 60 days without activity.

## Enforcement

- `scripts/gato/__tests__/release-workflow.test.ts`: the triggers, the order of the steps, the condition of "Release" and the permissions.
- `gato/release/__tests__/npm-ready.test.mjs` (`npm test --prefix gato/release`): the answers of npm and the messages.
- `scripts/gato/__tests__/create-from-release.test.ts` and the job `released-gatojs` in `.github/workflows/packages.yml`: the new packages with the released GatoJS.
- The condition on the repository: review only.

## Sources

- Plan: `docs/plans/2026-12-26-release-waits-for-npm.md`.
- `.github/workflows/release.yml`, `.github/workflows/publish-packages.yml`, `gato/CLAUDE.md` (the runbook of the npm packages).
