import { fc, test } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { flow } = vi.hoisted(() => ({
  flow: { serverContext: {} as Record<string, unknown> },
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));

vi.mock("better-auth/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("better-auth/api")>()),
  addOAuthServerContext: async (values: Record<string, unknown>) => {
    flow.serverContext = { ...flow.serverContext, ...values };
  },
}));

import { beforeSocialSignIn } from "../social-sign-in-hook";

const INV_A = "11111111-1111-4111-8111-111111111111";
const INV_B = "22222222-2222-4222-8222-222222222222";
const PROOF = "kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk";

async function serverContextAfter(
  body: Record<string, unknown>,
  path = "/sign-in/social",
): Promise<Record<string, unknown>> {
  flow.serverContext = {};
  await beforeSocialSignIn({ path, body: { provider: "google", ...body } });
  return flow.serverContext;
}

beforeEach(() => {
  flow.serverContext = {};
});

describe("social sign-in with an invitation page as the callback URL", () => {
  it("carries the whole link value, with its proof", async () => {
    expect(
      await serverContextAfter({
        callbackURL: `/accept-invitation/${INV_A}_${PROOF}`,
      }),
    ).toEqual({
      invitationId:
        "11111111-1111-4111-8111-111111111111_kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk",
    });
  });

  it("carries a bare id from a page under a locale", async () => {
    expect(
      await serverContextAfter({
        callbackURL: `/en/accept-invitation/${INV_A}`,
      }),
    ).toEqual({ invitationId: "11111111-1111-4111-8111-111111111111" });
  });

  it("carries the whole link value from a page under a locale", async () => {
    expect(
      await serverContextAfter({
        callbackURL: `/pl/accept-invitation/${INV_A}_${PROOF}`,
      }),
    ).toEqual({
      invitationId:
        "11111111-1111-4111-8111-111111111111_kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk",
    });
  });

  test.prop([fc.uuid(), fc.stringMatching(/^[A-Za-z0-9_-]{43}$/)])(
    "carries every link value unchanged",
    async (id, proof) => {
      expect(
        await serverContextAfter({
          callbackURL: `/accept-invitation/${id}_${proof}`,
        }),
      ).toEqual({ invitationId: `${id}_${proof}` });
    },
  );
});

describe("social sign-in with an invitation in both places", () => {
  it("prefers the valid one of additionalData", async () => {
    expect(
      await serverContextAfter({
        additionalData: { invitationId: INV_A },
        callbackURL: `/accept-invitation/${INV_B}_${PROOF}`,
      }),
    ).toEqual({ invitationId: "11111111-1111-4111-8111-111111111111" });
  });

  it.each([
    ["a malformed invitation id", { invitationId: "x" }],
    ["a numeric invitation id", { invitationId: 42 }],
    ["no invitation id", { signupFields: {} }],
  ])(
    "reads the callback URL when additionalData has %s",
    async (_label, additionalData) => {
      expect(
        await serverContextAfter({
          additionalData,
          callbackURL: `/accept-invitation/${INV_B}`,
        }),
      ).toEqual({ invitationId: "22222222-2222-4222-8222-222222222222" });
    },
  );
});

describe("social sign-in with a callback URL that is no invitation page", () => {
  it.each([
    ["another page", "/dashboard"],
    ["another page with an id", `/refuse-invitation/${INV_A}`],
    ["the invitation page without an id", "/accept-invitation/"],
    ["an id that is not a uuid", "/accept-invitation/not-an-id"],
    ["another origin", `https://evil.example/accept-invitation/${INV_A}`],
    ["a protocol-relative origin", `//evil.example/accept-invitation/${INV_A}`],
    ["a query after the id", `/accept-invitation/${INV_A}?x=1`],
    ["a fragment after the id", `/accept-invitation/${INV_A}#x`],
    ["a query after the proof", `/accept-invitation/${INV_A}_${PROOF}?x=1`],
    ["a fragment after the proof", `/accept-invitation/${INV_A}_${PROOF}#x`],
    ["a number", 42],
    ["null", null],
    ["a list", [`/accept-invitation/${INV_A}`]],
    ["nothing", undefined],
  ])("carries no invitation for %s", async (_label, callbackURL) => {
    expect(await serverContextAfter({ callbackURL })).toEqual({});
  });
});

describe("linking a social account with an invitation page as the callback URL", () => {
  it("carries no invitation", async () => {
    expect(
      await serverContextAfter(
        { callbackURL: `/accept-invitation/${INV_A}_${PROOF}` },
        "/link-social",
      ),
    ).toEqual({});
  });
});
