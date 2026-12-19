import { describe, expect, it } from "vitest";
import { beforeSocialSignIn } from "../social-sign-in-hook";

const PATH = "/sign-in/social";
const INV_A = "11111111-1111-4111-8111-111111111111";

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

describe("beforeSocialSignIn refuses the ID token form", () => {
  it.each([
    ["an ID token object", { provider: "google", idToken: { token: "x" } }],
    [
      "an ID token with a nonce and a hint",
      {
        provider: "stub",
        idToken: { token: "x", nonce: "n" },
        additionalData: { invitationId: INV_A },
      },
    ],
    [
      "an ID token on a sign-up request",
      { provider: "github", idToken: { token: "x" }, requestSignUp: true },
    ],
  ])("%s → 400 SOCIAL_ID_TOKEN_NOT_SUPPORTED", async (_label, body) => {
    const error = await rejection(beforeSocialSignIn({ path: PATH, body }));

    expect(error).toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
      body: {
        code: "SOCIAL_ID_TOKEN_NOT_SUPPORTED",
        message: "Sign-in with an ID token is not supported",
      },
    });
  });
});

describe("beforeSocialSignIn ignores anything else that is not a valid hint", () => {
  it.each([
    ["a plain provider body", { provider: "google" }],
    ["a redirect body", { provider: "google", callbackURL: "/dashboard" }],
    [
      "a non-UUID invitation id",
      { provider: "google", additionalData: { invitationId: "not-a-uuid" } },
    ],
    [
      "a numeric invitation id",
      { provider: "google", additionalData: { invitationId: 42 } },
    ],
    [
      "an invitation id in an array",
      { provider: "google", additionalData: { invitationId: [INV_A] } },
    ],
    [
      "a top-level invitation id outside additionalData",
      { provider: "google", invitationId: INV_A },
    ],
    ["a string additionalData", { provider: "google", additionalData: "x" }],
    ["a null additionalData", { provider: "google", additionalData: null }],
    ["an empty body", {}],
    ["a null body", null],
    ["an undefined body", undefined],
  ])("%s resolves without an error", async (_label, body) => {
    expect(await rejection(beforeSocialSignIn({ path: PATH, body }))).toBe(
      null,
    );
  });
});

describe("beforeSocialSignIn on /link-social", () => {
  it.each([
    ["an ID token object", { provider: "google", idToken: { token: "x" } }],
    [
      "an ID token with a callback URL",
      {
        provider: "stub",
        idToken: { token: "x", nonce: "n" },
        callbackURL: "/account",
      },
    ],
  ])("%s → 400 SOCIAL_ID_TOKEN_NOT_SUPPORTED", async (_label, body) => {
    const error = await rejection(
      beforeSocialSignIn({ path: "/link-social", body }),
    );

    expect(error).toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
      body: {
        code: "SOCIAL_ID_TOKEN_NOT_SUPPORTED",
        message: "Sign-in with an ID token is not supported",
      },
    });
  });

  it("lets a plain link request through", async () => {
    expect(
      await rejection(
        beforeSocialSignIn({
          path: "/link-social",
          body: { provider: "google", callbackURL: "/account" },
        }),
      ),
    ).toBeNull();
  });
});

describe("beforeSocialSignIn on other paths", () => {
  it.each(["/list-accounts", "/sign-in/email", "/callback/google", "/sign-in"])(
    "ignores an ID token body on %s",
    async (path) => {
      expect(
        await rejection(
          beforeSocialSignIn({
            path,
            body: { provider: "google", idToken: { token: "x" } },
          }),
        ),
      ).toBeNull();
    },
  );
});
