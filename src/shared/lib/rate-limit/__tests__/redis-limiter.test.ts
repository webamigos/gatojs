import { describe, expect, it, vi } from "vitest";
import { createRedisLimiter } from "../redis-limiter";

const PREFIX = "gato:rate-limit:acme:";
const RULE = { windowSeconds: 60, max: 3 };

type Eval = Parameters<typeof createRedisLimiter>[0]["client"]["eval"];

function limiterWith(evalMock: Eval) {
  return createRedisLimiter({ client: { eval: evalMock }, prefix: PREFIX });
}

describe("createRedisLimiter", () => {
  it("counts under the prefixed key with the window in milliseconds", async () => {
    const evalMock = vi.fn().mockResolvedValue([1, 60_000]);

    await limiterWith(evalMock).consume("credential:api-key:k1:default", RULE);

    expect(evalMock).toHaveBeenCalledTimes(1);
    expect(evalMock).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "gato:rate-limit:acme:credential:api-key:k1:default",
      "60000",
    );
  });

  it("peeks at the same prefixed key", async () => {
    const evalMock = vi.fn().mockRejectedValue(new Error("stop"));

    await expect(limiterWith(evalMock).peek("a", RULE)).rejects.toThrow("stop");

    expect(evalMock).toHaveBeenCalledTimes(1);
    expect(evalMock.mock.calls[0]?.slice(1, 3)).toEqual([
      1,
      "gato:rate-limit:acme:a",
    ]);
  });

  it.each([
    [[1, 60_000], { allowed: true, remaining: 2, resetSeconds: 60 }],
    [[3, 26_001], { allowed: true, remaining: 0, resetSeconds: 27 }],
    [[4, 27_000], { allowed: false, remaining: 0, resetSeconds: 27 }],
    [[9, 1], { allowed: false, remaining: 0, resetSeconds: 1 }],
  ])("reads the script reply %j as %j", async (reply, expected) => {
    const limiter = limiterWith(vi.fn().mockResolvedValue(reply));

    expect(await limiter.consume("a", RULE)).toEqual(expected);
  });

  describe.each(["consume", "peek"] as const)("%s failures", (method) => {
    it("passes on the error of the client", async () => {
      const error = new Error("ECONNREFUSED");
      const limiter = limiterWith(vi.fn().mockRejectedValue(error));

      await expect(limiter[method]("a", RULE)).rejects.toBe(error);
    });

    it.each([
      ["a status string", "OK"],
      ["null", null],
      ["an object", {}],
      ["a bare number", 5],
      ["an empty array", []],
      ["one item", [1]],
      ["three items", [1, 10, 0]],
      ["a number and a string", [5, "x"]],
      ["a string and a number", ["x", 5]],
    ])("throws on a reply of %s", async (_, reply) => {
      const limiter = limiterWith(vi.fn().mockResolvedValue(reply));

      await expect(limiter[method]("a", RULE)).rejects.toThrow(
        new Error("Unexpected rate limit script reply"),
      );
    });
  });
});
