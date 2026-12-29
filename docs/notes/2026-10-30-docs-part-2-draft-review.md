# Review of the CLI documentation draft (input to part 2 of the documentation)

Date: 2026-10-30. The draft was written on 2026-10-29 on `main` before plan 3 was merged (commit `5b2d308`): the files `docs/12-cli-wa.md` and `docs/12b-rozwoj-kitu.md`, decisions D28–D36 and edits to 02, 02b, 07, 09, 11, README and `znane-ograniczenia.md`. The draft never made it into the repository. Two independent reviewers compared it with the `kit/cli/src` code at `5b2d308`. This note collects their findings so that whoever carries out part 2 does not have to discover them again. Every finding must be checked once more against the code on `main` after plan 3, because plan 3 changed the generator (`ciSteps`, the `wa:ci-integration` region, `auditSinks`) and the manifests.

## Claims in the draft that do not match the code

### The CLI in a project (`12-cli-wa.md`)

1. On a kit source error (wrong path, `ext::sh`, failed `git clone`, empty `WA_KIT_SOURCE`) `wa list` prints `Dostępne: nie udało się pobrać kitu (<powód>)` to stdout and exits with code 0 (`bin.ts`, `listCommand`). The draft gave these messages exit code 1.
2. `wa add` first fetches the kit (`addFromSource` → `resolveKitSource`) and only then checks "already installed" and "project module". `wa add core --kit /nonexist` gives a source error, not a refusal. With the default `kitRepo` even the refusal needs the network.
3. Cleanup after a `wa add` error: a directory in which a foreign file was left gives the line `Nie udało się posprzątać: <katalog> (ENOTEMPTY)` (test in `add-rollback.test.ts`). The original error is a raw Node message in English, e.g. `EEXIST: file already exists, mkdir …`.
4. The hash without region contents applies only to files in `REGION_FILES` (`generate/targets.ts`). All of them belong to `core`, so for the files of a module being removed every changed byte counts.
5. An empty option value is an error only for `--kit` (`optionalValue` in `args.ts`). `--title=` gives an empty name, `--admin-email=` an empty `ADMIN_EMAIL=`, `--modules=` the core alone, `--locales=` the error `--locales: …`. The "requires a value" message also appears when the option is followed by another option or the value starts with `-`.
6. `kitOnly` also contains `.superpowers/**` and `.claude/handoffs/**`.
7. `managedFiles` (`package.json`, `package-lock.json`) have the marker `managed` in `files`, not a hash.
8. Kit from a local clone: the file list comes from `git ls-files` (the index), but the content from the working tree (`copyFiles`). Uncommitted changes to tracked files reach the project, new files before `git add` do not. `resolveKitSource` compares only `version`, not the commit or the tag. `add` requires the clone to be a git repository (`<ścieżka> nie jest repozytorium git`), `list` does not.
9. The draft cited the wrong test for the cleanup in `create`. The cleanup is checked by `describe("create: błąd podczas składania")` in `create.test.ts`; an unknown module fails before `mkdir`.
10. Missing messages: `<ścieżka> nie jest repozytorium git`, `<polecenie> zakończone kodem <n>`, `spawn <cmd> ENOENT`, `kit/modules/<plik>: name "<x>" nie zgadza się z nazwą pliku`, `projectModules` validation errors, a raw Zod error for a corrupted `.wa/kit.json` or `kit/kit.json`, `Użycie: …` in the table.

### Developing the kit (`12b-gatojs-development.md`), decisions and edits

11. An outdated bundle stops the `cli` job already in the "Kit state and generated files are up to date" step, because `npm run verify --prefix kit/cli` rebuilds the bundle and that step runs `git diff --exit-code` on the whole tree. In practice the "Bundle is up to date" step cannot fail.
12. In `kit/modules/*.json` the ownership test (`checkOwnership`) reports patterns with `{` (`brace`) and patterns without matches (`empty`). The D02 sentence "a manifest may list a feature in advance" applies only to the generator, that is to `projectModules`.
13. A third language needs changes in `kit/cli/src/generate/registry.ts` (types `("pl" | "en")[]`) and in `kit/cli/src/commands/kit-sync.ts` (always writes `["pl", "en"]`).
14. The ownership test sees only files in the git index: a new file before `git add` is invisible and the test passes.
15. The ownership test runs on the real repository (`REPO_ROOT`), not on a copy of a fixture.
16. D35: nothing forbids adding a test to `placeholderFiles`; "never in tests" is a convention.
17. `requires` is also read by `list` and `readKitState` (validation of `projectModules`); `compose` is also read by the ownership test (`composeOutsideModule`).
18. `files` in `kit/modules/core.json` starts with `.claude/agents/test-reviewer.md`.
19. 02b "The generator does not use the other fields": `readKitState` on the `wa generate` path reads `requires` of project modules.
20. Generated files have no owner; the sentence "all files belong to `core`" needs an exception.

### Outdated sentences from before plan 2 in the current documentation

21. D02 and its row in the index: "file ownership in `.wa/kit.json`"; the source is the manifests `kit/modules/<x>.json`.
22. D03 and 02b (symptom table): "a pattern in `.wa/kit.json`" for a kit module; in the kit the pattern goes into `kit/modules/<x>.json` and passes through `wa kit sync`.
23. `decyzje.md`, statuses: the example "for instance in plan 2" is outdated.
24. README, table of plans: kit and module versions exist; updating a project to a newer kit version and merging changes are planned.
25. 11, l. ~234: three generated files in the ignore files, not two. 11, l. ~258: the word "Currently".
26. 02 (glossary) and README: "Module: an entry in `.wa/kit.json` with a manifest" needs a note about `kit/modules/<nazwa>.json`.
27. Plan 2 decision D3 (empty, static workspaces `packages/*` and `apps/*`) is missing from the decision register.
28. `kit/README.md`, "Developing the kit": the CLI gate leaves out lint.

## Behaviour the draft left out

- `create`: errors after assembly (writing `.env`, `git init`, `--setup`) roll nothing back; on a setup error the commit already exists and the next steps are not printed.
- `create`: the setup question is asked even with every option given but without `--yes`; in CI it ends with `Brak terminala: użyj --yes`.
- `create`: validation order (parsing → slug → directory → kit → questions → modules); a wrong answer to the languages question ends the command without asking again.
- `create`: `--title` and `--admin-email` are neither validated nor escaped; `--title 'Acme "Q"'` breaks the syntax of `src/shared/config/project.ts`. A title containing `wa-app` or `wa_app` is replaced as well.
- `create --setup` without an admin address: the next steps are only `cd` and `npm run dev`, with no reminder about `admin:create`.
- `create --no-install`: `package-lock.json` has `"name": "wa-app"` and the kit's dependencies until the first `npm install`.
- `create` copies file permission bits from the kit; the clone from the one-liner is not removed; a cleanup error is swallowed.
- `add`: a dependency the project has in another section ends up in both sections without a warning; the migration hint always appears, with the name from the argument; an empty `WA_KIT_SOURCE` resolves to the current directory.
- `remove`: no rollback (running `wa remove` again finishes a partial state); removes a module's dependency also when the project had it before or changed its version; needs neither the kit nor the network; a `files` entry that is a directory gives `EISDIR`, one under a regular file `ENOTDIR`.
- `generate` and `kit sync` ignore extra arguments and options; `wa kit` without `sync` gives `Użycie: …`.

## Found while running (2026-10-29/30)

- `git ls-remote --tags origin` returns no tags: the one-liner with `--branch v0.1.0` and `wa add`/`wa list` with the default source end with a fetch error.
- With `{{projectSlug}}` in `env[].example` the generator produces e.g. `DEMO_TOKEN=acme-app_demo_` (fixture `kit/cli/src/__tests__/fixtures/kit`).
- `ci/uploads.integration-steps.yml` is in `placeholderFiles`: a project `acme-app` with the `uploads` module creates the bucket `acme-app-uploads` in the CI fragment, in the `wa:ci-integration` region and in `docker-compose.yml`.
