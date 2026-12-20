# The dev server port follows APP_URL (DEV-1081)

Status: in progress (branch `fix/dev-1081-app-port`, one PR to main). Task mode: strict.

**Why (audit 2026-12-19).** With another server on port 3000, `next dev` silently moves to 3001 while `APP_URL` stays
`http://localhost:3000`; sign-in then fails with `403 INVALID_ORIGIN`. The create-gato-app wizard probes the Docker
ports but not the app port. Next.js cannot read `PORT` from `.env` (the server binds before `.env` loads), so the port has
to be passed on the command line.

**Versions:** core patch and create-gato-app patch (the next free ones when the PR merges: #551 and #552 are open).

## T1. `npm run dev` binds the port APP_URL names

- New `scripts/dev.ts` (core); `package.json` `"dev": "tsx scripts/dev.ts"` (the `predev` hint stays).
  - `devPort({ args, env })`: an explicit `--port <n>`/`-p <n>`/`--port=<n>` in the forwarded args wins; else `PORT` from the
    environment/`.env` (digits only); else the port of `APP_URL` when its host is `localhost`/`127.0.0.1` and it has a port;
    else `3000`. Returns the number.
  - `appUrlMismatch({ port, appUrl })`: a message when `APP_URL` is a localhost URL whose port differs from `port`, else `null`:
    `APP_URL is http://localhost:3000 but the dev server uses port 3001, so sign-in will fail. Set APP_URL=http://localhost:3001 in .env.`
  - `main(deps)`: loads `.env` (dotenv, shell env wins), computes the port; when the port is busy, prints
    `Port 3000 is busy. Stop the other server, or set PORT=<free port> and APP_URL=http://localhost:<free port> in .env.`
    and exits 1 without starting Next; prints the mismatch warning (does not stop); otherwise spawns
    `next dev --port <port>` plus the forwarded args (without a duplicate port flag), inheriting stdio, and exits with its code.
    Signals are forwarded to the child.
- `scripts/lib/dev-local/run.ts`: the `app` process runs `next dev --port <devPort>` from the same function.
- `playwright.config.ts` keeps `npm run dev -- --port <n>` (an explicit flag wins).
- `.env.example`: a commented `# PORT=3000` line under `APP_URL` ("the dev server port; APP_URL must use the same").

### Behaviors (T1)

1. `devPort({ args: [], env: {} })` → `3000`.
2. `devPort({ args: [], env: { APP_URL: "http://localhost:3005" } })` → `3005`.
3. `devPort({ args: [], env: { APP_URL: "http://localhost:3005", PORT: "3007" } })` → `3007`.
4. `devPort({ args: ["--port", "4000"], env: { PORT: "3007" } })` → `4000`; `["-p", "4001"]` → `4001`; `["--port=4002"]` → `4002`.
5. `devPort({ args: [], env: { APP_URL: "https://app.example.com" } })` → `3000`; `PORT: "abc"` is ignored → `3000`.
6. `appUrlMismatch({ port: 3001, appUrl: "http://localhost:3000" })` → the literal message above; `port: 3000` → `null`;
   `appUrl: "https://app.example.com"` → `null`; `appUrl: undefined` → `null`; `http://127.0.0.1:3000` with `3001` → the message with `http://127.0.0.1:3000`.
7. `main` with port 3000 busy: exit 1, the busy message on stderr (literal with 3000), no child spawned.
8. `main` with a free port: spawns `next` with `["dev", "--port", "3000"]`; forwarded `["--turbopack"]` → `["dev", "--port", "3000", "--turbopack"]`;
   forwarded `["--port", "4000"]` → `["dev", "--port", "4000"]` (no duplicate); returns the child's exit code.
9. dev-local: the `app` process args are `["next", "dev", "--port", "3005"]` when `APP_URL=http://localhost:3005`.

### Mutations to kill

Explicit flag not winning; `PORT` ignored; a non-localhost APP_URL port used; the busy check skipped or Next started
anyway; the port flag duplicated; the mismatch check inverted.

## T2. The wizard moves a busy app port

- `packages/create-gato-app/src/wizard.ts`: the port step always (also with `--skip-docker`) probes the app port: `PORT`
  from the shell/.env, else the `APP_URL` port, else 3000, as a `PublishedPort` `{ service: "app", variable: "PORT", port }`
  merged with the Docker ports (Docker ports only when Docker is set up). A busy app port moves like the others: `PORT=<free>`
  and every `localhost:<old>` value in `.env` (that is `APP_URL`) rewritten; report line
  `Port 3000 was taken: the app uses 3001 (saved in .env).`
- `compose-ports.ts` `SERVICE_NAMES`: `app: "the app"`.
- Next steps print the moved URL (already from `APP_URL`).

### Behaviors (T2)

1. Fake port probe with 3000 busy: `.env` gets `PORT=3001` and `APP_URL=http://localhost:3001`; the info line is the literal above; next steps show `http://localhost:3001`.
2. 3000 busy with `--skip-docker`: the same move happens; no Docker port is probed.
3. 3000 free: `.env` has no `PORT` line and `APP_URL=http://localhost:3000`.
4. `PORT=4000` set in the shell and 4000 busy: unresolved (shell wins) → the existing "already in use" report names `PORT, service app`.

### Mutations to kill

App port not probed with `--skip-docker`; APP_URL not rewritten; the shell `PORT` overwritten.

## Gates

`npm run verify`; `npm test --workspace=create-gato-app`; `npm run test:mutation:task` on `scripts/dev.ts`,
`scripts/lib/dev-local/run.ts`, the wizard files; docs: README quick start and gatojs-docs quickstart port paragraph.
