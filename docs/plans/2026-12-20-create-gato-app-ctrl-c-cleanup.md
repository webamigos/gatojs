# create-gato-app: clean up on Ctrl+C (DEV-1082)

Status: in progress (branch `fix/dev-1082-ctrl-c`, one PR to main). Task mode: strict.

**Why (audit 2026-12-19).** Ctrl+C during a step stops the run with exit 130 and
`Stopped. The partly created project is in my-app; delete it before running create-gato-app again.` (#539), but the user
has to delete the half-built directory by hand, and a step's child started with piped output (npm install, npx, docker)
is not told to stop: it only gets the terminal's SIGINT, which a parent's SIGTERM or a closed terminal never sends.

**Versions:** create-gato-app 0.6.8. Core unchanged.

## T1. Stop the children, remove a directory the run created

`packages/create-gato-app/src/`:

- `process.ts`: `spawnProcess` keeps every running child in a module-level set (removed on `close`/`error`) and exports
  `stopChildren(): number`, which sends `SIGTERM` to each running child and returns how many it signalled.
- `clack-ui.ts`: `interruptible` calls `stopChildren()` when SIGINT arrives (then waits for the work as today and throws
  `InterruptedError`).
- `cli.ts`: `create` records whether the project directory existed before the run (`existsSync` before
  `assertEmptyTarget`) and passes `createdByRun` to `runWizard`.
- `wizard.ts`: the run tracks whether it started Docker services (`docker compose up` was spawned). The first commit is
  the last step and runs outside a task, so it never precedes an interruption. On `InterruptedError`:
  - created by this run and no Docker services started → `deps.removeDir(projectDir)` and
    `Stopped. Removed the partly created my-app.` (exit 130);
  - otherwise the directory stays: today's message, and when Docker services were started it adds
    ` Its Docker services may be running: stop them with docker compose down -v in that directory.`
    (one line: `Stopped. The partly created project is in my-app; delete it before running create-gato-app again. Its Docker services …`);
  - a failing `removeDir` falls back to today's message (exit 130 still).
- Prompt-level Esc (`CancelledError`) is unchanged.

### Behaviors (T1)

1. `spawnProcess("node", ["-e", "setInterval(() => {}, 1000)"], { stdio: "pipe" })`, then `stopChildren()` → returns `1`, the
   promise resolves with `code: 143`; a second `stopChildren()` after it closed → `0`.
2. `clackUi.task` / `plainUi.task` with work that spawns that child: emitting `SIGINT` on `process` → the task rejects with
   `InterruptedError` and the child's result code is `143` (it was stopped, not left running).
3. Run with `--yes` into a directory that did not exist, interrupted during `npm install` (Docker never set up: `--skip-docker`)
   → exit 130, `removeDir` called with the project directory, errors `["Stopped. Removed the partly created my-app."]`.
4. Same, interrupted during "Assembling the project" → removed, same message.
5. The target existed before the run (an empty directory) → never removed; errors are today's `STOPPED` literal.
6. Interrupted after `docker compose up` succeeded (during `npm install`) → not removed; the error is the `STOPPED` literal
   followed by ` Its Docker services may be running: stop them with docker compose down -v in that directory.`
7. `--database own --database-url postgresql://localhost:5432/app`, interrupted during `prisma migrate dev` → removed
   (`Stopped. Removed the partly created my-app.`).
8. `removeDir` rejects → errors are the `STOPPED` literal, exit 130.
9. `nested/my-app` created by the run → `Stopped. Removed the partly created nested/my-app.`

### Mutations to kill

`stopChildren` not signalling or not forgetting closed children; `interruptible` not calling it; an existing directory
removed; a directory with started Docker services removed; the removal skipped for a created directory; the Docker hint
shown without Docker.

## Gates

`npm test --workspace=create-gato-app`; `npm run test:mutation:task` from `packages/create-gato-app` on `process.ts`,
`clack-ui.ts`, `cli.ts`, `wizard.ts`; `npm run verify`; a manual Ctrl+C during `npm install` of the built wizard
(the directory is gone, no `npm` process left).
