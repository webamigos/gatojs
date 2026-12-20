# Windows: WSL2 now, native later (DEV-1084)

Status: in progress (branch `fix/dev-1084-windows-wsl`, one PR to main). Task mode: strict.

**Why (audit 2026-12-19).** On native Windows `create-gato-app` spawns `npm`/`npx` without a shell. Since Node's 2024
security fix, `.cmd` files can't be spawned that way, so the run fails with `npm install failed: spawn npm ENOENT`, and the
next steps use POSIX quoting. Native support would also need the project's scripts, `gato-cli`, the hooks and `dev:local`
checked on Windows, each with a `windows-latest` CI job.

**Decision (owner, 2026-12-20):** Windows through WSL2 now. On native Windows the wizard stops at once with a clear message
instead of failing halfway. Native support is a separate task.

**Versions:** create-gato-app patch (next free at merge); core patch for the root README.

## T1. The wizard refuses native Windows

- `cli.ts`: `CliDeps.platform: NodeJS.Platform` (`process.platform` in `index.ts`). In `run`, after `--help` and `--version`
  (both still work) and before anything else (no fetch, no spawn, no prompt, no directory), `platform === "win32"` → error
  `create-gato-app does not run on Windows directly yet. Run it inside WSL2 (https://learn.microsoft.com/windows/wsl/install), in a Linux directory such as ~/projects.`
  and exit 1.

### Behaviors (T1)

1. `platform: "win32"`, `run(["my-app", "--yes"], deps)` → exit 1, errors equal `[<the literal>]`, no fetch, no spawn, no prompt,
   `my-app` not created.
2. `platform: "win32"`, `["--help"]` → exit 0 and the usage; `["--version"]` → exit 0 and the version.
3. `platform: "linux"` and `"darwin"` → the run goes on as today (an existing happy-path run passes with either).

### Mutations to kill

The check removed; the check placed after a fetch or spawn; help/version blocked on Windows; another platform refused.

## T2. Docs

- `packages/create-gato-app/README.md`: requirements say macOS or Linux, Windows through WSL2; the "Not yet" section names
  native Windows.
- Root `README.md` requirements: the same line.
- gatojs-docs installation page: the same (in the docs PR that collects the create-gato-app changes).
- A new ClickUp task: native Windows support (wizard spawning through a shell, quoting, project scripts, `gato-cli`, hooks,
  `dev:local`, a `windows-latest` CI job).

## Gates

`npm test --workspace=create-gato-app`; `npm run test:mutation:task` from `packages/create-gato-app` on `cli.ts`;
`npm run verify`.
