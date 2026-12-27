# Using the dev console

After reading this you will know how to:

- read a command's timeline;
- find out why a query was refused by the tenant scope;
- spot an N+1 query;
- see why a page and its server action are two requests;
- add a tab for your own module.

What the console is, how to turn it off and what it never collects is in [`21-dev-console.md`](21-dev-console.md).

## Read a command's timeline

Open the Commands tab and click a command. The header shows the command key, `ok` or `failed`, the duration and, for a failure, the
error `code` (ADR-88) and the step it stopped at. The steps list runs in order: input validation, the guards, the service-mode
confirmation, other modules' `before` hooks, the handler. A step marked `changed` altered the input; a failed step names the hook or
guard. `durationMs` of a command is the sum of its steps.

A command written by hand (`getOrgContext()` then `assertServiceModeConfirmed`, not `defineCommand`) is not a command to the console:
look for it under Requests.

## Find a tenant-scope refusal

The tenant-scope guard throws `TenantScopeError` on a query on a model with `organizationId` that has no organization filter.

1. Open Database. The header counts "Refused" queries, and each one carries a `refused` badge (a query that ran under
   `withoutTenantScope` carries `bypass`).
2. The entry shows the model, the operation and the request it belongs to. Open that request in Requests to see which command or page
   issued it.
3. Add the `organizationId` filter from `getOrgContext()`. A deliberate cross-organization read goes through
   `withoutTenantScope(reason, fn)`.

## Spot an N+1 query

Database marks a shape that ran five or more times in one request as "possible N+1" and a query slower than 100 ms as "slow". The
shape is the SQL with literals and parameters replaced by `?`, so the same query with different ids counts as one shape. The fix is
usually one `findMany` with `where: { id: { in: ids } }` or an `include`. Parameters are hidden unless `GATO_DEVTOOLS_SQL_PARAMS=true`.

## A page and its action are two requests

A page render and a server action it calls are two traces: the render finishes before the action runs. The Requests tab lists them
separately. A request belongs to the page of the address the browser asked for, so an action sent from `/en/users` is grouped under
that page. The action id comes from the `next-action` header, and the commands the action ran are grouped under it. "This page only"
therefore shows both the render and the actions of the page you are on.

A page that goes through `src/proxy.ts` is one request with the status, the route and the time of its render; the time also holds the
proxy and the compilation. When the proxy answers itself, for example with a redirect, the request appears after 10 seconds and has
no status, because Next.js does not report it.

## Long sessions

The console keeps the newest 2,000 entries. Database, Requests and the other lists show the newest 200 rows; "Show 200 more" adds the
next ones. Counts and hints always use every stored entry. In a list the arrow keys, Home and End move between the rows.

## A tab for your module

A module contributes tabs from `src/features/<x>/devtools.ts`. Tab ids and entry kinds start with the module key.

```ts
import { defineDevtoolsTab } from "@/features/devtools/contracts/devtools-tabs";

export const devtoolsTabs = [
  defineDevtoolsTab({
    id: "billing.invoices",
    priority: 50,
    label: "Invoices",
    labelKey: "billing.devtools.title",
    kinds: ["billing.invoice-sync"],
    component: () => import("./devtools/invoices-tab"),
  }),
];
```

`labelKey` is optional: the full path of a message of the app that translates the label. Without it, or without the message, `label` is shown.
The console's own message keys win over those of the app, so a tab of a module called `events`, `logs`, `commands`, `requests`,
`modules` or `settings` (any top-level key of `src/features/devtools/client/messages/en.json`) always shows `label`.

The component is a client component (`"use client"`) that receives `{ entries, snapshot }`, filtered to the tab's `kinds`:

```tsx
"use client";

import type { DevtoolsTabProps } from "@/features/devtools/contracts/devtools-tabs";

export default function InvoicesTab({ entries }: DevtoolsTabProps) {
  return <pre>{JSON.stringify(entries, null, 2)}</pre>;
}
```

Record from server code with the probe. The builder runs only while a console is attached, and a throw in it never reaches your code:

```ts
import { devtoolsProbe } from "@/shared/lib/devtools/probe";

devtoolsProbe.record("billing.invoice-sync", () => ({
  organizationId,
  imported,
}));
```

From a client component use `useDevtoolsRecordOnce(kind, build)` from `@/shared/lib/devtools/use-record-once`.

Then run `npx gato generate`: it writes `src/devtools.generated.ts` and the "Dev console tabs" section of
`EXTENSION_POINTS.md`. The registry reports every problem at once: an id or kind without the module prefix, a duplicate id, a tab with
no kinds, a component file without `"use client"`. A tab that throws shows its error in its own boundary and leaves the panel working.

Rules: record only what a developer needs, the sink redacts by key and value but does not know your data (a field whose name contains
`pass` or ends with `key` is always hidden, so pick another name for a harmless one); a tab is development-only
code and must not be imported from anywhere else (`devtools.ts` is read only by the generated file, which only the stripped client
entry imports). The extension point is `experimental`.
