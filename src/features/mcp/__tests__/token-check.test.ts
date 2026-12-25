import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.APP_URL = "http://localhost:3000";
});
vi.mock("@/env", () => ({ env: { APP_URL: "http://localhost:3000" } }));
vi.mock("@/shared/lib/auth", () => import("./memory-auth-fixture"));

import { checkToken } from "../services/token-check";
import {
  claimsFor,
  createProofKey,
  secondsNow,
  storeSecondSigningKey,
  tokenFor,
  tokenOfAnotherKey,
} from "./mcp-token-fixture";
import { auth, tables } from "./memory-auth-fixture";

const HOLDER = {
  userId: "0190a000-0000-7000-8000-0000000000a1",
  clientId: "client-1",
  organizationId: "0190a000-0000-7000-8000-0000000000b1",
};
const CHALLENGE_WITHOUT_TOKEN =
  'Bearer resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/api/mcp", scope="mcp:read"';
const CHALLENGE_OF_A_BAD_TOKEN =
  'Bearer error="invalid_token", resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/api/mcp", scope="mcp:read"';

function checkWith(headers: Record<string, string>) {
  return checkToken(
    new Request("http://10.0.0.5:8080/api/mcp", { method: "POST", headers }),
  );
}

function check(token: string) {
  return checkWith({ authorization: `Bearer ${token}` });
}

async function expectRefusal(
  { claims, refusal }: Awaited<ReturnType<typeof checkToken>>,
  status: number,
  error: string,
  challenge: string,
): Promise<void> {
  expect(claims).toBeNull();
  expect(refusal?.status).toBe(status);
  expect(refusal?.headers.get("www-authenticate")).toBe(challenge);
  expect(await refusal?.json()).toEqual({ error });
}

// WHY: the library keeps the keys it read for a while, so each test runs hours after the last one.
const HOURS_BETWEEN_TESTS_MS = 7_200_000;
let now = Date.parse("2027-01-15T10:00:00.000Z");

beforeEach(async () => {
  now += HOURS_BETWEEN_TESTS_MS;
  vi.useFakeTimers({ toFake: ["Date"], now });
  tables.jwks?.splice(0);
  await tokenFor(HOLDER);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a token of this app", () => {
  it("gives its claims", async () => {
    expect(await check(await tokenFor(HOLDER))).toEqual({
      claims: expect.objectContaining({
        azp: "client-1",
        sub: "0190a000-0000-7000-8000-0000000000a1",
        org_id: "0190a000-0000-7000-8000-0000000000b1",
        scope: "mcp:read offline_access",
      }),
      refusal: null,
    });
  });

  it("bound to a key is accepted with a proof made for the public address", async () => {
    const key = createProofKey();
    const token = await tokenFor(HOLDER, { cnf: { jkt: key.thumbprint } });

    const { claims } = await checkWith({
      authorization: `DPoP ${token}`,
      dpop: key.proof(token),
    });

    expect(claims).toMatchObject({ azp: "client-1" });
  });

  it.each(["offline_access", "mcp:write"])(
    "with only the scope %s is refused and learns the one it needs",
    async (scope) => {
      await expectRefusal(
        await check(await tokenFor(HOLDER, { scope })),
        403,
        "insufficient_scope",
        'Bearer error="insufficient_scope", scope="mcp:read", resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/api/mcp"',
      );
    },
  );
});

describe("a call without a usable token", () => {
  it("learns where to connect when it has none", async () => {
    await expectRefusal(
      await checkWith({}),
      401,
      "unauthorized",
      CHALLENGE_WITHOUT_TOKEN,
    );
  });

  it.each<[string, () => Promise<string>]>([
    [
      "expired",
      () =>
        tokenFor(HOLDER, { iat: secondsNow() - 1000, exp: secondsNow() - 100 }),
    ],
    [
      "is for another resource",
      () => tokenFor(HOLDER, { aud: "https://other.example/api/mcp" }),
    ],
    ["names no client", () => tokenFor(HOLDER, { azp: undefined })],
    [
      "was signed by another key",
      async () => tokenOfAnotherKey(HOLDER, tables.jwks?.[0]?.id),
    ],
    ["is not a token", async () => JSON.stringify(claimsFor(HOLDER))],
  ])("does not learn that it %s", async (_label, badToken) => {
    await expectRefusal(
      await check(await badToken()),
      401,
      "unauthorized",
      CHALLENGE_OF_A_BAD_TOKEN,
    );
  });

  it("gets the same answer for a token that names neither of two keys", async () => {
    const secondKey = await storeSecondSigningKey();

    await expectRefusal(
      await check(secondKey.token(HOLDER, {})),
      401,
      "unauthorized",
      CHALLENGE_OF_A_BAD_TOKEN,
    );
  });
});

describe("keys that cannot be read", () => {
  it.each<[string, unknown]>([
    ["an error", new Error("connection refused")],
    [
      "an error with a code",
      Object.assign(new Error("connection refused"), { code: "ECONNREFUSED" }),
    ],
  ])("fail the check with %s, not the token", async (_label, failure) => {
    const token = await tokenFor(HOLDER);
    const { adapter } = await auth.$context;
    const readKeys = vi
      .spyOn(adapter, "findMany")
      .mockRejectedValue(failure as Error);

    try {
      await expect(check(token)).rejects.toBe(failure);
    } finally {
      readKeys.mockRestore();
    }
  });
});
