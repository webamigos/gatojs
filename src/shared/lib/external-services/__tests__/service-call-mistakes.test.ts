import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ServiceRequestError } from "@/shared/lib/external-services";
import {
  CALLER,
  endingOf,
  endWorld,
  freezeTime,
  reportsAt,
  startService,
} from "./service-world";

const WRONG_LIMITS = [
  0,
  -1,
  1.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  2_147_483_648,
];
const LIST = { method: "GET", path: "/v1/reports", response: null } as const;

beforeEach(() => freezeTime());
afterEach(endWorld);

describe.each(["timeoutMs", "attemptTimeoutMs", "maxResponseBytes"] as const)(
  "the limit %s of a declaration",
  (field) => {
    it.each(WRONG_LIMITS)("cannot be %d", (value) => {
      expect(() =>
        reportsAt("http://reports:8000", { [field]: value }),
      ).toThrow(
        new ServiceRequestError(
          `${field} must be a whole number from 1 to 2147483647`,
        ),
      );
    });

    it.each([1, 2_147_483_647, undefined])("can be %s", (value) => {
      expect(reportsAt("http://reports:8000", { [field]: value }).id).toBe(
        "reports",
      );
    });
  },
);

describe("the limit timeoutMs of a call", () => {
  it.each(WRONG_LIMITS)("cannot be %d, and nothing is sent", async (value) => {
    const server = await startService({ status: 204 });

    await expect(
      reportsAt(server.url).call(CALLER, { ...LIST, timeoutMs: value }),
    ).rejects.toThrow(
      new ServiceRequestError(
        "timeoutMs must be a whole number from 1 to 2147483647",
      ),
    );

    expect(server.arrivals).toHaveLength(0);
  });

  it("can be 2147483647", async () => {
    const server = await startService({ status: 204 });

    await reportsAt(server.url).call(CALLER, {
      ...LIST,
      timeoutMs: 2_147_483_647,
    });

    expect(server.arrivals).toHaveLength(1);
  });
});

describe("a body that JSON cannot hold", () => {
  const circular: Record<string, unknown> = {};
  circular.customerEmail = { back: circular };

  it.each<[string, unknown]>([
    ["a circular object", circular],
    ["a BigInt in an object", { customerEmail: BigInt(1) }],
    ["a BigInt", BigInt(1)],
    ["a function", () => "customerEmail"],
  ])("such as %s is refused and nothing is sent", async (_label, body) => {
    const server = await startService({ status: 204 });

    const ending = await endingOf(
      reportsAt(server.url).call(CALLER, {
        method: "POST",
        path: "/v1/reports",
        body,
        idempotencyKey: null,
        response: null,
      }),
    );

    const error = "error" in ending ? ending.error : undefined;
    expect(error).toBeInstanceOf(ServiceRequestError);
    expect((error as Error).message).toBe("the body cannot be sent as JSON");
    expect(error).not.toHaveProperty("cause");
    expect((error as Error).stack).not.toContain("customerEmail");
    expect(server.arrivals).toHaveLength(0);
  });
});
