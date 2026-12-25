import { inspect } from "node:util";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  return {
    default: {
      security: { requestTenantGuard: "error" },
      modules: optionalModulesOff("jobs", "webhooks"),
    },
  };
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("a call was redirected");
  },
}));

import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { declareTools } from "./declared-tools-fixture";
import {
  askMcp,
  callTool,
  GENERATIONS,
  listedNames,
  toolAnswer,
} from "./mcp-client-fixture";
import { seedWorldOfTheEndpoint } from "./mcp-route-fixture";
import { tokenFor } from "./mcp-token-fixture";
import {
  readFields,
  readFieldsOf,
  watchedTools,
} from "./mcp-watched-tools-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

const BROKEN_TOOL_LINE = "[MCP] Tools that break the rules are left out";

let token: string;
let logs: LogCapture;

function brokenToolLines() {
  return logs.records.filter(({ message }) => message === BROKEN_TOOL_LINE);
}

beforeEach(async () => {
  const world = await seedWorldOfTheEndpoint();
  const anna = {
    userId: world.annaId,
    clientId: await registeredClientId(),
    organizationId: world.alfaId,
  };
  await storeConsent(anna);
  token = await tokenFor(anna);
  declareTools(watchedTools());
  readFields.length = 0;
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the tools of one list", () => {
  it.each(GENERATIONS)(
    "are checked and described once for the lists of a client of %s",
    async (generation) => {
      const first = await askMcp("tools/list", {}, { token }, generation);
      expect(readFieldsOf("account.first")).toEqual([
        "description",
        "input",
        "output",
        "title",
      ]);
      expect(readFieldsOf("account.broken")).toContain("output");
      readFields.length = 0;

      const second = await askMcp("tools/list", {}, { token }, generation);

      expect(readFields).toEqual([]);
      expect(second.result).toEqual(first.result);
      expect(second.result).toMatchObject({
        tools: [{ name: "account_first" }, { name: "account_second" }],
      });
    },
  );

  it("are not checked again when one of them is called", async () => {
    await toolAnswer(token, "account_first");
    readFields.length = 0;

    const { structuredContent } = await toolAnswer(token, "account_first");

    expect(structuredContent).toEqual({});
    expect(readFieldsOf("account.second")).toEqual([]);
    expect(readFieldsOf("account.broken")).toEqual([]);
  });

  it("are named in one error of the first call when they break the rules, and stay out of every answer", async () => {
    const first = await listedNames(token);
    const second = await listedNames(token);
    const { error } = await callTool(token, "account_broken");

    expect([first, second]).toEqual([
      ["account_first", "account_second"],
      ["account_first", "account_second"],
    ]);
    expect(error).toEqual({
      code: -32602,
      message: "Tool account_broken not found",
    });
    const lines = brokenToolLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]?.level).toBe("error");
    expect(inspect(lines[0], { depth: 20 })).toContain("account.broken");
  });

  it("are named in one error when the first calls come at the same time", async () => {
    const answers = await Promise.all([
      listedNames(token),
      listedNames(token),
      listedNames(token),
    ]);

    expect(answers).toEqual([
      ["account_first", "account_second"],
      ["account_first", "account_second"],
      ["account_first", "account_second"],
    ]);
    expect(brokenToolLines()).toHaveLength(1);
  });
});

describe("another list", () => {
  it("is checked again although its tools are the same", async () => {
    const tools = watchedTools();
    declareTools(tools);
    await listedNames(token);
    readFields.length = 0;

    declareTools(tools);
    const names = await listedNames(token);

    expect(names).toEqual(["account_first", "account_second"]);
    expect(readFieldsOf("account.first")).toEqual([
      "description",
      "input",
      "output",
      "title",
    ]);
  });

  it("does not get the tools of the one before", async () => {
    await listedNames(token);

    declareTools([]);

    expect(await listedNames(token)).toEqual([]);
    expect(brokenToolLines()).toHaveLength(1);
  });
});

describe("two lists that both break the rules", () => {
  it("each have their own error", async () => {
    await listedNames(token);
    declareTools([
      ...watchedTools(),
      ...watchedTools().map((entry) => ({ ...entry, module: "dashboard" })),
    ]);

    await listedNames(token);
    await listedNames(token);

    const lines = brokenToolLines();
    expect(lines).toHaveLength(2);
    expect(inspect(lines[0], { depth: 20 })).not.toContain("dashboard");
    expect(inspect(lines[1], { depth: 20 })).toContain("dashboard");
  });
});

describe("a call of one tool", () => {
  it.each(GENERATIONS)(
    "of a client of %s does not build the description of another one",
    async (generation) => {
      const answer = await toolAnswer(
        token,
        "account_first",
        {},
        { generation },
      );

      expect(answer.structuredContent).toEqual({});
      expect(readFieldsOf("account.second")).not.toContain("description");
      expect(readFieldsOf("account.second")).not.toContain("title");
    },
  );
});
