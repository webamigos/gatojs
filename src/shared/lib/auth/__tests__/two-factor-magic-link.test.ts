import { beforeEach, describe, expect, it, vi } from "vitest";

const { findToken, findUser } = vi.hoisted(() => ({
  findToken: vi.fn(),
  findUser: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    verification: { findFirst: findToken },
    user: {
      findUnique: findUser,
      findUniqueOrThrow: findUser,
      findFirst: findUser,
      findFirstOrThrow: findUser,
    },
  },
}));

import { secondFactorMagicLinkRedirect } from "../two-factor-magic-link";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const TOKEN = "fixture-token-anna";
const IDENTIFIER = "magic-link:vuSGIHype4y-uIV3LS3vp4V7Qhm00tLKppYjJFzoIRM";
const REFUSED =
  "http://localhost:3000/sign-in?method=magic-link&error=SECOND_FACTOR_REQUIRED";

let stored: { email: string; expiresAt: Date };
let users: { email: string; twoFactorEnabled: boolean | null }[];

function redirectFor(
  input: Partial<Parameters<typeof secondFactorMagicLinkRedirect>[0]> = {},
): Promise<string | null> {
  return secondFactorMagicLinkRedirect({
    token: TOKEN,
    errorCallbackURL: "/sign-in?method=magic-link",
    appUrl: "http://localhost:3000",
    now: NOW,
    ...input,
  });
}

beforeEach(() => {
  stored = {
    email: "anna@example.com",
    expiresAt: new Date("2027-01-15T10:15:00.000Z"),
  };
  users = [
    { email: "anna@example.com", twoFactorEnabled: true },
    { email: "basia@example.com", twoFactorEnabled: false },
    { email: "celina@example.com", twoFactorEnabled: null },
  ];
  findToken.mockImplementation(
    async ({
      where,
    }: {
      where: { identifier: string; expiresAt: { gt: Date } };
    }) =>
      where.identifier === IDENTIFIER && stored.expiresAt > where.expiresAt.gt
        ? {
            value: JSON.stringify({ type: "magic-link", email: stored.email }),
          }
        : null,
  );
  findUser.mockImplementation(
    async ({
      where: { email },
    }: {
      where: { email: string | { equals: string } };
    }) => {
      const exact = typeof email === "string";
      const wanted = exact ? email : email.equals.toLowerCase();
      return users.find((user) => user.email === wanted) ?? null;
    },
  );
});

describe("secondFactorMagicLinkRedirect", () => {
  it("sends a user with the factor on to the sign-in page", async () => {
    expect(await redirectFor()).toBe(REFUSED);
  });

  it("finds the user when the link was asked for with capital letters", async () => {
    stored.email = "Anna@Example.COM";

    expect(await redirectFor()).toBe(REFUSED);
  });

  it("keeps the locale and the query of the app's own error address", async () => {
    expect(
      await redirectFor({
        errorCallbackURL: "/en/sign-in?method=magic-link&error=OLD",
      }),
    ).toBe(
      "http://localhost:3000/en/sign-in?method=magic-link&error=SECOND_FACTOR_REQUIRED",
    );
  });

  it.each([
    undefined,
    "https://evil.example/x",
    "//evil.example/x",
    "javascript:alert(1)",
    "http://localhost:3000.evil.example/x",
  ])("stays in the app with errorCallbackURL %s", async (errorCallbackURL) => {
    expect(await redirectFor({ errorCallbackURL })).toBe(REFUSED);
  });

  it.each(["basia@example.com", "celina@example.com", "nobody@example.com"])(
    "does not touch the link of %s",
    async (email) => {
      stored.email = email;

      expect(await redirectFor()).toBeNull();
    },
  );

  it.each([undefined, "", "another-token"])(
    "leaves the token %s to the endpoint",
    async (token) => {
      expect(await redirectFor({ token })).toBeNull();
    },
  );

  it("leaves an expired token to the endpoint", async () => {
    stored.expiresAt = new Date("2027-01-15T09:59:59.000Z");

    expect(await redirectFor()).toBeNull();
  });

  it("fails when the user cannot be read", async () => {
    findUser.mockRejectedValue(new Error("database down"));

    await expect(redirectFor()).rejects.toThrow("database down");
  });

  it("fails when the token cannot be read", async () => {
    findToken.mockRejectedValue(new Error("database down"));

    await expect(redirectFor()).rejects.toThrow("database down");
  });
});
