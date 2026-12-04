# Extension points catalog: jobs and schedules of audit-logs, uploads and jobs

Follow-up of Jobs Task 19 (spec §19). The catalog (`extension-points.json` per module, rendered into
`EXTENSION_POINTS.md` and `src/extension-points.generated.ts`) lacks the jobs and schedules that `audit-logs`, `uploads`
and `jobs` declare in their `jobs.ts`, and nothing checks it: `scripts/lib/architecture/extension-points.ts` covers
modules, nav items, slots, components, events, commands, auth paths and permissions, but not jobs and schedules.
Strict mode (ADR-81). All text in code and tests is English. Branch `feat/extension-points-jobs`. Versions: `core` patch
(the checker is core) and a patch of each module whose `extension-points.json` changes (`audit-logs`, `uploads`, `jobs`):
bump like commit `347b18f9` (`gato/modules/*.json`, `kit/modules/*.json`, `.gato/state.json`), then
`npm run gato -- state sync && npm run gato -- generate`; update version literals in locked tests afterwards.

## Catalog data (implementer)

Add to the module files, label `experimental` for `jobs`, `stable` for the two older modules (match each file's top-level
stability) with one-line English descriptions taken from the job/schedule definitions:

- `src/features/jobs/extension-points.json`: job `jobs.organization-schedules-tick`; schedule
  `jobs.organization-schedules-tick-minutely`.
- `src/features/audit-logs/extension-points.json`: jobs `audit-logs.prune`, `audit-logs.prune-dispatch`; schedule
  `audit-logs.prune-daily` (off by default).
- `src/features/uploads/extension-points.json`: jobs `uploads.orphans`, `uploads.orphans-dispatch`; schedule
  `uploads.orphans-daily` (on by default).

## Checker (implementer)

`findExtensionPointProblems` gets two more kinds, `jobs` and `schedules`, with the same rules as `events` and
`commands`: the key must be namespaced by its module (`<module>.…`); every job key exported by `jobs` in
`src/features/<module>/jobs.ts` must appear in the catalog rows of kind `jobs` for that module and every catalogued job
row must exist in that file; the same for `schedules`. A feature without `jobs.ts` has no jobs or schedules rows. Problem
messages follow the existing wording style for the new kinds (`jobs` / `schedules`).

## Behaviors (test-writer; new file `src/__tests__/architecture/extension-points-jobs.test.ts`, same temp-directory approach as `extension-points-exist.test.ts`; do not edit that file)

1. A repo fixture whose `src/features/x/jobs.ts` exports `jobs = { "x.send": {…} }` and `schedules = { "x.send-daily": {…} }`
   with a catalog containing `{ key: "x.send", module: "x" }` under `jobs` and `{ key: "x.send-daily", module: "x" }` under
   `schedules` → no problems.
2. The same fixture with the catalog missing `x.send` → one problem, kind `jobs`, key `x.send`; missing `x.send-daily` →
   one problem, kind `schedules`.
3. A catalogued job row `x.ghost` that `jobs.ts` does not define → one problem for `x.ghost` (kind `jobs`); same for a
   schedule row.
4. A job key not namespaced by its module (`other.send` exported by module `x`) → a problem (kind `jobs`).
5. A feature without `jobs.ts` and no catalog rows → no problems; a catalog row of kind `jobs` for a feature without
   `jobs.ts` → a problem.
6. Real repository: `findExtensionPointProblems(repoRoot)` returns no problems (covers the catalog data above, including
   the modules installed in the project; the test must not fail in a project without `audit-logs`/`uploads`/`jobs`: it
   only asserts on the modules that exist).

## Mutations to kill

job and schedule kinds not checked; the reverse direction (catalog row without code) dropped; namespace rule not applied
to the new kinds; jobs and schedules rows mixed up.

## Gates

`npm run verify`, strict mutation run on the changed script (`npm run test:mutation:task -- scripts/lib/architecture/extension-points.ts --concurrency 4` only if `scripts/` is in the Stryker `mutate` list; otherwise say it is not mutated), `gato-code-review`.
