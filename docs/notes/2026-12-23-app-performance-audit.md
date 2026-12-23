# App performance audit, 2026-12-23

What can GatoJS improve in the finished apps? Next.js itself is out of scope. Measured on 0.129.1 (Next.js 16.5.3, Prisma 7.10.1, better-auth 1.7.31, PostgreSQL 16). This is research: no code changed on this branch.

## Summary

1. **Users and members lists have no limit.** With 5,000 users the admin list is a 28 MB page and takes 2.2 s. With 50 rows: 0.36 MB, 46 ms.
2. **After 5 minutes every page reads the session 3 to 5 times.** The dashboard goes from 6 to 12 queries. Reading the session once and running the shell queries side by side gives 5 queries, also after 5 minutes.
3. **The sidebar icons cost 52 KB of gzip JavaScript on every app page** and 1,688 extra files in the build. Eight static imports remove both.
4. **The cookie banner puts Zod on every page:** 31 KB gzip on the pages that do not need Zod for a form.
5. **All messages of all modules go to the browser on every full page load:** 10.5 KB of the 17 KB gzip HTML.

## Method

- Production build, `node .next/standalone/server.js`, one process, `MULTI_ORG=true`, Redis on, own database.
- SQL per page: `log_min_duration_statement = 0` on the test database only, read from the PostgreSQL log, 5 runs per page. Every run gave the same count.
- "Fresh" is a sign-in less than 5 minutes old. "Expired" has no valid session cookie cache. A test with a really old cookie (18 minutes) gave the same counts.
- Network distance: a small TCP proxy adds delay between the app and the database. The measured round trip is 23.5 ms. This shows how many queries wait for each other, and it hardly depends on machine load. It exaggerates the milliseconds: in one data centre a round trip is often about 1 ms or less.
- Small data: 23 users, 6 organizations. Large data: one organization with 200,000 audit logs, 50,000 webhook deliveries and 5,002 members, plus 500 small organizations.
- CPU: process CPU time divided by requests, 5 groups per page.
- The machine was shared and busy. The 1-minute load average was 8 to 30 in most runs and 45 to 67 in the last CPU comparison. Trust counts, bytes and buffers. Treat milliseconds and CPU as approximate.
- "Tried" means a temporary patch and a new production build, or a direct query. The patches were experiments: tests were not run on them.

## 1. Database per page

Small data, global admin. DB time is parse, bind and execute together.

| Page                         | Queries, fresh | Queries, expired | Page's own queries | DB time, fresh |
| ---------------------------- | -------------: | ---------------: | -----------------: | -------------: |
| Dashboard                    |              6 |               12 |                  0 |         1.4 ms |
| Organization settings        |              7 |               11 |                  1 |         1.6 ms |
| Users (admin)                |              8 |               12 |                  2 |         1.4 ms |
| Members (organization owner) |             10 |     not measured |                  4 |         2.0 ms |
| Audit log                    |             10 |               14 |                  4 |         2.5 ms |
| API keys                     |              8 |               12 |                  2 |         1.9 ms |
| Webhooks list                |              7 |               11 |                  1 |         1.5 ms |
| Webhook detail               |              9 |               13 |                  3 |         2.3 ms |
| Admin jobs                   |              9 |               13 |                  3 |         2.6 ms |
| Account                      |              7 |               15 |                  1 |         1.4 ms |

There is no uploads page in the app, only API routes, so it was not measured.

The shell always costs 6 queries, one after another: session, user, member, organization timezone, memberships for the switcher, organization names for the switcher. Module access and permission checks need no SQL.

Causes:

- `getOrgContext()` reads the session once per request (`cache()` in `request-auth.ts`). `readSession()` in `helpers.ts` and `getSwitchableOrganizationsQuery()` do not use that result. They call `auth.api.getSession()` again and rely on the 5-minute cookie cache.
- A page render cannot set cookies, and no client code calls `get-session`. So the cookie cache is not renewed by normal browsing. After 5 minutes the extra reads all go to the database.
- The layout waits for the organization context before it starts the switcher query.
- Prisma loads a relation with a second query, which adds a round trip.

There are no duplicate queries while the cookie cache is fresh. A click on a sidebar link does not run the switcher query again (4 to 5 SELECTs were seen). Sidebar prefetch makes 18 small requests (30 KB) and no SQL.

### Tried: a cheaper shell

Dashboard with a 23.5 ms round trip to the database:

| Version                                                                           | Queries | Time to first byte |
| --------------------------------------------------------------------------------- | ------: | -----------------: |
| Today, expired cookie cache                                                       |      12 |             246 ms |
| Today, fresh cookie cache                                                         |       6 |             164 ms |
| A: one session read, switcher parallel to context, member and timezone parallel   |       5 |        82 to 91 ms |
| B: A plus database joins (`relationJoins`, better-auth `advanced.database.joins`) |       4 |              61 ms |

With B, API keys goes from 8 to 5 queries, the audit log from 10 to 7 and the webhook detail from 9 to 6. CPU per request did not change measurably with B.

## 2. Large data

| Query                                          | Result on large data                     | Verdict                                    |
| ---------------------------------------------- | ---------------------------------------- | ------------------------------------------ |
| Audit log, page 1                              | 14 buffers, 0.3 ms                       | Good index                                 |
| Audit log, page 8,000                          | 13,166 buffers, 818 ms with a cold cache | Offset reads every row before the page     |
| Audit log `count(*)`                           | 167 buffers, 12.5 ms, on every view      | Grows with the organization                |
| Same count, stopped at 10,001                  | 16 buffers, 3.4 ms                       | Fixed limit                                |
| Audit log actor filter                         | 15,090 buffers, 6.7 ms                   | One index lookup per user of the whole app |
| Same, recursive index scan                     | 1,194 buffers, 4.1 ms                    | Needs raw SQL                              |
| Sort audit log by action                       | 9,598 buffers, 23 ms                     | Full scan; fine at this size               |
| Webhook deliveries, first page                 | 7 buffers, 0.05 ms                       | Good                                       |
| Webhook deliveries, "load older" at row 39,000 | 8.3 ms                                   | Reads all newer rows                       |
| Same, with `createdAt <= cursor`               | 0.9 ms, same rows                        | Simple fix                                 |
| Delete one user                                | 253 ms, of which 187 ms in `audit_logs`  | No index starts with `user_id`             |
| Same, with an index on `audit_logs(user_id)`   | 1.4 ms                                   | Second run, so the cache was warmer        |
| All users, all members                         | 5,000 rows, no `LIMIT`                   | See below                                  |

There is no text search in SQL today. An `ILIKE` over 5,000 users took 4.6 ms, so a new user search needs no special index at this size.

The delivery fix has a trap: a JavaScript date has milliseconds and PostgreSQL keeps microseconds. The first version, without rounding up, returned different rows. Adding 1 ms to the bound gave the same rows.

### Users and members

`getUserAccountsQuery()` returns every user of the app. `getOrganizationMembersQuery()` returns every member. The server renders every row, then sends the same data again for the browser.

| 5,000 users          |      HTML | TTFB p50, 1 connection |    TTFB p50, 10 connections |
| -------------------- | --------: | ---------------------: | --------------------------: |
| Admin users, today   | 28,475 KB |               2,152 ms | connection reset, no result |
| Admin users, 50 rows |    358 KB |                  46 ms |                      386 ms |
| Members, today       | 17,022 KB |                 948 ms |                    6,503 ms |
| Members, 50 rows     |    246 KB |                  24 ms |                      158 ms |

This affects everyone, not only the admin. During the admin test the server process grew to 2.2 GB, and `/api/healthcheck` did not answer within 5 seconds. A health check with a short timeout could restart the app. We did not find the cause of the connection reset; the process stayed alive.

Also without a limit, but small in practice: the switcher list for a superadmin (501 organizations made the dashboard 114 KB instead of 69 KB), API keys and webhook endpoints.

## 3. Cost of GatoJS in a request

Time to first byte, large data for the audit log, small data for the rest. Load 13 to 22.

| Page                  | 1 connection p50 / p95 | 10 connections p50 / p95 |    CPU per request |
| --------------------- | ---------------------: | -----------------------: | -----------------: |
| Dashboard             |             14 / 28 ms |              73 / 100 ms |               8 ms |
| Organization settings |             36 / 57 ms |             343 / 521 ms |              30 ms |
| Users (24 users)      |             31 / 45 ms |             202 / 332 ms |              22 ms |
| Audit log             |             19 / 35 ms |             105 / 128 ms | 12 ms (small data) |
| API keys              |             16 / 26 ms |             124 / 244 ms |              10 ms |
| Webhooks list         |             25 / 70 ms |              70 / 122 ms |              11 ms |
| Webhook detail        |             21 / 31 ms |             138 / 202 ms |              18 ms |
| Admin jobs            |             23 / 30 ms |             149 / 190 ms |              17 ms |
| Account               |             13 / 23 ms |               80 / 91 ms |              10 ms |

- **Tenant scope guard: cheap.** With a stub driver a query costs 15.4 µs of CPU without extensions, 20.0 µs with the tenant guard and 22.7 µs with both GatoJS extensions. An empty extension already costs 19.3 µs. Inside an organization job it is 24.1 µs. That is under 0.1 ms per page.
- **Proxy: cheap.** A prefetch request, which goes through the proxy and returns a stored tree, costs 1.1 ms of CPU in total.
- **Session from the cookie cache:** 1.4 ms of CPU for the whole HTTP request.
- **Organization settings is the slowest small page.** `timezoneOptions()` creates one `Intl.DateTimeFormat` per timezone on every request. Tried: keep the list for 15 minutes. CPU went from 33 ms to 11 ms per request.
- The rest of the CPU is mostly React rendering. The profile shows no other GatoJS hot spot.

## 4. JavaScript and HTML

First-load JavaScript per route, gzip, without the 39 KB legacy polyfill file that modern browsers skip:

| Route                 |  Today | Static icons | Also without Zod in the cookie banner |
| --------------------- | -----: | -----------: | ------------------------------------: |
| Dashboard             | 373 KB |       321 KB |                                283 KB |
| Users                 | 433 KB |       381 KB |                                373 KB |
| Audit log             | 407 KB |       355 KB |                                347 KB |
| Organization settings | 393 KB |       342 KB |                                304 KB |
| Webhooks list         | 412 KB |       360 KB |                                322 KB |
| Sign-in               | 280 KB |       280 KB |                                272 KB |
| Privacy               | 254 KB |       254 KB |                                216 KB |

- **Icons.** `app-sidebar.tsx` uses `DynamicIcon` from `lucide-react/dynamic`. It carries a loader for every icon in the library. The build has 1,728 JavaScript files; with static imports it has 40.
- **Zod.** Two small changes saved 6 to 7 KB: `gato-config-auth.ts` imported the whole `@gatojs/env`, and `modules.client.generated.ts` carried the sign-up field definitions. The other 31 KB come from the cookie banner in the `app.root` slot, through `consent.schemas.ts` and `legal-config.schemas.ts`. The trial used a stub instead of real validation, so a real version will save slightly less.
- **Messages.** Every full load sends 34.8 KB of messages (10.5 KB gzip), including mail texts and modules the user cannot open. Tried on the dashboard: only the needed keys, 6.5 KB (2.6 KB gzip), and the HTML went from 68 to 42 KB. The root `not-found.tsx` has its own provider and is part of every page, so it needs the same change.
- In a browser, a full dashboard load went from 391 KB to 294 KB of JavaScript and from 48 to 40 requests with all changes.
- The biggest parts of the dashboard bundle are Next.js and React, then `@base-ui/react` (47 KB), Zod (34 KB) and better-auth (about 20 KB with helpers). There is no chart library in the first load.
- The developer console is not in the production bundle. Only a CSS variable name and the route name remain, and the postbuild check passes.
- Webhook detail is 321 KB of HTML for 48 rows, because button class names repeat. It is only 25 KB after gzip, so it is not a priority.

## 5. Development server

`next dev`, 5 runs each, load 28 to 72, so these are upper limits. Medians, cold / warm: ready 1.2 / 1.2 s; first `/sign-in` 13.1 / 5.0 s; then `/dashboard` 7.2 / 2.4 s; then `/users` 14.3 / 5.6 s. The users page includes about 4 to 5 s of rendering 5,000 rows, so it is not a pure compile time.

## Ranked improvements

| #   | Change                                                                  | Gain                                                      | Effort                   | Risk                                                                                                                                                   |
| --- | ----------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Server-side pages, search and sorting for users and members             | 28 MB → 0.36 MB; 2.2 s → 46 ms at 5,000 users             | Medium to large          | Medium. Sorting and the "suspended" filter work in the browser today and must move to the server. Keep the admin check and the `organizationId` filter |
| 2   | One session read per request; parallel shell queries                    | 12 → 5 queries; 246 → about 85 ms at a 23.5 ms round trip | Small                    | Low, see below                                                                                                                                         |
| 3   | Static sidebar icons, imports written by `gato generate`                | −52 KB gzip on app pages; 1,728 → 40 files                | Small to medium          | Low. Module and project icons are strings, so the generator must check the names                                                                       |
| 4   | Cookie banner without Zod in the browser                                | −31 KB gzip on simple pages, also public ones             | Small                    | Low. The cookie is untrusted input: keep strict checks and their tests                                                                                 |
| 5   | Index on `audit_logs(user_id)`                                          | User delete 253 → 1.4 ms at 200,000 rows                  | Small, needs a migration | Low. One more index to write per audit entry                                                                                                           |
| 6   | Cache the timezone options                                              | 33 → 11 ms CPU on organization settings                   | Very small               | Low. Offsets change with daylight saving, so keep the cache short                                                                                      |
| 7   | Date bound in the webhook delivery cursor                               | 8.3 → 0.9 ms at row 39,000                                | Very small               | Low. Round the bound up by 1 ms                                                                                                                        |
| 8   | Send only the needed messages                                           | About −8 KB gzip per full load                            | Medium                   | Medium. A missing key shows a raw key. Needs a rule per module and a test                                                                              |
| 9   | Audit log: stop the count at a limit, load actors when the filter opens | Count 12.5 → 3.4 ms; about 7 ms less for actors           | Medium                   | Low. The UI must show "10,000+"                                                                                                                        |
| 10  | Database joins                                                          | 5 → 4 queries on the dashboard, 7 → 5 on API keys         | Small                    | Medium. `relationJoins` is a Prisma preview feature. Wait for a stable release or make it opt-in                                                       |

### Is the shell change safe?

- `readAuthoritativeSession()` always reads the database. Using it everywhere makes the shell **fresher**: today the name and the impersonation banner can come from a cookie up to 5 minutes old. Bans and sign-outs work at least as fast as now.
- Do not go the other way. Using the cookie cache or a shared cache in `getOrgContext()` would save 2 queries, but it would delay revocation, bans and organization switching by up to 5 minutes.
- The result is kept per request only, never between users. After a change of session, commands already call `forgetRequestAuth()`; new ones must do the same.
- The switcher query filters by the signed-in `userId`. The timezone is read for the active organization in parallel with the membership check, and is used only after that check passes.
- Joins do not change the arguments that the tenant guard checks.

## Tried and not recommended

- **Named prepared statements** (`statementNameGenerator`): saves about 0.4 ms per page, but PostgreSQL then picks one general plan. Audit log execution went from 17 to 57 ms, because one organization is much larger than the others.
- **One `loading.tsx` for the whole app:** missing or forbidden pages then answer 200 instead of 404. The first byte did not come earlier, because the layout still waits for its data.
- **Loading the auth client only on click:** no change in size. Something else still pulls it in.

## Good as it is

- Main list indexes, webhook delivery pages (keyset, 50 rows) and audit log pruning (by organization, in batches).
- Tenant guard, proxy, module access and permission checks.
- Database time on small data: 1 to 3 ms per page.
- Prefetch without SQL, no developer console code in production.

## Not checked

- A business app with 1 million records (DEV-1072).
- Real hosting, several server processes, a connection pooler, a CDN, slow phones or networks.
- Writes, background jobs, webhook sending, uploads and the API with keys.
- Core Web Vitals. CPU on pages other than the dashboard with all patches together: the message trial removed keys those pages need, so those numbers are not valid.
- Tests, lint and typecheck of tests on the trial patches.
