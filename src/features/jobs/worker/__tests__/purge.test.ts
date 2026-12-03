// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { purgeMatchPattern, runPurgeCli } from "../purge";

function silentIo() {
  const errors: string[] = [];
  return {
    errors,
    io: {
      info: () => undefined,
      error: (message: string) => errors.push(message),
    },
  };
}

const UNREACHABLE_ENV = {
  REDIS_URL: "redis://127.0.0.1:1/15",
  JOBS_PREFIX: "t9a_unit_test",
};

describe("purgeMatchPattern", () => {
  it("matches keys under <prefix>: only", () => {
    expect(purgeMatchPattern("app")).toBe("app:*");
  });

  test.prop([fc.stringMatching(/^[a-z0-9_-]{1,40}$/)])(
    "is the prefix followed by a colon and a single star",
    (prefix) => {
      expect(purgeMatchPattern(prefix)).toBe(`${prefix}:*`);
    },
  );
});

describe("runPurgeCli guards", () => {
  it("refuses without --yes before touching Redis", async () => {
    const { io, errors } = silentIo();

    const code = await runPurgeCli({
      argv: [],
      env: { ...UNREACHABLE_ENV, NODE_ENV: "development" },
      io,
    });

    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("--yes");
  });

  it("refuses --force without --yes", async () => {
    const { io } = silentIo();

    const code = await runPurgeCli({
      argv: ["--force"],
      env: { ...UNREACHABLE_ENV, NODE_ENV: "production" },
      io,
    });

    expect(code).toBe(1);
  });

  it("refuses in production without --force before touching Redis", async () => {
    const { io, errors } = silentIo();

    const code = await runPurgeCli({
      argv: ["--yes"],
      env: { ...UNREACHABLE_ENV, NODE_ENV: "production" },
      io,
    });

    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("--force");
  });
});

describe("runPurgeCli with Redis unreachable", () => {
  it("exits 1 within seconds and names Redis host and port without the password", async () => {
    const { io, errors } = silentIo();
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    process.on("uncaughtException", onUnhandled);

    const code = await runPurgeCli({
      argv: ["--yes"],
      env: {
        REDIS_URL: "redis://:s3cr3tpw@127.0.0.1:1/15",
        JOBS_PREFIX: "t9a_unit_test",
        NODE_ENV: "development",
      },
      io,
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    process.off("unhandledRejection", onUnhandled);
    process.off("uncaughtException", onUnhandled);

    expect(code).toBe(1);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(
      "jobs:purge could not connect to Redis at 127.0.0.1:1",
    );
    expect(errors[0]).not.toContain("s3cr3tpw");
    expect(unhandled).toEqual([]);
  }, 10_000);
});
