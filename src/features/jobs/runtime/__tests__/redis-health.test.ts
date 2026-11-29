// @vitest-environment node
import type { Logger } from "@gatojs/observability";
import { afterEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/shared/lib/logger";
import {
  checkEvictionPolicy,
  RedisEvictionPolicyError,
  type RedisConfigClient,
} from "../redis-health";

type LogLevel = "debug" | "info" | "warn" | "error";

interface LogEntry {
  level: LogLevel;
  message: string;
  attributes: Record<string, unknown> | undefined;
}

const UNVERIFIED_WARNING =
  "redis maxmemory-policy could not be read; make sure it is noeviction";

function recordingLogger(): Logger & { entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const method =
    (level: LogLevel) =>
    (message: string, attributes?: Record<string, unknown>) => {
      entries.push({ level, message, attributes });
    };
  return {
    entries,
    debug: method("debug"),
    info: method("info"),
    warn: method("warn"),
    error: method("error"),
  };
}

function answering(answer: unknown): RedisConfigClient {
  return {
    config: async (subcommand, parameter) =>
      subcommand === "GET" && parameter === "maxmemory-policy" ? answer : [],
  };
}

function rejecting(error: Error): RedisConfigClient {
  return {
    config: async () => {
      throw error;
    },
  };
}

async function refusal(client: RedisConfigClient): Promise<Error> {
  const outcome = await checkEvictionPolicy(client, recordingLogger()).then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(outcome).toBeInstanceOf(RedisEvictionPolicyError);
  return outcome as Error;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("checkEvictionPolicy", () => {
  it("refuses allkeys-lru in the array answer", async () => {
    const error = await refusal(answering(["maxmemory-policy", "allkeys-lru"]));

    expect(error.name).toBe("RedisEvictionPolicyError");
    expect(error.message).toBe(
      "redis maxmemory-policy is allkeys-lru, expected noeviction",
    );
  });

  it("refuses any other non-noeviction policy, naming it", async () => {
    const error = await refusal(
      answering(["maxmemory-policy", "volatile-lru"]),
    );

    expect(error.message).toBe(
      "redis maxmemory-policy is volatile-lru, expected noeviction",
    );
  });

  it("refuses allkeys-lru in the object answer", async () => {
    const error = await refusal(
      answering({ "maxmemory-policy": "allkeys-lru" }),
    );

    expect(error.message).toBe(
      "redis maxmemory-policy is allkeys-lru, expected noeviction",
    );
  });

  it("accepts noeviction in the array answer without a warning", async () => {
    const log = recordingLogger();

    const result = await checkEvictionPolicy(
      answering(["maxmemory-policy", "noeviction"]),
      log,
    );

    expect(result).toStrictEqual({ status: "ok" });
    expect(log.entries).toStrictEqual([]);
  });

  it("accepts noeviction in the object answer", async () => {
    const result = await checkEvictionPolicy(
      answering({ "maxmemory-policy": "noeviction" }),
      recordingLogger(),
    );

    expect(result).toStrictEqual({ status: "ok" });
  });

  it("warns and reports unverified when CONFIG is forbidden", async () => {
    const log = recordingLogger();

    const result = await checkEvictionPolicy(
      rejecting(
        new Error(
          "NOPERM this user has no permissions to run the 'config' command",
        ),
      ),
      log,
    );

    expect(result).toStrictEqual({ status: "unverified" });
    expect(log.entries).toHaveLength(1);
    expect(log.entries[0]?.level).toBe("warn");
    expect(log.entries[0]?.message).toBe(UNVERIFIED_WARNING);
    expect(log.entries[0]?.attributes).toHaveProperty("error");
  });

  it.each([
    ["an empty array", []],
    ["an array without a value", ["maxmemory-policy"]],
    ["an empty object", {}],
    ["null", null],
    ["undefined", undefined],
    ["an array naming another parameter", ["other", "x"]],
    ["an empty policy", ["maxmemory-policy", ""]],
    ["an empty policy in the object form", { "maxmemory-policy": "" }],
  ])("warns and reports unverified for %s", async (_label, answer) => {
    const log = recordingLogger();

    const result = await checkEvictionPolicy(answering(answer), log);

    expect(result).toStrictEqual({ status: "unverified" });
    expect(
      log.entries.map((entry) => [entry.level, entry.message]),
    ).toStrictEqual([["warn", UNVERIFIED_WARNING]]);
    expect(log.entries[0]?.attributes).toStrictEqual({});
  });

  it("asks for maxmemory-policy with CONFIG GET", async () => {
    const result = await checkEvictionPolicy(
      answering(["maxmemory-policy", "noeviction"]),
      recordingLogger(),
    );

    expect(result).toStrictEqual({ status: "ok" });
  });

  it("warns through the shared logger when no log is given", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);

    const result = await checkEvictionPolicy(answering([]));

    expect(result).toStrictEqual({ status: "unverified" });
    expect(warn.mock.calls.map(([message]) => message)).toStrictEqual([
      UNVERIFIED_WARNING,
    ]);
  });
});
