import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { failure } = vi.hoisted(() => ({
  failure: { ofTheAuthSetup: null as Error | null },
}));

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/shared/lib/auth/request-auth", () => ({
  readAuthoritativeSession: async () => ({
    session: { id: "session-1" },
    user: { id: "user-1", email: "anna@example.com" },
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: {
    get $context() {
      return failure.ofTheAuthSetup === null
        ? Promise.resolve({ secret: "s".repeat(32) })
        : Promise.reject(failure.ofTheAuthSetup);
    },
  },
}));

import { captureLogs, type LogCapture } from "@/test/logs";
import { chooseOrganizationCommand } from "../services/commands/choose-organization-command";

const FAILED = {
  success: false,
  code: "mcp.connect-failed",
  error: "Could not save your choice. Try again.",
};
const CHOICE = { oauthQuery: "client_id=client-1", organizationId: "org-1" };

let logs: LogCapture;

beforeEach(() => {
  failure.ofTheAuthSetup = null;
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

describe("choosing an organization", () => {
  it.each([
    ["nothing", undefined],
    ["no link", { organizationId: "org-1" }],
    ["no organization", { oauthQuery: "client_id=client-1" }],
    [
      "a list of organizations",
      { oauthQuery: "client_id=client-1", organizationId: ["org-1"] },
    ],
  ])(
    "fails without a line in the log when it is sent with %s",
    async (_label, input) => {
      expect(await chooseOrganizationCommand(input)).toEqual(FAILED);
      expect(logs.records).toEqual([]);
    },
  );

  it("fails the same, with a line for the operator, when the server fails", async () => {
    failure.ofTheAuthSetup = new Error("connection refused");

    expect(await chooseOrganizationCommand(CHOICE)).toEqual(FAILED);
    expect(logs.records).toMatchObject([
      { level: "error", message: "mcp.connect-failed" },
    ]);
  });

  it("says that a link without a signature is not valid", async () => {
    expect(await chooseOrganizationCommand(CHOICE)).toEqual({
      success: false,
      code: "mcp.connect-expired",
      error:
        "This link has expired or is not valid. Start again from your AI app.",
    });
  });
});
