# <Feature>: plan

Spec: [`YYYY-MM-DD-<slug>.md`](../specs/YYYY-MM-DD-<slug>.md) (when an accepted spec exists), otherwise Source request: <who asked, the request in one or two sentences>. Base: `main` at `<sha>`. Task mode: light | strict (`npm run task:mode`).

Integration branch: none | feat/<feature> (default none; a branch other than none is created from `origin/main` before the first task).

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked.
3. `test-reviewer` runs its checklist (strict: and mutation testing on the changed files).
4. Gates, as listed in each task.

## Messages and locale

User-visible messages are i18n keys with text for every locale the project declares (`gato locales` lists them; GatoJS itself: `pl` and `en`) from the first commit.

| Key     | pl            | en             |
| ------- | ------------- | -------------- |
| `<key>` | <polish text> | <english text> |

## Waves

| Wave | Tasks | Notes |
| ---- | ----- | ----- |
| 1    | T1    | <why> |

## T1. <Title>

**Branch:** `<type>/<slug>` · Depends on: none · Status: todo | in progress | done

Versions: <what is bumped, or none, or none (integration branch)>.

Seams:

- `<path>`: `<signature>`.

### Behaviors

1. <input> -> <expected result as a literal>.
2. <negative case> -> <expected result as a literal>.

### Mutations to kill (Optional in light mode: only when a person asks. Required in strict mode)

- <change to the code> -> <the test that fails>.

Gates: `npm run verify`; `npm run test:integration` for data code; the `gato-code-review` skill.
