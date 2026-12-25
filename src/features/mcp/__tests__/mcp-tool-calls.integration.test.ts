import { inspect } from "node:util";
import { ProtocolError } from "@modelcontextprotocol/server";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";

vi.mock("@/gato.config", async () => {
  const { modulesOfTheTestTools } = await import("./optional-modules-fixture");
  return {
    default: {
      app: { name: "Gato app" },
      security: { requestTenantGuard: "error" },
      organizationRoles: {
        accountant: {
          base: "member",
          label: { en: "Accountant", pl: "Księgowa" },
          permissions: ["organizations.view-members"],
        },
      },
      modules: modulesOfTheTestTools(),
    },
  };
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("a call was redirected");
  },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("./failing-database-fixture")).withFailures(
    await importOriginal(),
  ),
);

import { NoOrganizationError } from "@/shared/lib/auth/org-context";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { DomainError } from "@/shared/utils/error-handling";
import { captureLogs, type LogCapture } from "@/test/logs";
import type { World } from "./consent-world-fixture";
import { declareTools } from "./declared-tools-fixture";
import { failingDatabase } from "./failing-database-fixture";
import {
  callTool,
  GENERATIONS,
  listedTools,
  rpcAnswerOf,
  sendRpc,
  toolAnswer,
  type ToolAnswer,
} from "./mcp-client-fixture";
import { seedWorldOfTheEndpoint } from "./mcp-route-fixture";
import { tokenFor, type Holder } from "./mcp-token-fixture";
import { report, resetTools, toolRuns } from "./mcp-tools-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

const CID = "0190a000-0000-7000-8000-000000000001";
const WITH_CID = { headers: { "x-correlation-id": CID } };
const DETAIL = "internal-detail";

let world: World;
let basia: Holder;
let token: string;
let logs: LogCapture;

function written(): string {
  return inspect(logs.records, { depth: 20, maxStringLength: null });
}

function errorRecords() {
  return logs.records.filter(({ level }) => level === "error");
}

function expectRefusal(answer: ToolAnswer, text: string): void {
  expect(answer.isError).toBe(true);
  expect(answer.content).toEqual([{ type: "text", text }]);
  expect(answer).not.toHaveProperty("structuredContent");
}

function failWith(error: unknown): void {
  report.run = () => {
    throw error;
  };
}

beforeEach(async () => {
  resetTools();
  world = await seedWorldOfTheEndpoint();
  basia = {
    userId: world.basiaId,
    clientId: await registeredClientId(),
    organizationId: world.alfaId,
  };
  await storeConsent(basia);
  token = await tokenFor(basia, { scope: "mcp:read" });
  logs = captureLogs();
});

afterEach(() => {
  failingDatabase.model = null;
  logs.restore();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("mcp_whoami", () => {
  beforeEach(async () => {
    await prisma.user.update({
      where: { id: world.basiaId },
      data: { name: "Basia" },
    });
    await prisma.organization.update({
      where: { id: world.alfaId },
      data: { name: "Acme", timezone: "Europe/Warsaw" },
    });
  });

  it.each(GENERATIONS)(
    "tells a client of %s who acts, where and with which rights",
    async (generation) => {
      const answer = await toolAnswer(token, "mcp_whoami", {}, { generation });

      const expected = {
        user: { id: world.basiaId, name: "Basia" },
        organization: {
          id: world.alfaId,
          name: "Acme",
          timezone: "Europe/Warsaw",
        },
        role: "member",
        scopes: ["mcp:read"],
        app: "Gato app",
      };
      expect(answer.structuredContent).toEqual(expected);
      expect(answer.content).toHaveLength(1);
      expect(JSON.parse(answer.content[0]?.text ?? "")).toEqual(expected);
      expect(answer.isError).not.toBe(true);
    },
  );

  it("never has the e-mail address, in the answer or in the description", async () => {
    const answers = JSON.stringify([
      await callTool(token, "mcp_whoami"),
      await listedTools(token),
    ]);

    expect(answers).toContain("Acme");
    expect(answers).not.toContain("basia@example.com");
    expect(answers).not.toMatch(/"e-?mail/i);
  });

  it("names a role of the project and every scope of the token", async () => {
    await prisma.member.updateMany({
      where: { organizationId: world.alfaId, userId: world.basiaId },
      data: { role: "accountant" },
    });

    const { structuredContent } = await toolAnswer(
      await tokenFor(basia, { scope: "mcp:read offline_access" }),
      "mcp_whoami",
    );

    expect(structuredContent).toMatchObject({
      role: "accountant",
      scopes: ["mcp:read", "offline_access"],
    });
  });

  it("answers for the organization of the token", async () => {
    const anna = { ...basia, userId: world.annaId };
    const inBeta = { ...anna, organizationId: world.betaId };
    await storeConsent(anna);
    await storeConsent(inBeta);

    const answers = [
      await toolAnswer(await tokenFor(anna), "mcp_whoami"),
      await toolAnswer(await tokenFor(inBeta), "mcp_whoami"),
    ];

    expect(answers.map((answer) => answer.structuredContent)).toEqual([
      expect.objectContaining({
        organization: {
          id: world.alfaId,
          name: "Acme",
          timezone: "Europe/Warsaw",
        },
        role: "owner",
      }),
      expect.objectContaining({
        organization: { id: world.betaId, name: "Beta", timezone: "UTC" },
        role: "member",
      }),
    ]);
  });
});

describe("a tool that reads the organization", () => {
  it("returns only the rows of the organization of the token and only the declared fields", async () => {
    const annaInBeta = {
      ...basia,
      userId: world.annaId,
      organizationId: world.betaId,
    };
    await storeConsent(annaInBeta);

    const inAlfa = await toolAnswer(token, "account_list");
    const inBeta = await toolAnswer(await tokenFor(annaInBeta), "account_list");

    expect(inAlfa.structuredContent).toEqual({
      items: [{ name: "anna" }, { name: "basia" }],
    });
    expect(inBeta.structuredContent).toEqual({
      items: [{ name: "anna" }, { name: "gosia" }],
    });
    expect(JSON.stringify([inAlfa, inBeta])).not.toContain("@example.com");
  });
});

describe("the input of a tool", () => {
  it("gets its defaults, and only the declared fields reach the tool", async () => {
    await toolAnswer(token, "account_list", undefined);
    await toolAnswer(token, "account_list", {
      limit: 100,
      organizationId: "x",
    });

    expect(toolRuns).toEqual([
      { tool: "account.list", input: { limit: 50, offset: 0 } },
      { tool: "account.list", input: { limit: 100, offset: 0 } },
    ]);
  });

  it.each(GENERATIONS)(
    "that is refused tells a client of %s which field is wrong",
    async (generation) => {
      expectRefusal(
        await toolAnswer(token, "account_list", { limit: 101 }, { generation }),
        "Invalid input: limit: Too big: expected number to be <=100",
      );
      expect(toolRuns).toEqual([]);
    },
  );

  it.each([
    [
      { limit: "tajna-wartosc" },
      "Invalid input: limit: Invalid input: expected number, received string",
    ],
    [
      { limit: 0 },
      "Invalid input: limit: Too small: expected number to be >=1",
    ],
    [
      { filter: { from: "tajna-wartosc" } },
      "Invalid input: filter.from: Invalid ISO date",
    ],
    [
      { limit: 0, filter: { from: "tajna-wartosc" } },
      "Invalid input: limit: Too small: expected number to be >=1; filter.from: Invalid ISO date",
    ],
  ])("%j is refused without its value", async (input, text) => {
    expectRefusal(await toolAnswer(token, "account_report", input), text);
    expect(written()).not.toContain("tajna-wartosc");
    expect(toolRuns).toEqual([]);
  });
});

describe("an input with more than ten wrong fields", () => {
  it("is refused with the first ten", async () => {
    const field = z.number().optional();
    const input = z.object({
      a: field,
      b: field,
      c: field,
      d: field,
      e: field,
      f: field,
      g: field,
      h: field,
      i: field,
      j: field,
      k: field,
    });
    const wide = defineQueryTool({
      title: "Wide",
      description: "Takes many fields.",
      input,
      output: z.object({}),
      run: () => ({}),
    });
    declareTools([
      {
        module: "account",
        value: defineMcpTools("account", { "account.wide": wide }),
      },
    ]);

    const answer = await toolAnswer(token, "account_wide", {
      a: "",
      b: "",
      c: "",
      d: "",
      e: "",
      f: "",
      g: "",
      h: "",
      i: "",
      j: "",
      k: "",
    });

    expectRefusal(
      answer,
      "Invalid input: a: Invalid input: expected number, received string; b: Invalid input: expected number, received string; c: Invalid input: expected number, received string; d: Invalid input: expected number, received string; e: Invalid input: expected number, received string; f: Invalid input: expected number, received string; g: Invalid input: expected number, received string; h: Invalid input: expected number, received string; i: Invalid input: expected number, received string; j: Invalid input: expected number, received string",
    );
  });
});

describe("a tool that fails", () => {
  async function expectUnknownFailure(): Promise<void> {
    const response = await sendRpc(
      "2026-07-28",
      "tools/call",
      { name: "account_report", arguments: { note: "tajna-wartosc" } },
      { token, ...WITH_CID },
    );
    const { result, error } = await rpcAnswerOf(response);

    expect(error).toBeUndefined();
    expectRefusal(
      result as unknown as ToolAnswer,
      "The operation failed. Reference: 0190a000-0000-7000-8000-000000000001",
    );
    expect(JSON.stringify(result)).not.toContain(DETAIL);
    expect(errorRecords()).toHaveLength(1);
    expect(inspect(errorRecords(), { depth: 20 })).toContain(CID);
    expect(written()).not.toContain("tajna-wartosc");
  }

  it("on a row that is missing says only the reference, and the log says why", async () => {
    report.run = () =>
      prisma.user.findUniqueOrThrow({
        where: { id: "0190a000-0000-4000-8000-0000000000ff" },
        select: { id: true },
      });

    await expectUnknownFailure();

    expect(written()).toContain("PrismaClientKnownRequestError");
  });

  it("on a broken SQL query says only the reference, and the log says why", async () => {
    report.run = () =>
      withoutTenantScope(
        "test: a broken query",
        () => prisma.$queryRaw`SELECT "no_such_column" FROM "users"`,
      );

    await expectUnknownFailure();

    expect(written()).toContain("no_such_column");
  });

  it("on a query without an organization says only the reference", async () => {
    report.run = () =>
      prisma.mcpGrantActivity.findMany({ select: { clientId: true } });

    await expectUnknownFailure();

    expect(written()).toContain("TenantScopeError");
  });

  it.each<[string, unknown]>([
    ["an error", new Error(DETAIL, { cause: new Error(DETAIL) })],
    ["a type error", new TypeError(DETAIL)],
    ["a text", DETAIL],
    ["an object with a message", { message: DETAIL }],
    ["nothing", undefined],
    ["null", null],
    [
      "a redirect",
      Object.assign(new Error(DETAIL), { digest: `NEXT_REDIRECT;${DETAIL}` }),
    ],
    ["an error of the protocol", new ProtocolError(-32602, DETAIL)],
    ["a request for a URL", new ProtocolError(-32042, DETAIL)],
    ["an error of a schema", new z.ZodError([])],
  ])("with %s says only the reference", async (_name, error) => {
    failWith(error);

    await expectUnknownFailure();
  });

  it.each<[string, unknown]>([
    ["a field of the wrong type", { items: DETAIL, total: 1 }],
    ["a field that is missing", { items: [DETAIL] }],
    ["nothing", undefined],
    ["a wish of its own for more input", { resultType: "input_required" }],
  ])("by returning %s says only the reference", async (_name, output) => {
    report.run = () => output;

    await expectUnknownFailure();
  });

  it("does not stop the next call", async () => {
    failWith(new Error(DETAIL));
    await toolAnswer(token, "account_report");
    resetTools();

    expect(
      (await toolAnswer(token, "account_report")).structuredContent,
    ).toEqual({ items: [], total: 0 });
  });
});

describe("a tool that refuses the caller", () => {
  it.each<[string, () => unknown]>([
    ["the module", () => requireModuleAccess("dashboard")],
    ["the permission", () => requirePermission("organizations.view-members")],
    [
      "the organization",
      () => {
        throw new NoOrganizationError();
      },
    ],
  ])(
    "because of %s says that the tool is not available and names nothing",
    async (_name, run) => {
      report.run = run;

      expectRefusal(
        await toolAnswer(token, "account_report", { note: "tajna-wartosc" }),
        "This tool is not available to you in this organization",
      );
      expect(errorRecords()).toEqual([]);
      expect(written()).not.toContain("tajna-wartosc");
    },
  );
});

describe("a tool that ends with an error for the user", () => {
  it.each<Record<string, string>>([
    {},
    {
      "x-next-intl-locale": "en",
      cookie: "NEXT_LOCALE=en",
      referer: "http://localhost:3000/en/account",
      "accept-language": "en",
    },
  ])(
    "gives its text in the default language of the project for the headers %j",
    async (headers) => {
      failWith(
        new DomainError(DETAIL, { code: "organizations.timezone-denied" }),
      );

      expectRefusal(
        await toolAnswer(token, "account_report", {}, { headers }),
        "Brak uprawnień do zmiany ustawień organizacji",
      );
      expect(errorRecords()).toEqual([]);
    },
  );

  it.each(GENERATIONS)(
    "gives a client of %s only the reference of an error without a code, and the log has its message",
    async (generation) => {
      failWith(new DomainError(DETAIL));

      const response = await sendRpc(
        generation,
        "tools/call",
        { name: "account_report", arguments: {} },
        { token, ...WITH_CID },
      );
      const { result } = await rpcAnswerOf(response);

      expectRefusal(
        result as unknown as ToolAnswer,
        "The operation failed. Reference: 0190a000-0000-7000-8000-000000000001",
      );
      expect(JSON.stringify(result)).not.toContain(DETAIL);
      expect(errorRecords()).toHaveLength(1);
      const line = inspect(errorRecords(), { depth: 20 });
      expect(line).toContain(DETAIL);
      expect(line).toContain(CID);
    },
  );

  it.each(["account.no-such-code", "no-such-module.denied", "nodot"])(
    "does not give the code %s, which has no text",
    async (code) => {
      failWith(new DomainError(DETAIL, { code }));

      expectRefusal(
        await toolAnswer(token, "account_report", {}, WITH_CID),
        "The operation failed. Reference: 0190a000-0000-7000-8000-000000000001",
      );
      expect(errorRecords().length).toBeGreaterThan(0);
      expect(written()).toContain(CID);
    },
  );
});

describe("a result over the limit", () => {
  it.each(GENERATIONS)(
    "reaches a client of %s cut, marked and still as declared",
    async (generation) => {
      report.run = () => ({
        items: new Array<string>(1000).fill("x".repeat(97)),
        total: 1000,
      });

      const { content, structuredContent } = await toolAnswer(
        token,
        "account_report",
        {},
        { generation },
      );
      const declared = (await listedTools(token, generation)).find(
        ({ name }) => name === "account_report",
      );

      expect(structuredContent).toEqual({
        items: new Array<string>(250).fill("x".repeat(97)),
        total: 1000,
        truncated: true,
      });
      expect(content).toHaveLength(1);
      expect(JSON.parse(content[0]?.text ?? "")).toEqual(structuredContent);
      expect(
        z
          .fromJSONSchema(declared?.outputSchema ?? {})
          .safeParse(structuredContent).success,
      ).toBe(true);
    },
  );

  it("because of one entry is a failed call, not a list without entries", async () => {
    report.run = () => ({ items: ["x".repeat(50_001)], total: 1 });

    expectRefusal(
      await toolAnswer(token, "account_report", {}, WITH_CID),
      "The operation failed. Reference: 0190a000-0000-7000-8000-000000000001",
    );
    expect(errorRecords()).toHaveLength(1);
  });

  it("that has no list to cut is not sent", async () => {
    report.run = () => ({ items: [], total: 1, text: "x".repeat(50_001) });

    expectRefusal(
      await toolAnswer(token, "account_report", {}, WITH_CID),
      "The operation failed. Reference: 0190a000-0000-7000-8000-000000000001",
    );
    expect(errorRecords()).toHaveLength(1);
  });
});

describe("a call whose tools cannot be prepared", () => {
  it.each(GENERATIONS)(
    "gets from %s a plain server error, and the log has the reason once",
    async (generation) => {
      failingDatabase.model = "Organization";

      const response = await sendRpc(
        generation,
        "tools/list",
        {},
        { token, ...WITH_CID },
      );

      expect(response.status).toBe(500);
      expect(response.headers.get("x-correlation-id")).toBe(CID);
      expect(await rpcAnswerOf(response)).toEqual({
        jsonrpc: "2.0",
        id: 7,
        error: { code: -32603, message: "Internal server error" },
      });
      expect(errorRecords()).toHaveLength(1);
      const reason = inspect(errorRecords(), { depth: 20 });
      expect(reason).toContain(CID);
      expect(reason).toContain("connection to db.internal.example refused");
    },
  );
});
