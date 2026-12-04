// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const timingSafeEqualCalls = vi.hoisted(
  () => [] as Array<{ left: number; right: number }>,
);

vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:crypto")>();
  const timingSafeEqual: typeof actual.timingSafeEqual = (left, right) => {
    timingSafeEqualCalls.push({
      left: left.byteLength,
      right: right.byteLength,
    });
    return actual.timingSafeEqual(left, right);
  };
  return {
    ...actual,
    timingSafeEqual,
    default: { ...actual, timingSafeEqual },
  };
});

import {
  createBasicAuthGuard,
  FAILURE_WINDOW_MS,
  MAX_FAILED_ATTEMPTS,
  type BasicAuthGuard,
} from "../basic-auth";

const PASSWORD = "correct-horse-battery-staple";
const GOOD = `Basic ${Buffer.from(`admin:${PASSWORD}`).toString("base64")}`;
const WRONG_PASSWORD = `Basic ${Buffer.from("admin:wrong-password-entirely").toString("base64")}`;
const WRONG_USER = `Basic ${Buffer.from(`root:${PASSWORD}`).toString("base64")}`;
const ADDRESS = "1.1.1.1";

let clock = 0;
let guard: BasicAuthGuard;

function fail(address: string, times: number): void {
  for (let index = 0; index < times; index += 1) {
    guard.check(WRONG_PASSWORD, address);
  }
}

beforeEach(() => {
  clock = 0;
  guard = createBasicAuthGuard({
    user: "admin",
    password: PASSWORD,
    now: () => clock,
  });
  timingSafeEqualCalls.length = 0;
});

describe("constants", () => {
  it("allows 10 failures inside a 60 second window", () => {
    expect(MAX_FAILED_ATTEMPTS).toBe(10);
    expect(FAILURE_WINDOW_MS).toBe(60_000);
  });
});

describe("basic auth guard: header parsing", () => {
  it("rejects a missing header", () => {
    expect(guard.check(undefined, ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });

  it("rejects another scheme", () => {
    expect(guard.check("Bearer abc", ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });

  it("rejects a payload that is not base64", () => {
    expect(guard.check("Basic %%%not-base64", ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });

  it("rejects a payload without a colon", () => {
    const header = `Basic ${Buffer.from("admin").toString("base64")}`;

    expect(guard.check(header, ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });

  it("rejects the scheme with no payload", () => {
    expect(guard.check("Basic", ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
    expect(guard.check("Basic ", ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });

  it.each([
    ["the scheme text after another word", "Token basic "],
    ["a prefix glued to the scheme", "xBasic "],
    ["a leading space", " Basic "],
  ])(
    "rejects a valid payload with %s and counts it as a failure",
    (_label, scheme) => {
      const header = `${scheme}${Buffer.from(`admin:${PASSWORD}`).toString("base64")}`;

      expect(guard.check(header, ADDRESS)).toStrictEqual({
        status: "unauthorized",
      });
      fail(ADDRESS, 9);
      expect(guard.check(GOOD, ADDRESS)).toStrictEqual({
        status: "locked",
        retryAfterSeconds: 60,
      });
    },
  );

  it("rejects an empty header", () => {
    expect(guard.check("", ADDRESS)).toStrictEqual({ status: "unauthorized" });
  });
});

describe("basic auth guard: credentials", () => {
  it("accepts the configured user and password", () => {
    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({ status: "ok" });
  });

  it("accepts the scheme written in lower case", () => {
    expect(guard.check(GOOD.replace("Basic", "basic"), ADDRESS)).toStrictEqual({
      status: "ok",
    });
  });

  it("rejects a wrong user with the right password", () => {
    expect(guard.check(WRONG_USER, ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });

  it("rejects the right user with a wrong password", () => {
    expect(guard.check(WRONG_PASSWORD, ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });

  it("rejects the right password with different letter case", () => {
    const header = `Basic ${Buffer.from(`admin:${PASSWORD.toUpperCase()}`).toString("base64")}`;

    expect(guard.check(header, ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });

  it("rejects the right user with a different letter case", () => {
    const header = `Basic ${Buffer.from(`ADMIN:${PASSWORD}`).toString("base64")}`;

    expect(guard.check(header, ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });

  it("rejects a password that is a prefix of the configured one", () => {
    const header = `Basic ${Buffer.from("admin:correct-horse").toString("base64")}`;

    expect(guard.check(header, ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });

  it("rejects the configured password with extra characters appended", () => {
    const header = `Basic ${Buffer.from(`admin:${PASSWORD}x`).toString("base64")}`;

    expect(guard.check(header, ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });

  it("accepts a configured password that contains colons", () => {
    const colonGuard = createBasicAuthGuard({
      user: "admin",
      password: "a:b:c",
      now: () => clock,
    });
    const header = `Basic ${Buffer.from("admin:a:b:c").toString("base64")}`;

    expect(colonGuard.check(header, ADDRESS)).toStrictEqual({ status: "ok" });
  });

  it("splits at the first colon so a user cannot absorb part of the password", () => {
    const colonGuard = createBasicAuthGuard({
      user: "admin:a",
      password: "b:c",
      now: () => clock,
    });
    const header = `Basic ${Buffer.from("admin:a:b:c").toString("base64")}`;

    expect(colonGuard.check(header, ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });

  test.prop([
    fc.string({ minLength: 1 }).filter((value) => !value.includes(":")),
    fc.string({ minLength: 1 }),
  ])(
    "accepts exactly the configured pair and rejects an altered password",
    (user, password) => {
      const propertyGuard = createBasicAuthGuard({
        user,
        password,
        now: () => clock,
      });
      const encode = (secret: string) =>
        `Basic ${Buffer.from(`${user}:${secret}`).toString("base64")}`;

      expect(propertyGuard.check(encode(password), "9.9.9.9")).toStrictEqual({
        status: "ok",
      });
      expect(
        propertyGuard.check(encode(`${password}x`), "9.9.9.9"),
      ).toStrictEqual({ status: "unauthorized" });
    },
  );
});

describe("basic auth guard: constant-time comparison", () => {
  it("compares both user and password digests of 32 bytes even when the user is wrong", () => {
    guard.check(WRONG_USER, ADDRESS);

    expect(timingSafeEqualCalls).toStrictEqual([
      { left: 32, right: 32 },
      { left: 32, right: 32 },
    ]);
  });

  it("compares both digests when only the password is wrong", () => {
    guard.check(WRONG_PASSWORD, ADDRESS);

    expect(timingSafeEqualCalls).toStrictEqual([
      { left: 32, right: 32 },
      { left: 32, right: 32 },
    ]);
  });

  it("compares both digests when both are wrong", () => {
    const header = `Basic ${Buffer.from("root:nope").toString("base64")}`;

    guard.check(header, ADDRESS);

    expect(timingSafeEqualCalls).toStrictEqual([
      { left: 32, right: 32 },
      { left: 32, right: 32 },
    ]);
  });

  it("compares both digests on success", () => {
    guard.check(GOOD, ADDRESS);

    expect(timingSafeEqualCalls).toHaveLength(2);
  });
});

describe("basic auth guard: lockout", () => {
  it("returns unauthorized for ten failures and locked on the eleventh", () => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(guard.check(WRONG_PASSWORD, ADDRESS)).toStrictEqual({
        status: "unauthorized",
      });
    }

    expect(guard.check(WRONG_PASSWORD, ADDRESS)).toStrictEqual({
      status: "locked",
      retryAfterSeconds: 60,
    });
  });

  it("stays locked for the correct credentials", () => {
    fail(ADDRESS, 10);
    guard.check(WRONG_PASSWORD, ADDRESS);

    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({
      status: "locked",
      retryAfterSeconds: 60,
    });
  });

  it("is not locked after nine failures", () => {
    fail(ADDRESS, 9);

    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({ status: "ok" });
  });

  it("counts missing and malformed headers as failures", () => {
    guard.check(undefined, ADDRESS);
    guard.check("Bearer abc", ADDRESS);
    guard.check("Basic %%%not-base64", ADDRESS);
    guard.check(`Basic ${Buffer.from("admin").toString("base64")}`, ADDRESS);
    fail(ADDRESS, 6);

    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({
      status: "locked",
      retryAfterSeconds: 60,
    });
  });

  it("counts wrong users as failures", () => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      guard.check(WRONG_USER, ADDRESS);
    }

    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({
      status: "locked",
      retryAfterSeconds: 60,
    });
  });

  it("keeps addresses independent", () => {
    fail(ADDRESS, 10);

    expect(guard.check(GOOD, "2.2.2.2")).toStrictEqual({ status: "ok" });
    expect(guard.check(WRONG_PASSWORD, "2.2.2.2")).toStrictEqual({
      status: "unauthorized",
    });
  });

  it("does not add up failures of different addresses", () => {
    fail("3.3.3.3", 5);
    fail("4.4.4.4", 5);

    expect(guard.check(GOOD, "3.3.3.3")).toStrictEqual({ status: "ok" });
    expect(guard.check(GOOD, "4.4.4.4")).toStrictEqual({ status: "ok" });
  });

  it("treats IPv4 and IPv6 addresses as different clients", () => {
    fail("127.0.0.1", 10);

    expect(guard.check(GOOD, "::1")).toStrictEqual({ status: "ok" });
  });
});

describe("basic auth guard: window", () => {
  it("is still locked at 59999 ms with one second left", () => {
    fail(ADDRESS, 10);
    clock = 59_999;

    expect(guard.check(WRONG_PASSWORD, ADDRESS)).toStrictEqual({
      status: "locked",
      retryAfterSeconds: 1,
    });
  });

  it("is free again at 60000 ms for the correct credentials", () => {
    fail(ADDRESS, 10);
    clock = 60_000;

    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({ status: "ok" });
  });

  it("drops failures at exactly 60000 ms so a new failure is not locked", () => {
    fail(ADDRESS, 10);
    clock = 60_000;

    expect(guard.check(WRONG_PASSWORD, ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });

  it("rounds the retry delay up to whole seconds", () => {
    fail(ADDRESS, 10);
    clock = 30_001;

    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({
      status: "locked",
      retryAfterSeconds: 30,
    });
  });

  it("rounds up and not to the nearest second", () => {
    fail(ADDRESS, 10);
    clock = 30_999;

    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({
      status: "locked",
      retryAfterSeconds: 30,
    });
  });

  it("reports an exact number of seconds without rounding up further", () => {
    fail(ADDRESS, 10);
    clock = 30_000;

    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({
      status: "locked",
      retryAfterSeconds: 30,
    });
  });

  it("waits for the oldest failure to leave the window", () => {
    fail(ADDRESS, 1);
    clock = 10_000;
    fail(ADDRESS, 9);
    clock = 20_000;

    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({
      status: "locked",
      retryAfterSeconds: 40,
    });
  });

  it("frees the address when only the oldest failure leaves the window", () => {
    fail(ADDRESS, 1);
    clock = 10_000;
    fail(ADDRESS, 9);
    clock = 60_000;

    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({ status: "ok" });
  });

  it("counts only failures that are still inside the window", () => {
    fail(ADDRESS, 5);
    clock = 40_000;
    fail(ADDRESS, 4);
    clock = 70_000;
    fail(ADDRESS, 6);

    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({
      status: "locked",
      retryAfterSeconds: 30,
    });
  });

  it("does not lock when old failures plus new ones stay below the limit inside the window", () => {
    fail(ADDRESS, 9);
    clock = 60_000;
    fail(ADDRESS, 9);

    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({ status: "ok" });
  });
});

describe("basic auth guard: only failures count", () => {
  it("locks on the tenth failure even with a success in between", () => {
    fail(ADDRESS, 9);
    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({ status: "ok" });
    fail(ADDRESS, 1);

    expect(guard.check(WRONG_PASSWORD, ADDRESS)).toStrictEqual({
      status: "locked",
      retryAfterSeconds: 60,
    });
    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({
      status: "locked",
      retryAfterSeconds: 60,
    });
  });

  it("never locks an address with only successes", () => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      expect(guard.check(GOOD, ADDRESS)).toStrictEqual({ status: "ok" });
    }

    expect(guard.check(WRONG_PASSWORD, ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });

  it("does not let successes offset failures", () => {
    fail(ADDRESS, 5);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      guard.check(GOOD, ADDRESS);
    }
    fail(ADDRESS, 4);

    expect(guard.check(WRONG_PASSWORD, ADDRESS)).toStrictEqual({
      status: "unauthorized",
    });
  });
});

describe("basic auth guard: locked attempts record nothing", () => {
  it("frees the address at 60000 ms after fifty locked attempts", () => {
    fail(ADDRESS, 10);
    clock = 30_000;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      expect(guard.check(WRONG_PASSWORD, ADDRESS).status).toBe("locked");
    }
    clock = 60_000;

    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({ status: "ok" });
  });

  it("keeps the retry delay tied to the first failures while locked attempts continue", () => {
    fail(ADDRESS, 10);
    clock = 30_000;
    guard.check(WRONG_PASSWORD, ADDRESS);
    clock = 45_000;

    expect(guard.check(GOOD, ADDRESS)).toStrictEqual({
      status: "locked",
      retryAfterSeconds: 15,
    });
  });
});
