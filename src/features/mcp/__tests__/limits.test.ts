import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { counted, limiter } = vi.hoisted(() => {
  const keys: unknown[] = [];
  const count = (kind: string) => ({
    peek: async (key: string) => {
      keys.push([`${kind} asked`, key]);
      return { allowed: false, remaining: 0, resetSeconds: 42 };
    },
    consume: async (key: string, rule: unknown) => {
      keys.push([`${kind} counted`, key, rule]);
      return { allowed: true, remaining: 6, resetSeconds: 60 };
    },
  });
  return { counted: keys, limiter: count };
});

vi.mock("@/env", () => ({ env: { MCP_RATE_LIMIT_PER_MINUTE: 7 } }));
vi.mock("@/shared/lib/rate-limit/api-limiters", () => ({
  addressLimiter: () => limiter("address"),
  credentialLimiter: () => limiter("credential"),
}));

import {
  blockedAddressSeconds,
  consumeCall,
  countFailedCall,
} from "../services/limits";
import { captureLogs, type LogCapture } from "@/test/logs";

const MARKS_OF_THE_PROCESS = [
  Symbol.for("gatojs.mcp.failure-log"),
  Symbol.for("gatojs.mcp.no-address-warned"),
];

let logs: LogCapture;

beforeEach(() => {
  counted.length = 0;
  for (const mark of MARKS_OF_THE_PROCESS) {
    Reflect.deleteProperty(globalThis, mark);
  }
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

describe("the limit of an app", () => {
  it("counts each person in each organization apart, up to the setting", async () => {
    expect(
      await consumeCall({
        clientId: "client-1",
        userId: "user-1",
        organizationId: "organization-1",
        scopes: ["mcp:read"],
        issuedAtSeconds: 0,
      }),
    ).toEqual({
      quotas: [{ name: "default", max: 7, remaining: 6, resetSeconds: 60 }],
      retryAfterSeconds: null,
    });
    expect(counted).toEqual([
      [
        "credential counted",
        "credential:oauth_client:client-1:user-1:organization-1:default",
        { windowSeconds: 60, max: 7 },
      ],
    ]);
  });
});

describe("the limit of an address without a valid token", () => {
  it("is counted for this endpoint only", async () => {
    expect(await blockedAddressSeconds("198.51.100.7")).toBe(42);
    await countFailedCall("198.51.100.7", "invalid");

    expect(counted).toEqual([
      ["address asked", "address:198.51.100.7:mcp-failures"],
      [
        "address counted",
        "address:198.51.100.7:mcp-failures",
        { windowSeconds: 60, max: 60 },
      ],
    ]);
  });

  it("names the endpoint and the token in the log", async () => {
    await countFailedCall("198.51.100.7", "invalid");
    await blockedAddressSeconds(null);

    expect(logs.records).toMatchObject([
      {
        level: "warn",
        message: "[MCP] Calls without a valid token",
        attributes: { address: "198.51.100.7", reason: "invalid", count: 1 },
      },
      {
        level: "warn",
        message:
          "[MCP] No trusted client address, the failure limit per address is off",
      },
    ]);
  });

  it("shares its log interval with the other copies of the module only", async () => {
    await countFailedCall("198.51.100.7", "invalid");
    await blockedAddressSeconds(null);

    expect(MARKS_OF_THE_PROCESS.filter((mark) => mark in globalThis)).toEqual(
      MARKS_OF_THE_PROCESS,
    );
  });
});
