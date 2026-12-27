import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { showToolCallInDevConsole } from "../services/tool-call-probe";

const CONNECTION = {
  clientId: "client-1",
  userId: "user-1",
  organizationId: "org-1",
  scopes: ["mcp:read"],
  issuedAtSeconds: 1,
};

let recorded: { kind: string; data: unknown }[];

beforeEach(() => {
  recorded = [];
  installDevtoolsSink(
    { record: (kind, data) => recorded.push({ kind, data }) },
    () => undefined,
  );
});

afterEach(removeDevtoolsSink);

describe("the outcome of a tool call in the dev console", () => {
  it.each([
    ["account.report", "ok", "ok"],
    ["account.report", "failed", "error"],
    ["account.report", "error", "error"],
    ["account.report", "denied", "refused"],
    ["account.report", "invalid_input", "refused"],
    ["account.report", "mutation_denied", "refused"],
    ["account.report", "rate_limited", "refused"],
    ["unknown", "denied", "unknown-tool"],
    ["unknown", "rate_limited", "refused"],
    ["unknown", "error", "error"],
  ] as const)("of %s that ended as %s is %s", (operation, outcome, shown) => {
    showToolCallInDevConsole(
      { connection: CONNECTION, operation, correlationId: "c-1" },
      { outcome, durationMs: null },
    );

    expect(recorded).toEqual([
      {
        kind: "mcp.tool-call",
        data: {
          tool: operation,
          client: "client-1",
          scope: "mcp:read",
          outcome: shown,
          organizationId: "org-1",
          durationMs: null,
        },
      },
    ]);
  });
});
