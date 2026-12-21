import { describe, expect, expectTypeOf, it } from "vitest";
import { authClient } from "../client";

type MagicLinkInput = Parameters<typeof authClient.signIn.magicLink>[0];

describe("authClient magic link", () => {
  it("exposes signIn.magicLink", () => {
    expect(typeof authClient.signIn.magicLink).toBe("function");
  });

  it("types signIn.magicLink with the email and callbackURL the form sends", () => {
    expectTypeOf<MagicLinkInput>().toHaveProperty("email");
    expectTypeOf<MagicLinkInput>().toHaveProperty("callbackURL");
  });
});
