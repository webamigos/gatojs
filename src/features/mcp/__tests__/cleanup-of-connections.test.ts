import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { database } = vi.hoisted(() => ({
  database: {
    failure: null as Error | null,
    apps: [] as { id: string; lastUse: Date }[],
  },
}));

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/prisma", () => {
  const answer = async (value: unknown) => {
    if (database.failure !== null) {
      throw database.failure;
    }
    return value;
  };
  const prisma = {
    mcpConnectSelection: {
      upsert: async () => undefined,
      deleteMany: () => answer({ count: 0 }),
      findMany: () => answer([]),
    },
    oauthRefreshToken: { deleteMany: () => answer({ count: 0 }) },
    oauthClient: {
      updateMany: () => answer({ count: 1 }),
      deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
        database.apps = database.apps.filter(
          ({ id }) => !where.id.in.includes(id),
        );
      },
    },
    $queryRaw: async (_strings: unknown, usedBefore: Date) =>
      answer(database.apps.filter(({ lastUse }) => lastUse < usedBefore)),
    $transaction: (work: (tx: unknown) => Promise<unknown>) => work(prisma),
  };
  return { prisma };
});

import { captureLogs, type LogCapture } from "@/test/logs";
import { noteUseOfApps } from "../services/app-use";
import { storeSelection } from "../services/connect-selection";
import { deleteGrants } from "../services/delete-grants";
import { deleteExpiredRefreshTokens } from "../services/expired-refresh-tokens";
import { deleteUnusedApps } from "../services/unused-apps";

const NOW = new Date("2027-01-31T10:00:00.000Z");
const CONNECTION = {
  sessionId: "session-1",
  userId: "user-1",
  clientId: "client-1",
};

let logs: LogCapture;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  database.failure = null;
  database.apps = [];
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
  vi.useRealTimers();
});

describe("apps nobody uses", () => {
  it("are the ones last used more than 30 days ago", async () => {
    database.apps = [
      { id: "older", lastUse: new Date("2027-01-01T09:59:59.999Z") },
      { id: "30 days", lastUse: new Date("2027-01-01T10:00:00.000Z") },
      { id: "yesterday", lastUse: new Date("2027-01-30T10:00:00.000Z") },
    ];

    await deleteUnusedApps();

    expect(database.apps.map(({ id }) => id)).toEqual(["30 days", "yesterday"]);
  });
});

describe("a step that fails and may be made up for later", () => {
  it.each<[string, () => Promise<void>, unknown[]]>([
    [
      "noting the use of an app",
      () => noteUseOfApps({ clientId: "client-1" }),
      [
        {
          message: "[MCP] The last use of an app was not noted",
          attributes: { err: "TypeError" },
        },
      ],
    ],
    [
      "deleting expired refresh tokens",
      () =>
        deleteExpiredRefreshTokens(
          { userId: "user-1", clientId: "client-1", organizationId: null },
          NOW,
        ),
      [
        {
          message: "[MCP] Expired refresh tokens were not deleted",
          attributes: { clientId: "client-1", err: "TypeError" },
        },
      ],
    ],
    [
      "deleting unused apps",
      () => deleteUnusedApps(),
      [
        {
          message: "[MCP] Unused apps were not deleted",
          attributes: { err: "TypeError" },
        },
      ],
    ],
    [
      "deleting old choices",
      () => storeSelection(CONNECTION, "organization-1"),
      [
        {
          message: "[MCP] The last use of an app was not noted",
          attributes: { err: "TypeError" },
        },
        {
          message: "[MCP] Old organization choices were not deleted",
          attributes: { err: "TypeError" },
        },
      ],
    ],
  ])(
    "stops nothing and leaves a warning: %s",
    async (_label, run, warnings) => {
      database.failure = new TypeError("secret detail");

      await expect(run()).resolves.toBeUndefined();

      expect(
        logs.records.map(({ level, message, attributes }) => ({
          level,
          message,
          attributes,
        })),
      ).toEqual(
        warnings.map((warning) => ({
          level: "warn",
          ...(warning as object),
        })),
      );
    },
  );
});

describe("deleting the grants of nobody", () => {
  it.each([{}, { userId: "" }, { userId: undefined, clientId: "" }])(
    "is refused for %j",
    async (scope) => {
      await expect(deleteGrants(scope)).rejects.toThrow(
        "deleteGrants needs a user, an app or an organization",
      );
    },
  );
});
