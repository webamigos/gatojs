import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { rateLimitHeaders } from "../rate-limit-headers";

const POLICY = /^"([a-z0-9-]+)";q=(\d+);w=60$/;
const QUOTA = /^"([a-z0-9-]+)";a=(\d+);w=(\d+)$/;

const quotaArbitrary = fc.record({
  name: fc.stringMatching(/^[a-z][a-z0-9-]{0,20}$/),
  max: fc.integer({ min: 1, max: 100_000 }),
  remaining: fc.integer({ min: 0, max: 100_000 }),
  resetSeconds: fc.integer({ min: 0, max: 60 }),
});

function itemsOf(header: string | undefined, item: RegExp): string[][] {
  return (header ?? "")
    .split(", ")
    .map((text) => item.exec(text)?.slice(1) ?? [text]);
}

describe("rateLimitHeaders", () => {
  it("writes the quota and the window of one policy", () => {
    expect(
      rateLimitHeaders([
        { name: "default", max: 300, remaining: 299, resetSeconds: 60 },
      ]),
    ).toEqual({
      "RateLimit-Policy": '"default";q=300;w=60',
      RateLimit: '"default";a=299;w=60',
    });
  });

  it("keeps the window of the policy when only 27 seconds are left", () => {
    expect(
      rateLimitHeaders([
        { name: "default", max: 300, remaining: 0, resetSeconds: 27 },
      ]),
    ).toEqual({
      "RateLimit-Policy": '"default";q=300;w=60',
      RateLimit: '"default";a=0;w=27',
    });
  });

  it("lists two policies in their order", () => {
    expect(
      rateLimitHeaders([
        { name: "default", max: 300, remaining: 299, resetSeconds: 60 },
        { name: "export", max: 5, remaining: 4, resetSeconds: 31 },
      ]),
    ).toEqual({
      "RateLimit-Policy": '"default";q=300;w=60, "export";q=5;w=60',
      RateLimit: '"default";a=299;w=60, "export";a=4;w=31',
    });
  });

  it("gives no headers without a policy", () => {
    expect(rateLimitHeaders([])).toEqual({});
  });

  test.prop([fc.array(quotaArbitrary, { minLength: 1, maxLength: 5 })])(
    "loses no policy and mixes up no numbers",
    (quotas) => {
      const headers = rateLimitHeaders(quotas);

      expect(itemsOf(headers["RateLimit-Policy"], POLICY)).toEqual(
        quotas.map(({ name, max }) => [name, String(max)]),
      );
      expect(itemsOf(headers.RateLimit, QUOTA)).toEqual(
        quotas.map(({ name, remaining, resetSeconds }) => [
          name,
          String(remaining),
          String(resetSeconds),
        ]),
      );
    },
  );
});
