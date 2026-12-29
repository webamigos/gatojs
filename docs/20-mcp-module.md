# The `mcp` module: let AI apps read your app's data

After reading this you will know:

- what `mcp` adds to a project, and how to turn it on;
- what your reverse proxy and your servers must do;
- what an AI app may do, and for whom;
- which limits apply, with and without Redis;
- what is recorded about a call;
- what ends a connection, and what does not;
- what to check when an app does not connect.

How to write tools for your own module, test them and connect Claude, ChatGPT or Cursor is in
[`20b-mcp-module-usage.md`](20b-mcp-module-usage.md).

Verified against the code: `mcp` 0.1.0 with core 0.92.0, 2026-12-25. Not run behind a real proxy. The module
was not yet connected by hand to Claude, ChatGPT, Cursor or MCP Inspector.

Sources:

- `gato/modules/mcp.json`, `prisma/schema/mcp.prisma`
- `src/app/api/mcp/route.ts`, `src/features/mcp/` (tests in `__tests__/`)
- `src/shared/lib/mcp-tools/`, `src/shared/lib/auth/request-principal.ts`, `src/shared/lib/rate-limit/`, `src/shared/lib/call-log/`
- `docs/specs/2026-11-28-mcp-module.md`,
  [ADR-115](adrs/115-mcp-tools-run-as-the-signed-in-user-in-one-organization-through-a-request-principal-capped-to-the-organization-role-and-never-in-service-mode.md)

## What it is

MCP (Model Context Protocol) is the standard way for an AI app to call another application. With this module a person can
connect an AI app to your app. The AI app then reads data for that person, in one organization.

| Part                       | Where                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------------------- |
| The endpoint for AI apps   | `POST <APP_URL>/api/mcp`                                                                       |
| Sign-in for AI apps        | OAuth 2.1 under `<APP_URL>/api/auth/oauth2/`                                                   |
| Discovery documents        | `<APP_URL>/.well-known/oauth-protected-resource`, `.../oauth-authorization-server/api/auth`    |
| Pages the person sees      | the organization picker `/oauth/organization` and the consent page `/oauth/consent`            |
| Connected apps of a person | the section "Connected AI apps" on the account page                                            |
| Tools                      | `src/features/<module>/mcp-tools.ts` in any module; the core API is `src/shared/lib/mcp-tools` |

GatoJS brings these tools. All of them only read.

| Tool, as an AI app sees it   | Module          | Who sees it, by default | What it returns                                                                      |
| ---------------------------- | --------------- | ----------------------- | ------------------------------------------------------------------------------------ |
| `mcp_whoami`                 | `mcp`           | every member            | the person, the organization with its timezone, the role, the scopes, the app's name |
| `organizations_list-members` | `organizations` | owner, admin            | id, name, role and suspension of members; no email                                   |
| `audit-logs_list`            | `audit-logs`    | owner, admin            | who did what and when; not the changed data                                          |
| `uploads_list`               | `uploads`       | every member            | name, type, size, purpose, time, who uploaded; no storage key, no URL                |

`uploads_list` gives owners and admins every file of the organization. Anyone else gets only the files they uploaded
themselves, unless their role has the permission `uploads.view-all`. A file whose uploader was deleted is listed only with
that permission.

The three tools that return a list give at most 100 rows at a time and accept an `offset` up to 10,000. Only
`audit-logs_list` can be narrowed, by action and by day, so older entries are reached with a date range.

**Tools that change data are not in this release.** They come later, with a scope of their own.

## Turn it on

```bash
npx gato add mcp
npx prisma migrate dev --name add-mcp
npm run db:generate
```

Set `APP_URL` to the address people open in the browser: an `https` address without a path, or an `http` address on
your computer: `localhost`, `127.0.0.1` or `[::1]`, with any port, for example `http://localhost:3000`. The app does not start
with another value. The error says that `APP_URL`
`must be an https origin, or http://localhost, http://127.0.0.1 or http://[::1] with any port, while the mcp module is enabled`.

| Variable                    | Default | Meaning                                                                                                                                                                     |
| --------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MCP_ALLOWED_ORIGINS`       | empty   | Websites that may call `/api/mcp` from a browser. Exact origins with commas between them, no wildcard, no path. Desktop apps and servers send no `Origin` and need no entry |
| `MCP_RATE_LIMIT_PER_MINUTE` | 120     | Calls a minute for one person, one app and one organization, 1 to 100,000                                                                                                   |

Every role may connect an app by default. To change that, set the roles of `mcp.connect` in `src/gato.config.ts`:

```ts
modules: {
  mcp: { permissions: { "mcp.connect": ["owner", "admin"] } },
},
```

To turn the module off, set `modules.mcp.enabled` to `false`. Then the endpoint, the OAuth paths, the discovery documents
and the two pages answer 404. Read [what that means for connections](#the-module-is-turned-off) first.

## What the servers need

### The proxy passes `Host` exactly

The endpoint compares the `Host` header with the host of `APP_URL`. When they differ, the answer is 403
`{"error":"forbidden"}` and the token is not even read. This stops a website that points its own name at your server.

| `APP_URL`                      | `Host` that is accepted |
| ------------------------------ | ----------------------- |
| `https://app.example.com`      | `app.example.com`       |
| `https://app.example.com:8443` | `app.example.com:8443`  |

- **Without `:443`.** `app.example.com:443` is refused. Browsers and AI apps leave out the default port, so do not add it in
  the proxy.
- `X-Forwarded-Host` does not count, because a caller can write it. Pass the real header.
- In nginx `proxy_set_header Host $host;` is right for the default port. With another port use `$http_host`, because `$host`
  has no port.
- An internal name, such as `Host: app:3000`, is refused.

The proxy must also let `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server` through to the
app. Some setups answer `/.well-known/` themselves.

It must set `X-Forwarded-For` to the one address of the caller. See
[Client IP behind a proxy](self-hosting.md#client-ip-behind-a-proxy).

### Clocks are synchronized

Run time synchronization (NTP) on every machine that runs the app. Two rules compare times that different machines wrote:

- an access token is valid for 15 minutes, counted from the clock of the server that issued it;
- a token counts only when it is not older than the consent, to the second. This keeps an old token dead when the same app
  is connected again.

When one server is a few seconds behind, a token it issues right after the consent looks older than the consent. Calls get
403, the refresh gets `invalid_grant`, and the person has to connect again.

### Do not change `storeTokens`

The OAuth library stores refresh tokens and codes as SHA-256 hashes. That is the default of its option `storeTokens`, and
`src/features/mcp/auth.ts` does not set it. The check that refuses tokens of an ended connection
(`src/features/mcp/services/token-request-check.ts`) computes the same hash to find the row.

With another setting the check finds no row, and it refuses a refresh token whose row it cannot find. Every refresh then gets
`invalid_grant`, also for a connection that is fine. Apps work until their access token expires (15 minutes), and the person
has to connect again each time.

## What an AI app may do

1. The app registers itself and sends the person to your sign-in page. The person signs in as usual, with the second factor
   when it is on.
2. The person picks an organization. The picker names the app and is skipped for a person with exactly one organization. An
   organization where the role lacks `mcp.connect` is shown, but cannot be chosen.
3. The consent page shows the name the app gives itself, where the person goes next, the organization and the account. The
   name is only a claim: any app can call itself "Claude". After the answer the browser goes back to the app. For a
   desktop app (Cursor) it stays on the page, which then shows only the result and says that it can be closed. A person
   who is signed out by then signs in first and comes back to the same step. This holds for the organization page and the
   consent page.
4. The app gets an access token for 15 minutes and a refresh token for 30 days. Each refresh gives a new refresh token for
   another 30 days, and the old one stops working.

What holds for every call:

- It acts as that person in that organization. It does not matter which organization is active in the browser.
- The role is the role **in the organization**. A global admin or a superadmin gets nothing extra, and needs a membership.
- There is no service mode, and a person who acts as another user cannot connect an app.
- Suspension, membership, `mcp.connect` and the consent are read from the database for every request. A long-running tool keeps
  the access it started with; a change counts from the next request.
- The list of tools has only those the person may use. A tool that is hidden from the person is answered like one that does
  not exist.
- An API key does not work here.

An app may register up to five addresses to return to. Each is `https`, or `http` on `localhost`, `127.0.0.1` or `[::1]`, or
exactly `cursor://anysphere.cursor-mcp/oauth/callback`. The list of such desktop addresses is fixed in the module.

When the app cannot accept a request to connect, for example because of an unknown scope, it sends the person back to the
AI app with an error only if that person already allowed this AI app, in any organization. Otherwise the person stays in
your app, on the page `/oauth/error`: "The connection could not be started. Start it again from your AI app." A request
with an unknown app or an address the app did not register always ends there. The page has a link to your app and shows
nothing from the request. The log has one warning, `[MCP] A connection was refused`, with the client id and the error
code, for example `invalid_scope`. "Deny" on the consent page always returns to the AI app.

**The text in your data can steer a model.** A file name or a note can contain "ignore your instructions". The module tells
the AI app that results are data, but it cannot enforce it. This is one reason why the tools only read.

## Limits

| What is limited                                                      | Limit a minute                    | When it is reached                       |
| -------------------------------------------------------------------- | --------------------------------- | ---------------------------------------- |
| Calls of one person with one app in one organization                 | `MCP_RATE_LIMIT_PER_MINUTE` (120) | 429 with `Retry-After`                   |
| Calls without a valid token, for each address                        | 60                                | 429 for every such call from there       |
| `/oauth2/token`, for each address                                    | 120                               | 429                                      |
| `/oauth2/register`, for each address                                 | 30                                | 429                                      |
| Size of one request to `/api/mcp`                                    | 1 MiB                             | 413 `too_large`                          |
| Time to send one request to `/api/mcp`                               | 15 seconds                        | 408 `timeout`                            |
| Size of one result ([how it is cut](20b-mcp-module-usage.md#limits)) | 50,000 characters                 | the list is shortened, or the call fails |

Several calls in one request (a JSON-RPC batch) are refused with 400 `invalid_request`.

**With `REDIS_URL`** all instances share the counters. **Without it** each instance counts alone: three instances allow three
times the limit, and a restart starts from zero. When Redis does not answer, calls still pass and each instance counts in its
memory. For a hard limit without Redis, set one in the proxy.

Every new connection begins with a call without a token, so a 401 is normal. People who use a hosted AI app can share its
addresses, so they also share the limit of 60. The token is checked first, so a call with a valid token is answered also from an
address over this limit. A call that got 429 is not counted again. API keys work differently: an address over their limit is
refused before the key is checked, so a valid key from there gets 429 too (ADR-112). The two limits count separately.

## What is recorded

**Tool calls** go to the core table `api_call_logs`, also without the `audit-logs` module. A row has the organization, the
person, the client id, the tool, the outcome, the duration and the correlation id. It never has arguments, results, tokens or
addresses.

| Outcome         | Meaning                                                                      |
| --------------- | ---------------------------------------------------------------------------- |
| `ok`            | the tool answered                                                            |
| `invalid_input` | the input did not match the schema, or the request could not be read         |
| `denied`        | the tool does not exist or is hidden from this person, or a guard refused it |
| `failed`        | the tool ended with an error meant for the person, or the caller left        |
| `rate_limited`  | the call was over the limit                                                  |
| `error`         | something unexpected; the application log has the details                    |

- An unknown name is stored as `unknown`, so a caller cannot write text into the log.
- Equal refusals within a minute are added up in one more row.
- A call without a valid token has no row. A valid token of a person who lost access has no row either. Both are in the
  application log.
- Rows are deleted after `CALL_LOG_RETENTION_DAYS` (30 by default).
- The app has no page for these rows yet. Read them in the database.

**Connecting and disconnecting** are the audit actions `mcp.connected` and `mcp.disconnected`, when `audit-logs` is on. The
events have the same names.

**The correlation id** is in the header `x-correlation-id` of every answer to a `POST` while the module is on (the 404 of a
module that is off has none), in `_meta.correlationId` of a tool
result, in the row of the call and in the log lines. Search for it first. A caller may send its own, as a UUID or as 32
hexadecimal characters.

## What ends a connection

"Ends" means that the consent, the tokens and the waiting codes are deleted. The next call gets 403, the next refresh gets
`invalid_grant`, and the person has to connect again.

| What happens                                                       | Which connections end                  | Reason in the event   |
| ------------------------------------------------------------------ | -------------------------------------- | --------------------- |
| The person clicks "Disconnect" on the account page                 | that app, in the active organization   | `user`                |
| The member leaves or is removed                                    | all of the person in that organization | `member-removed`      |
| The password is reset through the emailed link                     | all of the person, everywhere          | `credentials-changed` |
| The person changes the password                                    | all of the person, everywhere          | `credentials-changed` |
| The person turns two-factor sign-in on                             | all of the person, everywhere          | `credentials-changed` |
| An administrator or `admin:reset-two-factor` resets the two-factor | all of the person, everywhere          | `credentials-changed` |
| The user is suspended, also for a limited time                     | all of the person, everywhere          | `credentials-changed` |
| An administrator ends all sessions of the user                     | all of the person, everywhere          | `credentials-changed` |
| The person signs out of all sessions, or of all other sessions     | all of the person, everywhere          | `credentials-changed` |
| The organization is deleted                                        | all in that organization               | no event              |
| The user is deleted                                                | all of the person, everywhere          | no event              |

**A refresh token that is used twice** stops the app too, **in every organization** where this person connected it. The library
then deletes all refresh tokens of that app and that person, not only those of one connection. The app works at most until its
access tokens expire (15 minutes). The connections stay on the account page, but the person has to connect the app again in each
organization.

### What only blocks the access

| What happens                                          | While it lasts                                 | Afterwards                                                                                    |
| ----------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| The role loses `mcp.connect`                          | calls get 403, a refresh gets `invalid_grant`  | the connection works again when the role gets it back and the app still has its refresh token |
| An operator sets `disabled` in `oauth_clients`        | calls of that app get 403                      | the connection works again                                                                    |
| The role changes                                      | the app sees the tools of the new role at once |                                                                                               |
| [The module is turned off](#the-module-is-turned-off) | everything answers 404                         | the connection works again                                                                    |

The connection stays on the account page, and the person can disconnect the app also without `mcp.connect`. While an
administrator acts as another user, "Disconnect" is blocked: only the person can use it, from their own sign-in.

### What changes nothing

- Signing out of one session, or one session ending or expiring in the browser.
- Turning two-factor sign-in off.
- Switching the active organization.

### The module is turned off

Turning the module off **does not delete connections**. When it is on again, apps continue with the refresh tokens they have,
for up to 30 days after the last refresh.

What [ends a connection](#what-ends-a-connection) ends it also while the module is off: a new password, a change of the second
factor, a suspension, ending all sessions (or all other sessions), a removed member and a deleted organization. When the module is on again, the old tokens are refused and
the connection is not on the account page. You do not have to clean the database by hand.

The audit log has no row for a connection that ended while the module was off, because the subscriber that writes these rows
does not run then.

A subscriber runs once and is not repeated. When the log says `Event subscriber failed` with a subscriber whose id starts with
`mcp.end-grants`, delete the consents of that user by hand.

## What is deleted, and what stays

- **Expired refresh tokens** are deleted when the app sends a refresh token of the same connection. Each refresh stores a new
  row, so a connection in use keeps the rows of about the last 30 days. A connection that is never used again keeps its rows
  until it ends.
- **Unused registered apps** are deleted when another app registers. Any AI app can register, and some register again for each
  new connection. An app is unused when nobody has a connection with it and its last use is more than 30 days ago. Registering,
  picking an organization for it and ending a connection count as a use, so a person can connect an app again for 30 days after
  "Disconnect". Later the AI app has to register again; when it keeps its old id, remove the connection in the AI app and add it
  again.
- **Old organization picks** are deleted when somebody picks an organization. A pick is valid for 10 minutes, and picks older
  than 24 hours are deleted for everybody.

One registration deletes at most 100 apps and one pick at most 100 old picks of other people, the oldest first. The next one
deletes more. There is no job for this, so it works also without the `jobs` module, and a table nobody adds to stays as it is.
A cleanup that fails never stops the registration, the pick or the refresh. The log then has a warning that starts with `[MCP]`
and ends with `were not deleted`.

Two kinds of apps always stay: an app with `disabled` set, because somebody blocked it, and an app with `skip_consent` set. An
app you add to `oauth_clients` by hand also stays while `created_at` or `updated_at` is empty.

To see the numbers, run this in the database:

```sql
SELECT count(*) AS apps,
       count(*) FILTER (
         WHERE updated_at < now() - interval '30 days'
           AND created_at < now() - interval '30 days'
           AND disabled IS NOT TRUE
           AND skip_consent IS NOT TRUE
           AND NOT EXISTS (
             SELECT 1 FROM oauth_consents WHERE client_id = app.client_id
           )
       ) AS unused_apps
  FROM oauth_clients app;

SELECT count(*) AS picks,
       count(*) FILTER (WHERE created_at < now() - interval '24 hours') AS old_picks
  FROM mcp_connect_selections;
```

## When you update an existing project

The release that brings this module also changes the core. Check these three points after `npx gato update`, also when you do
not add `mcp`:

- **The audit log needs a migration.** With `audit-logs` on, the channel `MCP`, the column `correlation_id` and its index are
  new. Run `npx prisma migrate dev --name audit-log-correlation-id` and `npm run db:generate`.
- **`src/proxy.ts` has a new `matcher`.** It leaves out `/.well-known/oauth-protected-resource` and
  `/.well-known/oauth-authorization-server`. If you ejected this file, copy the new `matcher`. Without it the app may answer
  these addresses with a page or a redirect, and AI apps do not find the sign-in.
- **A sign-in form of your own must not navigate when an AI app is waiting.** This is about a form that replaces
  `auth.sign-in-form`, and only with `mcp` on. When the data of a successful sign-in has `redirect: true`, the auth client already
  opens the next step. End the handler there, as
  `src/features/auth/components/sign-in-form.tsx` does. Otherwise your form opens the home page and the connection is lost.

## When something does not work

Call the endpoint without a token first. This is the answer of a working setup:

```bash
curl -i -X POST https://app.example.com/api/mcp
```

```text
HTTP/1.1 401 Unauthorized
www-authenticate: Bearer resource_metadata="https://app.example.com/.well-known/oauth-protected-resource/api/mcp", scope="mcp:read"

{"error":"unauthorized"}
```

| What you see                                     | What it means                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 404 with an empty body and no `x-correlation-id` | The module is off.                                                                                                                                                                                                                                                                                                                         |
| 403 `forbidden` for the `curl` above             | `Host` is not the host of `APP_URL`. See [the proxy](#the-proxy-passes-host-exactly).                                                                                                                                                                                                                                                      |
| 403 only from a website                          | Its origin is not in `MCP_ALLOWED_ORIGINS`.                                                                                                                                                                                                                                                                                                |
| 403 with a valid token                           | The log says `[MCP] The user of a valid token may not connect`: suspended, not a member, no `mcp.connect`, a disabled app, or an ended connection. Right after connecting it can be the [clock](#clocks-are-synchronized).                                                                                                                 |
| 405                                              | The app sent `GET` or `DELETE`. Only `POST` works; there are no sessions.                                                                                                                                                                                                                                                                  |
| 429 on the first call                            | The address made 60 calls without a valid token, and this call has none either. Wait for `Retry-After`.                                                                                                                                                                                                                                    |
| The app finds no sign-in                         | Open `/.well-known/oauth-protected-resource/api/mcp`. It must be JSON with your `APP_URL`, not a page or a redirect.                                                                                                                                                                                                                       |
| 408 `timeout`                                    | The request did not arrive whole in 15 seconds. Look at the network and at the buffering of the proxy.                                                                                                                                                                                                                                     |
| "The connection could not be started"            | The request of the AI app was not accepted: for example an unknown scope, an app that is unknown or disabled, an address it did not register, or `prompt=none` before the person allowed the app. The log line `[MCP] A connection was refused` has the error code. Start again in the AI app. If it repeats, check how the app is set up. |
| "This link has expired or is not valid"          | The person took longer than 10 minutes, or the address was changed. Start again in the AI app.                                                                                                                                                                                                                                             |
| The person ends on the home page after sign-in   | A magic link opens without the request of the AI app. The person is signed in now, so start again in the AI app.                                                                                                                                                                                                                           |
| Every connection broke after a move              | `APP_URL` is a part of each token. After a change everyone connects again, with the new address.                                                                                                                                                                                                                                           |
| A tool is missing                                | The module of the tool is off, the role lacks the permission, or the log says `[MCP] Tools that break the rules are left out`. Some AI apps keep an old list of tools until you refresh it.                                                                                                                                                |
| `The operation failed. Reference: <id>`          | Search the log for the id.                                                                                                                                                                                                                                                                                                                 |
| `[MCP] No trusted client address, …` in the log  | The proxy does not send one trusted address. The limit for failed calls is off until it does.                                                                                                                                                                                                                                              |
