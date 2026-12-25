# Give AI apps tools of your own module

After reading this you will know:

- how to add two tools to a module of your project, with `npx gato new mcp-tool`;
- how to decide who may use a tool, and why it reads only one organization;
- how to choose the input and the output;
- what an AI app sees when something goes wrong;
- which limits a tool must fit;
- how to test a tool;
- how to connect Claude, Claude Code, ChatGPT and Cursor.

The example is a project module `invoices`. An AI app gets `invoices.list` and `invoices.get`. Turning the module `mcp` on,
the proxy, the limits of calls and what ends a connection are in [`20-mcp-module.md`](20-mcp-module.md).

Verified against the code: `mcp` 0.1.0 with `gato-cli` 0.43.0, 2026-12-25. The commands were run in a new
project. The output below is theirs, and the code and tests below passed there. The steps for the AI apps come from their
own documentation and were not run against GatoJS.

Sources:

- `packages/gato-cli/src/scaffold/kinds/mcp-tool.ts`, `packages/gato-cli/src/scaffold/templates/mcp-tool.ts`
- `src/shared/lib/mcp-tools/` (`define-mcp-tools.ts`, `registry.ts`, `types.ts`)
- `src/features/mcp/services/` (`tool-adapter.ts`, `tool-failure.ts`, `serialize-tool-result.ts`, `tools-of-caller.ts`)
- the tools of GatoJS: `src/features/uploads/mcp-tools.ts`, `src/features/audit-logs/mcp-tools.ts`,
  `src/features/organizations/mcp-tools.ts`
- [ADR-115](adrs/115-mcp-tools-run-as-the-signed-in-user-in-one-organization-through-a-request-principal-capped-to-the-organization-role-and-never-in-service-mode.md),
  [ADR-105](adrs/105-gato-new-scaffolds-project-building-blocks-from-templates-in-the-cli-bundle.md)

## Before you start

**A tool only reads.** Tools that change data are not in this release. A test of your project fails when a tool reaches a
command or writes to the database.

You need the module that serves tools, and a module with a model. Skip what you have.

```bash
npx gato add mcp
npx gato new feature invoices
npx gato new model invoices Invoice
```

Add your fields to `prisma/schema/invoices.prisma`, above `createdAt`:

```prisma
  number         String
  customerName   String   @map("customer_name")
  status         String
```

Then create the migration and the client:

```bash
npx prisma migrate dev --name add-invoice
npm run db:generate
```

## 1. Decide who may use the tools

Without a permission every member of the organization can use a tool. Invoices are for owners and admins, so declare a
permission first. In `src/features/invoices/module.ts`:

```ts
  permissions: {
    "invoices.view": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-view",
    },
  },
  commands: [],
```

Add its label to each file in `src/features/invoices/i18n/`:

```json
"permission-view": "See invoices"
```

And list it in `src/features/invoices/extension-points.json`:

```json
"permissions": {
  "invoices.view": {
    "stability": "experimental",
    "description": "See the invoices of the organization"
  }
}
```

Run `npx gato generate`, so that TypeScript knows the new key.

## 2. Create the tools

Look at the plan first. `--dry-run` writes nothing:

```bash
npx gato new mcp-tool invoices list --permission invoices.view --dry-run
```

```text
would create src/features/invoices/services/queries/list-query.ts
would create src/features/invoices/contracts/invoices.types.ts
would create src/features/invoices/mcp-tools.ts
would update src/features/invoices/extension-points.json

Next steps:
  Edit invoices.list in src/features/invoices/mcp-tools.ts: say in title and description what it returns and when to use it, and list in output and run the fields AI apps may read
  npm run verify

Tests for the test-writer:
  isolation src/features/invoices/services/__tests__/invoices-isolation.integration.test.ts: listQuery, invoices.list
  unit src/features/invoices/__tests__/mcp-tools.test.ts: invoices.list
```

Now create both tools:

```bash
npx gato new mcp-tool invoices list --permission invoices.view
npx gato new mcp-tool invoices get --kind get --permission invoices.view
```

| Option               | Meaning                                                                                                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--kind list`        | The default. A list that is read page by page, with `limit` and `offset`                                                                                                                                                       |
| `--kind get`         | One record by its `id`                                                                                                                                                                                                         |
| `--model <Name>`     | Which model to read, when the module has more than one                                                                                                                                                                         |
| `--query <name>`     | Use a query you already have, with the parameters `()`, `(limit: number)`, `(limit: number, offset: number)` or `(id: string)`. The tool then returns only `id`, until you add fields. Not together with `--kind` or `--model` |
| `--permission <key>` | A permission that this module declares                                                                                                                                                                                         |

The key of a tool is `<module>.<name>`: small letters, digits and `-`, at most 64 characters. AI apps see `_` instead of the
dot, so `invoices.list` is `invoices_list` there.

This is the tool that the first command writes in `src/features/invoices/mcp-tools.ts`:

```ts
import { z } from "zod";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { listQuery } from "./services/queries/list-query";

export const mcpTools = defineMcpTools("invoices", {
  "invoices.list": defineQueryTool({
    title: "List invoices",
    description: "Lists the invoice records of the organization, newest first.",
    input: z.object({
      limit: z.number().int().min(1).max(100).default(50),
      offset: z.number().int().min(0).max(10_000).default(0),
    }),
    output: z.object({
      items: z.array(
        z.object({
          id: z.string(),
          createdAt: z.iso.datetime(),
          updatedAt: z.iso.datetime(),
        }),
      ),
      hasMore: z.boolean(),
    }),
    permission: "invoices.view",
    run: async ({ limit, offset }) => {
      const rows = await listQuery(limit + 1, offset);
      return {
        items: rows.slice(0, limit).map(({ id, createdAt, updatedAt }) => ({
          id,
          createdAt: createdAt.toISOString(),
          updatedAt: updatedAt.toISOString(),
        })),
        hasMore: rows.length > limit,
      };
    },
  }),
});
```

It also writes the query in `services/queries/list-query.ts`, adds the tool to `extension-points.json` and runs
`npx gato generate`. That updates `src/mcp-tools.generated.ts`, the list that the endpoint reads. Never import `mcp-tools.ts`
yourself.

## 3. Choose what an AI app may read

The command cannot know which fields are safe to share, so the new tools return only the id and two dates. Three places
decide what goes out: the `select` in the query, `output` in the tool, and the mapping in `run`.

First the row, in `src/features/invoices/contracts/invoices.types.ts`:

```ts
export type InvoiceRow = {
  id: string;
  number: string;
  customerName: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
};
```

Then the query. This is `list-query.ts` after the change; do the same in `get-query.ts`:

```ts
import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import type { InvoiceRow } from "../../contracts/invoices.types";

export async function listQuery(
  limit: number,
  offset: number,
): Promise<InvoiceRow[]> {
  const { organizationId } = await requirePermission("invoices.view");
  return prisma.invoice.findMany({
    where: { organizationId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    skip: offset,
    select: {
      id: true,
      number: true,
      customerName: true,
      status: true,
      createdAt: true,
      updatedAt: true,
    },
  });
}
```

And the tools, with the fields in one place:

```ts
import { z } from "zod";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import type { InvoiceRow } from "./contracts/invoices.types";
import { listQuery } from "./services/queries/list-query";
import { idSchema } from "@/shared/lib/ids";
import { getQuery } from "./services/queries/get-query";

const invoiceFields = {
  id: z.string(),
  number: z.string(),
  customerName: z.string(),
  status: z.string(),
  createdAt: z.iso.datetime(),
};

function invoiceForAiApps({
  id,
  number,
  customerName,
  status,
  createdAt,
}: InvoiceRow) {
  return {
    id,
    number,
    customerName,
    status,
    createdAt: createdAt.toISOString(),
  };
}

export const mcpTools = defineMcpTools("invoices", {
  "invoices.list": defineQueryTool({
    title: "List invoices",
    description:
      "Lists the invoices of the organization, newest first: number, customer, status and creation time. Use it to find an invoice id. When hasMore is true, add the number of returned items to offset to read on.",
    input: z.object({
      limit: z.number().int().min(1).max(100).default(50),
      offset: z.number().int().min(0).max(10_000).default(0),
    }),
    output: z.object({
      items: z.array(z.object(invoiceFields)),
      hasMore: z.boolean(),
    }),
    permission: "invoices.view",
    run: async ({ limit, offset }) => {
      const rows = await listQuery(limit + 1, offset);
      return {
        items: rows.slice(0, limit).map(invoiceForAiApps),
        hasMore: rows.length > limit,
      };
    },
  }),
  "invoices.get": defineQueryTool({
    title: "Get invoice",
    description:
      "Returns one invoice by its id: number, customer, status and creation time. item is null when the organization has no such invoice.",
    input: z.object({ id: idSchema }),
    output: z.object({
      item: z.object(invoiceFields).nullable(),
    }),
    permission: "invoices.view",
    run: async ({ id }) => {
      const row = await getQuery(id);
      if (row === null) {
        return { item: null };
      }
      return { item: invoiceForAiApps(row) };
    },
  }),
});
```

### Write for the model

The model chooses a tool by its `title` and `description`. Say what the tool returns, when to use it and how to read on.
Do not write rules there: a model can ignore them.

### Organization and permission

- **The organization comes from the connection.** `requirePermission()`, `requireModuleAccess()` and `getOrgContext()` return
  the organization that the person picked. Filter every query by its `organizationId`. Never take an organization from the
  input.
- **`permission` hides the tool.** A person without it does not see the tool, and a call by name is answered like a call to a
  tool that does not exist.
- **The query needs its own guard.** The new query calls `requireModuleAccess("invoices")`. The example above calls
  `requirePermission("invoices.view")` instead, so a page that uses the same query is protected too.
- A tool also disappears when its module is off, or hidden from the person's role.
- The role is the role in the organization. A global admin sees what a member with that role sees.
- Do not read the session in a query for a tool. There is none.
- Do not import Prisma in `mcp-tools.ts`. Read through a function in `services/queries/`; a test checks it.

### Input

- `input` is a plain `z.object()`. `.strict()` and `.loose()` are refused. A `.refine()` over several fields is fine.
- Use types that JSON has: `z.iso.date()` or `z.iso.datetime()`, not `z.date()`.
- Give fields a `.describe()` when the name does not say enough.
- A field that looks like a credential is refused: `token`, `apiKey`, `password`, `secret`, `authorization`, `cookie` and
  similar names. Who is calling is never an argument.

### Output

- `output` is a `z.object()` too, and it is required. It is sent to AI apps as the schema of the result.
- List every field. `z.looseObject()`, `z.looseRecord()` and `.catchall()` are refused, also in a nested object, a list or a
  union, because they let other fields out. `z.strictObject()` is allowed.
- Only the fields in `output` leave the app. A field that `run` returns and `output` does not name is dropped.
- Return dates as text, with `toISOString()`.
- Leave out secrets, storage keys, signed links and emails of other people. The result goes to a company outside your app.
- A list returns `{ items, hasMore }`. Read one row more than `limit`, as the new tool does, and keep a stable order: the
  time, then the id. Otherwise a page can repeat or skip a row.

A wrong declaration fails `npm test`, also in a project without the module `mcp`. While the app runs, a tool with a mistake is
left out and the log says `[MCP] Tools that break the rules are left out` with the names, once after each start of the app. The
other tools keep working.

## Errors

| What happens                                                                             | What the AI app gets                                                         | Outcome in the call log |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------- |
| The input is wrong                                                                       | `Invalid input: limit: Too big: expected number to be <=100`                 | `invalid_input`         |
| There is no such record, or it is in another organization                                | whatever the tool returns; here `{ "item": null }`                           | `ok`                    |
| Your code throws `codedError("invoices.archive-closed")`                                 | the text of `errors.archive-closed` in the default language of the project   | `failed`                |
| A guard refuses inside the query                                                         | `This tool is not available to you in this organization`                     | `denied`                |
| The tool is hidden or does not exist                                                     | a JSON-RPC error `-32602`, `Tool invoices_list not found`                    | `denied`                |
| Anything else is thrown, also a `DomainError` without a code, or the result does not fit | `The operation failed. Reference: <id>`; the log has the error under this id | `error`                 |

`codedError` is in `src/shared/lib/commands/command-errors.ts`. Put the text under `errors` in the files of
`src/features/invoices/i18n/`. Use it for an error that the person can do something about. The text of any other error never
reaches the AI app. That includes a `DomainError` without a code: its message goes only to the log.

Do not tell "it does not exist" from "it belongs to somebody else". Both are `null`.

## Limits

- **At most 100 rows a page.** The default is 50.
- **`offset` is at most 10,000.** The list tools of GatoJS have the same limit. For older rows give the tool a filter, such as a
  date range, because a large `offset` makes the database walk over every row before it.
- **At most 50,000 characters of JSON.** When the result is longer, the largest list at the top level is cut in half until it
  fits. The answer then has `truncated: true`, and `hasMore` becomes `true`. So the AI app must add the number of rows **it
  got** to `offset`, not `limit`. Say that in the description, as in the example.
- **One row must fit.** A list is never cut to nothing. When one row alone is over the limit, or the result has no list at the
  top level, the call fails. Leave long texts out of a list, and shorten them in a `get` tool.
- **`run` should be fast.** The route has `maxDuration = 60`: a platform that uses this setting stops the call after 60
  seconds. Some AI apps wait less.
- **Access is read once for every request.** The role, the membership and the account come from the database each time. A
  long-running tool keeps the access it started with.
- Calls are counted for each person, app and organization: 120 a minute by default. See
  [Limits](20-mcp-module.md#limits).

## 4. Test the tools

The command writes no tests. It lists those you need. In a GatoJS project the `test-writer` agent writes them before the code,
from your plan.

**A unit test** pins the input, the permission and the fields that go out. In `src/features/invoices/__tests__/mcp-tools.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest";

vi.mock("../services/queries/list-query", () => ({ listQuery: vi.fn() }));
vi.mock("../services/queries/get-query", () => ({ getQuery: vi.fn() }));

import { mcpTools } from "../mcp-tools";
import { listQuery } from "../services/queries/list-query";

const invoice = (number: string) => ({
  id: `id-${number}`,
  number,
  customerName: "Acme",
  status: "sent",
  createdAt: new Date("2026-12-01T10:00:00.000Z"),
  updatedAt: new Date("2026-12-02T10:00:00.000Z"),
});

describe("invoices.list", () => {
  const { input, permission, run } = mcpTools.tools["invoices.list"];

  it("needs invoices.view", () => {
    expect(permission).toBe("invoices.view");
  });

  it("reads 50 invoices from the first one when the app names no page", () => {
    expect(input.parse({})).toEqual({ limit: 50, offset: 0 });
  });

  it.each([{ limit: 0 }, { limit: 101 }, { offset: -1 }, { offset: 10_001 }])(
    "refuses %j",
    (sent) => {
      expect(input.safeParse(sent).success).toBe(false);
    },
  );

  it("says that there is more when the query returns one row over the limit", async () => {
    vi.mocked(listQuery).mockResolvedValue([invoice("2"), invoice("1")]);

    expect(await run({ limit: 1, offset: 4 })).toEqual({
      items: [
        {
          id: "id-2",
          number: "2",
          customerName: "Acme",
          status: "sent",
          createdAt: "2026-12-01T10:00:00.000Z",
        },
      ],
      hasMore: true,
    });
    expect(listQuery).toHaveBeenCalledWith(2, 4);
  });
});
```

**An isolation test** proves on a real database that a tool stays in one organization. In
`src/features/invoices/services/__tests__/invoices-isolation.integration.test.ts`:

```ts
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));

import {
  callAs,
  type Caller,
} from "@/shared/lib/mcp-tools/__tests__/tool-caller-fixture";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const YESTERDAY = new Date(Date.now() - 24 * 60 * 60 * 1000);

let anna: Caller;
let basia: Caller;
let otherInvoiceId: string;

function storeInvoice(organizationId: string, number: string) {
  return prisma.invoice.create({
    data: {
      organizationId,
      number,
      customerName: "Acme",
      status: "sent",
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
    },
    select: { id: true },
  });
}

beforeEach(async () => {
  await resetDatabase();
  const owner = await createUser({ email: "anna@example.com" });
  const member = await createUser({ email: "basia@example.com" });
  const own = await createOrganization({
    name: "Own",
    createdAt: YESTERDAY,
    members: [
      { userId: owner.id, role: "owner" },
      { userId: member.id, role: "member" },
    ],
  });
  const other = await createOrganization({
    name: "Other",
    createdAt: YESTERDAY,
    members: [],
  });
  await storeInvoice(own.id, "INV-1");
  otherInvoiceId = (await storeInvoice(other.id, "INV-2")).id;
  anna = { userId: owner.id, organizationId: own.id };
  basia = { userId: member.id, organizationId: own.id };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the invoice tools", () => {
  it("list only the invoices of the organization of the connection", async () => {
    expect(await callAs(anna, "invoices.list")).toEqual({
      items: [
        {
          id: expect.any(String),
          number: "INV-1",
          customerName: "Acme",
          status: "sent",
          createdAt: "2026-12-01T10:00:00.000Z",
        },
      ],
      hasMore: false,
    });
  });

  it("do not return an invoice of another organization", async () => {
    expect(await callAs(anna, "invoices.get", { id: otherInvoiceId })).toEqual({
      item: null,
    });
  });

  it("refuse a role without invoices.view", async () => {
    await expect(callAs(basia, "invoices.list")).rejects.toMatchObject({
      name: "ModuleAccessDeniedError",
    });
  });
});
```

`callAs` runs the tool the way the endpoint does: as this person, in this organization, without a session. It skips the token
and the list of tools, so the third test proves the guard in the query and not the `permission` of the tool.

```bash
npm test
docker compose up -d db
npm run test:integration
npm run verify
```

The integration tests delete all data in their database. Its name must end with `_test`.

## 5. Try it by hand

Start the app with `npm run dev`. Its address for AI apps is `http://localhost:3000/api/mcp`. Use `localhost`, as in
`APP_URL`: the endpoint refuses `127.0.0.1` with 403.

[MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector) is a tool for developers that lists tools and calls
them:

```bash
npx --yes @modelcontextprotocol/inspector --server-url http://localhost:3000/api/mcp --transport http
```

Sign in, pick the organization and choose "Allow". You should see `invoices_list` and `invoices_get`. Then sign in as a
member without `invoices.view`: both are gone.

When the browser itself calls your app and gets 403, add the origin of the Inspector to `MCP_ALLOWED_ORIGINS`.

## 6. Connect an AI app

The address is always `<APP_URL>/api/mcp`. The person signs in to **your** app, picks the organization and allows the access.
There is no key to copy. The names of buttons change, so check the documentation of the AI app when they differ.

| AI app              | Who calls your app   | Works with `localhost`                    |
| ------------------- | -------------------- | ----------------------------------------- |
| Claude Code         | the computer         | yes                                       |
| Cursor, desktop app | the computer         | yes                                       |
| Claude              | servers of Anthropic | no: public `https` address, port 443 only |
| ChatGPT             | servers of OpenAI    | no: public `https` address                |

### Claude Code

```bash
claude mcp add --transport http my-app https://app.example.com/api/mcp
```

Then run `/mcp` in Claude Code and sign in through the browser.
([Documentation](https://code.claude.com/docs/en/mcp))

### Claude

Open the connectors page (`claude.ai/customize/connectors`), choose "Add", then "Add custom connector", and enter the address.
Keep OAuth as the way to sign in. In a Team or Enterprise plan an owner adds the connector in the organization settings
first, and each person then clicks "Connect".
([Documentation](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp))

### ChatGPT

Open `chatgpt.com/plugins`, choose the plus button, then "Add custom MCP server". Enter a name, a description and the address,
and choose OAuth. After you change your tools, open the connection there and choose "Refresh".
([Documentation](https://developers.openai.com/apps-sdk/deploy/connect-chatgpt))

### Cursor

Add the server to `.cursor/mcp.json` in a project, or to `~/.cursor/mcp.json` for all projects:

```json
{
  "mcpServers": {
    "my-app": {
      "url": "https://app.example.com/api/mcp"
    }
  }
}
```

Then sign in from the MCP settings of Cursor. ([Documentation](https://cursor.com/docs/context/mcp))

### A good first question

Ask "Which organization are you connected to?". The app calls `mcp_whoami` and answers with the person, the organization and
the role. Then ask for your data: "List the last five invoices."

To disconnect, open your account page, section "Connected AI apps". It shows the apps of the active organization.
What else ends a connection is in [`20-mcp-module.md`](20-mcp-module.md#what-ends-a-connection).
