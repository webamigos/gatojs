import { fc, test } from "@fast-check/vitest";
import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { composePorts, isPortFree, pickPorts } from "../ports";

const freeExcept =
  (...taken: number[]) =>
  async (port: number) =>
    !taken.includes(port);

describe("pickPorts", () => {
  it("starts from the base port and moves to the next free one", async () => {
    const ports = await pickPorts({}, ["db", "mail"], freeExcept(5470, 8045));
    expect(ports).toEqual({
      DB_PORT: 5471,
      MAILPIT_UI_PORT: 8046,
      MAILPIT_SMTP_PORT: 1045,
    });
  });

  it("skips a run of taken ports", async () => {
    const ports = await pickPorts(
      {},
      ["db", "mail"],
      freeExcept(5470, 5471, 5472),
    );
    expect(ports.DB_PORT).toBe(5473);
  });

  it("keeps an existing value without checking it", async () => {
    const ports = await pickPorts(
      { DB_PORT: "5432" },
      ["db", "mail"],
      freeExcept(5432),
    );
    expect(ports.DB_PORT).toBe(5432);
  });

  it("treats an empty value as unset", async () => {
    const ports = await pickPorts(
      { DB_PORT: "" },
      ["db", "mail"],
      freeExcept(),
    );
    expect(ports.DB_PORT).toBe(5470);
  });

  it("never gives one port to two keys", async () => {
    const ports = await pickPorts(
      {},
      ["db", "mail", "minio", "minio-init"],
      freeExcept(9020),
    );
    expect(ports.MINIO_PORT).toBe(9021);
    expect(ports.MINIO_CONSOLE_PORT).toBe(9022);
  });

  it("picks the redis port only when redis is started", async () => {
    const without = await pickPorts({}, ["db", "mail"], freeExcept());
    const withRedis = await pickPorts(
      {},
      ["db", "mail", "redis"],
      freeExcept(),
    );
    expect(without).not.toHaveProperty("REDIS_PORT");
    expect(withRedis.REDIS_PORT).toBe(6390);
  });

  it("picks the minio ports only when minio is started", async () => {
    const without = await pickPorts({}, ["db", "mail"], freeExcept());
    expect(without).not.toHaveProperty("MINIO_PORT");
    expect(without).not.toHaveProperty("MINIO_CONSOLE_PORT");
  });

  it("throws when no port is free", async () => {
    await expect(
      pickPorts({}, ["db", "mail"], async (port) => port < 5470),
    ).rejects.toThrow("No free port found for DB_PORT from 5470");
  });

  it("throws on a value that is not a port number", async () => {
    await expect(
      pickPorts({ DB_PORT: "abc" }, ["db", "mail"], freeExcept()),
    ).rejects.toThrow(
      'DB_PORT must be a port number from 1 to 65535 (got: "abc")',
    );
  });

  it("throws on a port above 65535", async () => {
    await expect(
      pickPorts({ DB_PORT: "70000" }, ["db", "mail"], freeExcept()),
    ).rejects.toThrow(
      'DB_PORT must be a port number from 1 to 65535 (got: "70000")',
    );
  });

  test.prop([
    fc.uniqueArray(fc.integer({ min: 5470, max: 5600 }), { maxLength: 40 }),
  ])("returns distinct ports that are free", async (taken) => {
    const ports = await pickPorts(
      {},
      ["db", "mail", "redis", "minio", "minio-init"],
      freeExcept(...taken),
    );
    const values = Object.values(ports);
    expect(new Set(values).size).toBe(values.length);
    expect(taken).not.toContain(ports.DB_PORT);
  });
});

describe("pickPorts existing values and boundaries", () => {
  it("reserves an existing port so no other key gets it", async () => {
    const ports = await pickPorts(
      { MAILPIT_UI_PORT: "5470" },
      ["db", "mail"],
      freeExcept(),
    );
    expect(ports).toEqual({
      DB_PORT: 5471,
      MAILPIT_UI_PORT: 5470,
      MAILPIT_SMTP_PORT: 1045,
    });
  });

  it("reserves an existing port of a later key against an earlier key", async () => {
    const ports = await pickPorts(
      { MAILPIT_SMTP_PORT: "5470", DB_PORT: "" },
      ["db", "mail"],
      freeExcept(),
    );
    expect(ports.DB_PORT).toBe(5471);
  });

  it("accepts 1 and 65535", async () => {
    const low = await pickPorts({ DB_PORT: "1" }, ["db"], freeExcept());
    const high = await pickPorts({ DB_PORT: "65535" }, ["db"], freeExcept());
    expect(low.DB_PORT).toBe(1);
    expect(high.DB_PORT).toBe(65535);
  });

  it.each(["0", "65536", "12ab", "ab12", "1.5", "-1"])(
    "rejects %s",
    async (value) => {
      await expect(
        pickPorts({ DB_PORT: value }, ["db"], freeExcept()),
      ).rejects.toThrow(
        `DB_PORT must be a port number from 1 to 65535 (got: "${value}")`,
      );
    },
  );

  it("finds the last port 65535 when everything below is taken", async () => {
    const ports = await pickPorts({}, ["db"], async (port) => port === 65535);
    expect(ports.DB_PORT).toBe(65535);
  });
});

describe("isPortFree", () => {
  it("is false while a server listens and true after it closes", async () => {
    const server = createServer();
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("no address");
    }
    expect(await isPortFree(address.port)).toBe(false);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    expect(await isPortFree(address.port)).toBe(true);
  });
});

describe("composePorts", () => {
  it("uses Compose defaults for every key of the requested services", () => {
    expect(composePorts({}, ["db", "mail", "redis", "minio"])).toStrictEqual({
      DB_PORT: 5432,
      MAILPIT_UI_PORT: 8025,
      MAILPIT_SMTP_PORT: 1025,
      REDIS_PORT: 6379,
      MINIO_PORT: 9000,
      MINIO_CONSOLE_PORT: 9001,
    });
  });

  it("prefers env values and falls back to the default for an empty value", () => {
    expect(
      composePorts({ DB_PORT: "5433", REDIS_PORT: "" }, ["db", "redis"]),
    ).toStrictEqual({ DB_PORT: 5433, REDIS_PORT: 6379 });
  });

  it("adds no key for a service it does not know", () => {
    expect(composePorts({}, ["db", "unknown"])).toStrictEqual({
      DB_PORT: 5432,
    });
    expect(Object.keys(composePorts({}, ["unknown"]))).toEqual([]);
  });
});
