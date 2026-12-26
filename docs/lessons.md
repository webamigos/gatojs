# Lessons

A catalog of non-obvious corrections and gotchas, so an agent (or a human) can check the area it is about to work in instead of rediscovering the same problem. The format follows Ragen's `docs/lessons.md` ([ADR-53](adrs/53-decisions-are-adrs-and-lessons-are-a-catalog.md)).

## How to use it

Before nontrivial work, skim the titles under the areas you touch and open the matching lessons. Each lesson opens with an **In short** paragraph, then **Context**, **Problem**, **Rule** and **Applies to**. To search by topic: `grep -l "topics:.*prisma" docs/lessons/*.md`.

This index lists titles only, so it stays cheap to read.

## Adding or updating a lesson

After a nontrivial correction or a non-obvious gotcha:

1. Check whether a lesson already covers it, and extend that file instead of adding a near-duplicate.
2. Otherwise add `docs/lessons/<kebab-case-slug>.md` with front matter (`title`, `areas`, `topics`), an **In short** paragraph and the four sections. The title states the rule, because the title is all the index shows.
3. Add one line, `- [Title](lessons/<slug>.md)`, under the matching `### <area>` below (create the area if needed).

## Catalog

### ci

- [`next build` on Next.js 16.4.3 stops once with `SecurityFatalError`; the retry passes, and the fix is an upgrade](lessons/next-security-notice-stops-the-first-build.md)
- [When GitHub Actions billing fails, every job fails in seconds with zero steps; it is not the PR](lessons/failed-actions-billing-looks-like-red-ci.md)
- [A build that fetches its fonts fails on whatever Google answers; serve them from the repository with `next/font/local`](lessons/a-build-that-fetches-fonts-fails-on-googles-answer.md)
- [A release tag on a `[skip ci]` commit, or pushed with `GITHUB_TOKEN`, starts no workflow; call the follow-up workflow from the release job](lessons/a-release-tag-starts-no-workflow.md)
- [From Docker 26 an internal network gives containers no default route and forwards no lookup outside it, so an egress capture sees nothing; point every service at a resolver address inside the network](lessons/an-internal-network-hides-lookups-from-docker-26.md)
- [On Helm 4, install helm-unittest by unpacking its checksum-verified release archive into the plugins directory; `helm plugin install` needs `--verify=false` and its hook fails on macOS](lessons/install-helm-unittest-from-the-verified-release-archive.md)
- [`.dockerignore` excluded `.claude`, so a shipped script that imports `.claude/hooks/protect-tests.mjs` failed the image build typecheck; re-include `.claude/hooks`](lessons/dockerignore-excluded-claude-hooks-from-the-image-build.md)
- [A marker string in a stub is tree-shaken unless the exported code uses it, so a bundle check can pass because it cannot see the stub](lessons/a-stub-marker-that-nothing-references-is-tree-shaken.md)

### process

- [`gato update` reads only the installed modules, so a module split that adds `requires` on a new module needs `update` to install it](lessons/a-module-split-needs-update-to-install-the-new-module.md)
- [A Mac that goes to sleep stops every local Orca worker; the screen turning off is harmless, system sleep is not](lessons/a-sleeping-mac-stops-orca-workers.md)
- [A Claude Code permission rule ending in `*` accepts any arguments, so `npm test *` also allows the integration config that truncates the test database](lessons/a-wildcard-permission-rule-reaches-the-integration-suite.md)
- [The commit hook's lint-staged backs up into the git stash, which every worktree of the repo shares](lessons/lint-staged-stashes-into-the-shared-git-stack.md)
- [lint-staged reformats `packages/gato-cli/src` while committing, so a bundle built before the commit is stale; rebuild after it](lessons/build-the-cli-bundle-after-lint-staged-formats-the-source.md)
- [A new generated file needs entries in `.prettierignore` and the eslint ignores, or lint-staged reformats it and `generate` leaves a diff](lessons/a-new-generated-file-needs-the-lint-ignores.md)
- [`prettier --write` on `AGENTS.md` re-pads its tables and can push the file over the 31,744-byte budget; check the size after formatting](lessons/prettier-write-on-agents-md-can-exceed-the-byte-budget.md)
- [`coderabbit auth status` can say signed in while `coderabbit review` fails with an authentication error; the owner runs `coderabbit auth login`](lessons/coderabbit-auth-status-can-say-signed-in-while-review-fails.md)

### testing

- [`smtp://localhost` takes about 17 seconds per mail on macOS, so an e2e step that sends mail times out; use `127.0.0.1`](lessons/smtp-localhost-is-slow-on-macos.md)
- [Prisma 7 refuses `db push --force-reset` from an AI agent until the user's own consent text is passed in an environment variable](lessons/prisma-refuses-a-database-reset-from-an-agent.md)
- [Parallel worktrees collide on e2e ports, the uploads directory and database containers unless each one gets its own](lessons/parallel-worktrees-need-their-own-ports-and-dirs.md)
- [`packages/gato-cli` tests that touch git and the filesystem time out at 5 seconds when the machine is busy; rerun before debugging](lessons/cli-tests-time-out-under-heavy-load.md)
- [On a loaded machine, Stryker on the task files (CLI or root) needs a task-scoped Vitest config; `taskpolicy -b` and the full dry run never finish](lessons/scope-stryker-dry-runs-for-cli-tasks-under-load.md)
- [macOS lists directory entries in sorted order, so a test on a real directory cannot see a missing sort; Linux CI can](lessons/macos-lists-directories-in-sorted-order.md)
- [Check a created project with its own `npm ci`, run after the fixture is registered; a symlinked `node_modules` fails `next build`](lessons/check-a-created-project-with-its-own-install.md)
- [A shipped module test must not read a seed file: the project rewrites it, so pass explicit values and guard content checks with `kit/kit.json`](lessons/module-tests-must-not-read-seed-files.md)
- [A new file outside an owned glob (a test in `src/__tests__/`, a file in `packages/<name>/`) needs a manifest entry, and only the CLI gate notices](lessons/a-new-file-needs-an-owner-only-the-cli-gate-checks.md)
- [The "no placeholders left" check greps every file but `__tests__/` and `*.test.*`, so a test of another kind (helm-unittest `tests/*_test.yaml`) must not contain `wa-app`](lessons/a-test-outside-test-paths-must-not-hold-placeholders.md)
- [Vitest runs test code that `tsc` rejects: a bigint literal passes `npm test` and fails `npm run typecheck` under the ES2017 target](lessons/vitest-runs-what-tsc-rejects.md)
- [Stryker `--mutate` reads `[id]` in a Next.js path as a glob character class, so the file is silently skipped; match it with `*`](lessons/stryker-mutate-globs-treat-brackets-as-a-class.md)
- [Stryker rewrites the literals a syntactic repo-scan test reads, so a mutation run that mutates a guarded entry point and runs the scan fails its initial test run](lessons/stryker-instrumentation-hides-guard-literals-from-repo-scans.md)
- [Stryker cannot copy the `.claude/skills` directory links into its sandbox, so they are in `ignorePatterns`](lessons/stryker-cannot-copy-directory-symlinks.md)
- [Stryker with the TypeScript checker crashes on `.mjs` files; mutate `packages/eslint-config` with `--checkers ""` and low concurrency](lessons/stryker-typescript-checker-cannot-mutate-mjs.md)
- [A Zod 4 intersection throws `Unmergable intersection` when one side keeps raw values the other side parses; use `.overwrite(() => ({}))` on the rule side](lessons/a-zod-intersection-throws-when-a-refined-side-keeps-raw-values.md)
- [A new kit module with a required env variable or a registry entry breaks core fixtures, and an empty `never[]` registry list hides shape mismatches until it fills](lessons/a-new-kit-module-reaches-core-fixtures.md)
- [Tests and imports under `scripts/**`, `src/**` and `.claude/**` ship into projects, so they must not import from `packages/gato-cli` or other kit-only paths; put such a test under `scripts/gato/`](lessons/a-test-under-shipped-paths-must-not-import-kit-only-code.md)
- [Stryker records no coverage for a script that a test runs in a child process; mutate the pure module only and check the script entry with hand mutations](lessons/stryker-cannot-see-a-script-run-in-a-child-process.md)
- [A Vitest timeout sized for an idle machine fails when several worktrees run `npm run verify`; the project default is 15 s](lessons/a-vitest-timeout-that-fits-an-idle-machine-fails-under-load.md)

### architecture

- [An orphan sweep that lists a whole organization prefix deletes the objects of the next module that writes there; list only the prefixes you own](lessons/an-orphan-sweep-that-owns-a-whole-prefix-deletes-the-next-writer.md)
- [A side effect written inside a nested call (better-auth sign-up, a database hook) lands before the command's deferred events and under the nested actor; emit it from the command or gate it on the scope](lessons/a-write-inside-a-nested-call-lands-before-the-commands-deferred-events.md)
- [A lazy `import()` in a file the client registry imports still ships its target to the browser; server-only contributions go in files only the server registry imports](lessons/a-lazy-import-in-the-client-registry-still-ships-to-the-browser.md)
- [A ban deletes the sessions, but the 5-minute cookie cache keeps `getSession` answering; only authoritative reads stop at once](lessons/a-ban-deletes-sessions-but-the-cookie-cache-keeps-get-session-answering.md)
- [A server-side `auth.api` call drops better-auth's `Set-Cookie`, so the 5-minute cookie cache keeps serving the old user; forward the cookies from `returnHeaders`](lessons/server-side-auth-api-drops-the-refreshed-session-cookie.md)
- [The worker reaches the app registries through seven core files, and `permissions.ts` reads the client registry; find them with the bundle metafile, not by grep](lessons/the-worker-reaches-the-registry-through-seven-core-files.md)
- [esbuild follows a literal `import()` into the bundle, so a lazy import does not keep Next out of the worker; stub the module instead](lessons/esbuild-bundles-a-literal-dynamic-import.md)
- [Mail templates bring React into the worker legitimately; the bundle check forbids components and Next, not React itself](lessons/mail-templates-bring-react-into-the-worker.md)
- [Under `tsx` the app code runs as CommonJS, so resolve hooks miss `require` and the registry cycle hits a TDZ; run the development worker as an esbuild watch bundle under `node --watch`](lessons/tsx-runs-app-code-as-commonjs-so-the-dev-worker-is-a-bundle.md)
- [`@gatojs/*` workspace packages export TypeScript source, so a worker bundle that leaves packages external fails at run time; bundle them](lessons/workspace-packages-export-typescript-so-the-worker-bundles-them.md)
- [A job that calls a session-based command gets the command's generic failure message, because `handleCommandError` swallows the worker stub's error](lessons/handle-command-error-hides-the-worker-stub-error.md)
- [A page render and the server action it calls are two traces, so group by the request that issued the entry, not by the page](lessons/a-page-render-and-its-server-action-are-two-traces.md)
- [`headers()` is async in Next 16, so a synchronous probe cannot read the request cookie; resolve the session where the code is already async](lessons/headers-is-async-so-a-synchronous-probe-cannot-read-the-cookie.md)

### data

- [Prisma 7 runs an `upsert` with an empty `update` as a read and an insert, so concurrent first writers fail with `P2002`](lessons/prisma-upsert-with-an-empty-update-races-on-postgres.md)

### mcp

- [An MCP client asks the authorization server only for the scopes named in the 401 challenge, so a write scope missing from `WWW-Authenticate` is never granted](lessons/mcp-clients-request-only-the-scopes-of-the-401-challenge.md)
- [The better-auth OAuth provider serves OpenID discovery only when `openid` is a configured scope; without it the exported metadata helper throws and the route answers 500](lessons/oidc-discovery-needs-the-openid-scope.md)
- [An `@modelcontextprotocol/client` 2.x client speaks the 2025 `initialize` handshake unless it opts into negotiation, so an MCP server that rejects legacy traffic rejects the SDK default](lessons/mcp-sdk-v2-clients-default-to-the-legacy-handshake.md)
- [During an OAuth sign-in the better-auth client navigates to the returned URL by itself, so a sign-in form that also pushes `/dashboard` races it and drops the authorization](lessons/the-oauth-sign-in-response-navigates-by-itself.md)
- [The OAuth token models reference `Session`, which has no `wa:relations` region; drop that Prisma relation in the module schema, the better-auth schema check still passes](lessons/oauth-token-tables-need-no-session-relation.md)

### deploy

- [Compose interpolates every service, even one behind an inactive profile, so a `${VAR:?}` in a profile service stops installs that never use it](lessons/compose-interpolates-services-outside-the-active-profile.md)
- [A worker bundled with its npm packages, Prisma 7 runtime included, runs without `node_modules`; keep only native and optional modules external](lessons/a-fully-bundled-worker-needs-no-node-modules.md)
- [`docker stop` kills the worker after 10 seconds and its in-flight job stays locked until it stalls; give the worker a 30-second grace period](lessons/docker-stop-kills-an-in-flight-job-after-ten-seconds.md)

### dependencies

- [A caret range like `^1.6.26` can already resolve to 1.7.x, so read the lockfile to learn which version actually runs](lessons/a-caret-range-already-runs-the-next-minor.md)
- [Since better-auth 1.7.3 a schema mismatch rejects sign-in at runtime, in production too; a plugin with tables fails at login, not at build](lessons/better-auth-checks-the-prisma-schema-at-startup.md)
- [npm keeps a workspace link from a copied lockfile even when the folder is gone, so a project lockfile must not list kit-only workspaces](lessons/npm-keeps-a-lockfile-workspace-link-to-a-missing-folder.md)
- [npm accepts a hand-written lockfile entry without `integrity` and never adds it later, so let npm write lockfile entries](lessons/npm-never-adds-integrity-to-a-hand-written-lockfile-entry.md)
- [The pinned npm rewrites unrelated lockfile entries (it drops `libc` from `@next/swc-linux-*`); restore them to keep the diff about your change](lessons/pinned-npm-drops-libc-fields-from-the-lockfile.md)
- [BullMQ 6 makes `ioredis` a peer dependency and today resolves `ioredis` 6; pin both in the manifest](lessons/bullmq-6-makes-ioredis-a-peer-dependency.md)

### frontend

- [Next.js 16 renders `[locale]/not-found.tsx` for unknown paths without a `[locale]/[...rest]` catch-all, and the catch-all blocks other catch-alls](lessons/next-renders-the-locale-not-found-without-a-catch-all.md)
- [A webpack alias does not apply to an `@/` specifier, so the production stub of the dev console client must be set for each bundler and proved by scanning the build](lessons/a-webpack-alias-does-not-apply-to-an-at-specifier.md)
- [Editing `next.config.ts` restarts the dev server and drops an in-memory buffer, so a developer tool needs an epoch the client can notice](lessons/editing-next-config-restarts-the-dev-server-and-drops-an-in-memory-buffer.md)
