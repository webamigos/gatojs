# The dev console

After reading this you will know:

- what the console shows and how to open it;
- how to turn it off for yourself or for the project;
- why it is never in a production build, and how that is checked;
- what it never collects and how it redacts what it does;
- what the pop-out does and what "Pause view" pauses.

Writing a tab for your own module is in [`21b-dev-console-usage.md`](21b-dev-console-usage.md). The decision is
[ADR-79](adrs/79-the-dev-console-is-development-only-and-the-production-build-replaces-its-client-with-a-stub.md).

Sources:

- `src/features/devtools/` (`module.ts`, `env.ts`, `services/`, `client/`, `contracts/`), `src/shared/lib/devtools/`,
  `src/shared/lib/redaction/`, `src/app/api/gato/devtools/`, `src/app/[locale]/gato-devtools/`
- `scripts/check-devtools-stripped.ts`, `scripts/lib/check-devtools-stripped.ts`
- `docs/specs/2026-11-29-dev-console.md`, `docs/plans/2026-12-04-dev-console.md`

## What it shows

Run `npm run dev` with `TARGET_ENV=local` (the default in `.env.example`). A GatoJS button appears in a corner of every page. Click
it or press `Alt+Shift+G` (change it under Settings; the shortcut is ignored inside form fields). The panel has one tab per kind of
record, and each tab filters to the page you are looking at until you switch "This page only" off:

| Tab         | What you see                                                                                                                                                                                             |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Commands    | each `runCommand` call with its steps (guards, confirmation, `before` hooks, the handler), the result, its error `code` (ADR-88) and its duration                                                        |
| Events      | each event emitted, the subscribers that ran, which failed, which were queued, and why an event was rejected                                                                                             |
| Context     | the latest `getOrgContext()` result, feature flags, which environment variables are present (never their values), and the guard state: suspension, the session gate, the number of active administrators |
| Permissions | each permission check with the reason it was allowed or denied                                                                                                                                           |
| Database    | each Prisma query with its duration, the tenant-scope refusals and bypasses; hints for a possible N+1 and for slow queries                                                                               |
| Requests    | each request with its method, route, status and duration, and the entries that belong to it                                                                                                              |
| Logs        | the server logs of the request                                                                                                                                                                           |
| Modules     | the installed modules, their versions, `requiresCore` compatibility, the core version, `gatoFormat`, `TARGET_ENV` and which providers are configured (names and presence only)                           |
| Slots       | each slot, its contributions in order, and the overrides applied                                                                                                                                         |
| Settings    | the shortcut, hiding the floating button, the "this page only" filter                                                                                                                                    |

Installed modules add their tabs before Settings: Jobs (enqueued jobs and queue counts), Mail (sent mail with a preview), Services
(calls of external services) and MCP (tool calls of AI apps: tool, app, scope, organization, outcome and time, never the arguments or
the result). Your modules can add their own ([`21b`](21b-dev-console-usage.md#a-tab-for-your-module)). Work done by the jobs worker is not
in the console: look at the worker's terminal.

The panel can be maximised, resized and cleared. "Pause view" freezes what the panel shows; the stream keeps filling the buffer, and
"Resume view" shows what arrived. A tab that fails to render shows its error and leaves the rest of the panel working. A malformed
entry is skipped, never thrown at the tab.

### The pop-out

The pop-out button opens `/gato-devtools` in its own window (`popup,width=1100,height=640`, named `gato-devtools`, so a second click
focuses it). It has the same tabs as the panel, without "This page only". While it is open the docked panel closes and the button shows a "popped out" state. The pop-out opens its own stream, so
reloading the app tab does not stop it. Entries recorded in the browser (slots, client overrides) reach it over
`BroadcastChannel("gato-devtools")`; the pop-out drops a message from another epoch or with an unknown shape and redacts the entry
again on receipt. If the browser blocks the window the panel says "Pop-up blocked".

## Turning it off

| To                                                        | Do                                                                               |
| --------------------------------------------------------- | -------------------------------------------------------------------------------- |
| switch it off for you only                                | `GATO_DEVTOOLS=false` in your `.env.local`                                       |
| switch it off for the project                             | `modules.devtools.enabled: false` in `src/gato.config.ts`                        |
| remove only the floating mount                            | `modules.app.slots["app.root"]["devtools.console"]: null`                        |
| switch it on in a dev server against another `TARGET_ENV` | `GATO_DEVTOOLS=true`                                                             |
| show SQL parameters                                       | `GATO_DEVTOOLS_SQL_PARAMS=true` (they can contain personal data; off by default) |

Unset, `GATO_DEVTOOLS` means "on when `TARGET_ENV` is `local`". `true` can turn the console on only in a development server: in a built
server nothing turns it on.

## Why it is never in production

Next.js inlines `process.env.NODE_ENV`, so the first condition of `isDevtoolsEnabled()` is false in every `next build`. On top of
that:

- The whole client is behind one specifier, `@/features/devtools/client`. In a production build `next.config.ts` aliases it to a stub
  that renders `null`. A runtime `if` would not be enough: a lazy `import()` is still compiled into the browser bundle.
- The `app.root` contribution returns `null` outside development.
- Every route under `/api/gato/devtools/*` and the page `/gato-devtools` answer `404` unless the console is enabled. In a development
  server they also check the `Host` header, `Sec-Fetch-Site` and a session cookie, and send no CORS headers.
- `npm run check:devtools-stripped` runs after every `npm run build` (the `postbuild` script, so also in the image build). It scans
  `.next/static` and `.next/server` for the console's client marker and for its source files in source maps, and it must find the
  stub's marker first: a scan that cannot see the stub reports a failure instead of a clean build.

The image published by `docker/` and the self-hosted stack therefore contain no console code and no console endpoints
([`self-hosting.md`](self-hosting.md#environment-target_env)).

## Privacy

Entries live in memory in the dev server, per session. The session is an `HttpOnly`, `SameSite=Strict` cookie created in development
only; your browser sees your requests, and a teammate on the same dev server sees theirs. Entries from a request without the cookie
(`curl`, an API client) are shown only to requests from a loopback address, flagged "unattributed". Restarting the dev server clears
the buffer; entries recorded in the browser are kept.

Never collected:

- request and response bodies of `/api/auth/*`;
- cookies, and headers other than the method, the path, `content-type`, `next-action`, `next-url` and the path of `referer`;
- values of environment variables (the Context tab shows only whether a name is set, plus `TARGET_ENV`, `NODE_ENV` and boolean flags);
- SQL parameters, unless `GATO_DEVTOOLS_SQL_PARAMS=true`;
- file contents of uploads;
- the console's own traffic under `/api/gato/devtools`.

Redaction runs before an entry enters the buffer (`src/shared/lib/redaction/`):

- a key containing `password`, `secret`, `token`, `apikey`, `authorization`, `cookie`, `session`, `privatekey` or `hashedkey`
  (compared lower-cased, without `_` and `-`) becomes `"[REDACTED]"` at any depth;
- a string equal to the value of a secret-named environment variable or of `DATABASE_URL` becomes `"[REDACTED:<NAME>]"`;
  credentials in a URL and JWT-shaped strings are replaced;
- depth is limited to 6, arrays to 50 items, strings to 2 000 characters (the HTML of a mail: 24 000) and an entry to 32 KB.

The console has no write path: it creates a session and clears your own buffer, and calls no command. The one database read it makes
is the guard state in the Context tab, through `getOrgContext()`.

## Checking it yourself

- `npm run build` fails when the console reaches the build (`check:devtools-stripped` runs in `postbuild`).
- `npm run test:e2e` asserts that no console button exists and that `/api/gato/devtools/snapshot` answers `404` on the built
  servers; the `dev-console` Playwright project drives the panel in a development server (task T16 of the plan).
- The suite runs with a 15 s Vitest timeout, because it shares the machine with other worktrees.
