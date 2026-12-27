# ADR-121: Breaking changes are entries in one file that `gato update` reads from the target

**Status:** Proposed
**Date:** 2026-12-27
**Decided by:** an agent, waiting for the owner

## Context

`gato update` said nothing about breaking changes. A person learned about them from a failed type check. The release notes on GitHub are generated from the text of the pull request, so they contain unrelated parts or only a title, and reading them needs network, while an update can use a local source.

## Decision

- `gato/breaking-changes.json` is a list of entries with `release`, `module`, `change` and `action`. It stays in the GatoJS repository and never reaches a project.
- A pull request with a breaking change adds an entry with `"release": "next"`. `gato/release/set-gato-version.mjs` writes the number of the release, and the release commit contains the file.
- `gato update` reads the file from the checkout of the target version. It shows the entries of modules that were installed before the update, for releases after the installed version up to the target.
- Entries are not removed, because an update may skip any number of releases.

## Rejected alternatives

- Release notes from the GitHub API: they need network and are not written for this purpose.
- Commit messages: a remote source is cloned with `--depth 1`.
- A field in the module manifest: the manifest is copied into the state of every project, and a change of its schema needs a new `gatoFormat`.
- Versions of modules instead of releases: the message could not name the release.

## Consequences

- A breaking change is described twice: in the pull request for the release notes, and in the entry for the person who updates. The entry says what to do.
- Do not write the number of a coming release by hand.
- The first update to a release with this change already shows the messages, because the CLI of the target does the work.

## Enforcement

- `.github/workflows/breaking-change-note.yml` fails when the title or the text of a pull request marks a breaking change and no new `"next"` entry is added. It blocks a merge only as a required check.
- A test in `packages/gato-cli` checks the file of the repository.

## Sources

- [Plan](../plans/2026-12-27-clearer-update-messages.md); releases 0.135.0 and 0.148.0; [ADR-54](54-kit-releases-are-cut-by-semantic-release.md), [ADR-119](119-a-gatojs-release-waits-until-its-packages-are-on-npm.md).
