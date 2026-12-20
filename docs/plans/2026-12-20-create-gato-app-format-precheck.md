# create-gato-app: refuse an unsupported GatoJS format before downloading (DEV-1079)

Status: in progress (branch `fix/dev-1079-format-precheck`, one PR to main). Task mode: strict.

**Why.** `npx create-gato-app my-app` without `@latest` can run a cached older copy. It downloads the newest GatoJS,
assembles it, then fails inside `gato create` with "This project uses GatoJS format 21; update gato-cli (npm i -D
gato-cli@latest) …" — wrong advice (there is no project yet), and only after a long download.

**Versions:** create-gato-app 0.6.5 (still pinning gato-cli 0.37.0). Release pins in
`packages/create-gato-app/src/__tests__/package.test.ts` and `scripts/gato/__tests__/*-release.test.ts` move to 0.6.5.

## T1. Format pre-check

- New `packages/create-gato-app/src/gato-format.ts`:
  - `SUPPORTED_GATO_FORMATS`: the same list as `packages/gato-cli/src/source/format.ts` (the gato-cli version
    create-gato-app pins). A repository test keeps the two lists equal.
  - `gatoFormatOf(gatoJson: unknown): number | null` — the integer `gatoFormat` of a parsed `gato/gato.json`, else `null`.
  - `formatRefusal(input: { gatoVersion: string | null; format: number; packageVersion: string; target: string }): string | null`
    — `null` when supported, else the message below.
- `github.ts`: `gatoJsonUrl(version)` = `https://api.github.com/repos/webamigos/gatojs/contents/gato/gato.json?ref=v<version>`
  and `fetchKitGatoJsonIfReadable({ fetch, token, version })`: `null` on a 404 or an unreadable body; any other
  non-ok status throws the same HTTP error as `fetchKitPackageJson` ("GitHub returned 500 for gato/gato.json of
  GatoJS v<version>."); a 401 with a token raises `GitHubTokenRejectedError` (the retry without a token applies).
- `cli.ts` `downloadAndRun`: after resolving the version and the Node check, before "Downloading GatoJS v…", fetch
  `gato/gato.json`; if `formatRefusal` returns a message, throw a `StopError` with it (exit code non-zero, nothing
  downloaded, no temp dir made). With `--source <path>`, read `<path>/gato/gato.json` and apply the same check before the wizard
  (message uses "this GatoJS source" instead of a version).
- An unreadable or format-less `gato.json` does not refuse here (the existing layout check reports it later).

Message (literal):
- download: `GatoJS v0.120.1 needs a newer create-gato-app (you are running 0.4.16). Run: npx create-gato-app@latest my-app`
- source: `This GatoJS source needs a newer create-gato-app (you are running 0.4.16). Run: npx create-gato-app@latest my-app`
  where `my-app` is the target argument as the user typed it.

### Behaviors

1. `gatoFormatOf({ gatoFormat: 22 })` → `22`; `gatoFormatOf({ gatoFormat: "22" })` → `null`; `gatoFormatOf({ gatoFormat: 21.5 })` → `null`; `gatoFormatOf(null)` → `null`; `gatoFormatOf({})` → `null`.
2. `formatRefusal({ gatoVersion: "0.120.1", format: 99, packageVersion: "0.4.16", target: "my-app" })` →
   the download message above with `v0.120.1`, `0.4.16`, `my-app`.
3. `formatRefusal({ gatoVersion: null, format: 99, packageVersion: "0.6.5", target: "shop" })` →
   `This GatoJS source needs a newer create-gato-app (you are running 0.6.5). Run: npx create-gato-app@latest shop`.
4. `formatRefusal({ gatoVersion: "0.121.1", format: 22, … })` → `null`; the same for every format in the list.
5. CLI with a fake GitHub API where `gato/gato.json` at the resolved tag has `gatoFormat: 99`: exit code 1, stderr
   contains the literal download message, the tarball URL is never requested, `makeTempDir` is never called.
6. The same with `gatoFormat: 22`: the run proceeds to the download (the tarball is requested).
7. `gato/gato.json` request answers 404 or a non-JSON body: the run proceeds to the download (no refusal from this check).
8. `--source <dir>` whose `gato/gato.json` has `gatoFormat: 99`: exit code 1 with the source message; the wizard is not started.
9. Repository test: `SUPPORTED_GATO_FORMATS` in create-gato-app equals the one in `packages/gato-cli/src/source/format.ts`.
11. A 500 (or a 403 without a token) on `gato/gato.json`: exit 1 with `GitHub returned 500 for gato/gato.json of GatoJS v0.120.1.`, no tarball, no temp dir.
10. `gatoJsonUrl("0.121.1")` → `https://api.github.com/repos/webamigos/gatojs/contents/gato/gato.json?ref=v0.121.1`.

### Mutations to kill

The check placed after the download; a supported format refused (`includes` negated); a non-integer format treated as
supported or refused; the target or the running version missing from the message; a 404 turned into a refusal.

## Gates

`npm run verify`; `npm test --workspace=create-gato-app`; `npm run test:mutation:task` on `gato-format.ts`, `github.ts`, `cli.ts`;
docs: gatojs-docs `cli/create-gato-app` mentions the check (follow-up PR after release).
