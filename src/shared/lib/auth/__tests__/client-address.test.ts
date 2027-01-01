import { fc, test } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockAuth } = vi.hoisted(() => {
  // WHY: better-auth answers 127.0.0.1 in tests, and Vitest sets both variables.
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("TEST", "false");
  return { mockAuth: { options: {} as Record<string, unknown> } };
});

vi.mock("@/shared/lib/auth", () => ({ auth: mockAuth }));

async function addressOf(headers: Record<string, string>) {
  const { clientAddress } = await import("../client-address");
  return clientAddress(
    new Request("http://localhost/api/v1/organization", { headers }),
  );
}

beforeEach(() => {
  mockAuth.options = {};
});

describe("clientAddress in production without trusted proxies", () => {
  it("is the single address of X-Forwarded-For", async () => {
    expect(await addressOf({ "x-forwarded-for": "203.0.113.7" })).toBe(
      "203.0.113.7",
    );
  });

  it.each([
    [
      "a chain a caller can write",
      { "x-forwarded-for": "1.1.1.1, 203.0.113.7" },
    ],
    ["no header", {}],
    ["an empty header", { "x-forwarded-for": "" }],
    ["text that is not an address", { "x-forwarded-for": "gateway" }],
    ["an address in another header", { "x-real-ip": "203.0.113.7" }],
  ])("is null for %s", async (_label, headers) => {
    expect(await addressOf(headers as Record<string, string>)).toBeNull();
  });

  test.prop([fc.ipV4()])(
    "is any single IPv4 address unchanged",
    async (address) => {
      expect(await addressOf({ "x-forwarded-for": address })).toBe(address);
    },
  );

  test.prop([fc.array(fc.ipV4(), { minLength: 2, maxLength: 5 })])(
    "never trusts a chain",
    async (chain) => {
      expect(await addressOf({ "x-forwarded-for": chain.join(", ") })).toBe(
        null,
      );
    },
  );
});

describe("clientAddress of headers without a request", () => {
  async function addressOfHeaders(headers: Record<string, string>) {
    const { clientAddress } = await import("../client-address");
    return clientAddress(new Headers(headers));
  }

  it("is the single address of X-Forwarded-For", async () => {
    expect(await addressOfHeaders({ "x-forwarded-for": "203.0.113.7" })).toBe(
      "203.0.113.7",
    );
  });

  it("is null for a chain a caller can write and for no header", async () => {
    expect(
      await addressOfHeaders({ "x-forwarded-for": "1.1.1.1, 203.0.113.7" }),
    ).toBeNull();
    expect(await addressOfHeaders({})).toBeNull();
  });
});

describe("clientAddress with the settings of the app", () => {
  it("skips the trusted proxies of auth.options", async () => {
    mockAuth.options = {
      advanced: { ipAddress: { trustedProxies: ["10.0.0.0/8"] } },
    };

    expect(
      await addressOf({ "x-forwarded-for": "1.1.1.1, 203.0.113.7, 10.0.0.1" }),
    ).toBe("203.0.113.7");
  });

  it("reads the address header of auth.options", async () => {
    mockAuth.options = {
      advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    };

    expect(
      await addressOf({
        "cf-connecting-ip": "203.0.113.7",
        "x-forwarded-for": "1.1.1.1",
      }),
    ).toBe("203.0.113.7");
  });
});
