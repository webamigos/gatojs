import { describe, expect, it } from "vitest";
import extensionPoints from "../extension-points.json";

describe("auth.sign-in-form extension point", () => {
  it("tells a replacement to request a link through authClient only and never post natively to social sign-in", () => {
    expect(extensionPoints.components["auth.sign-in-form"].description).toBe(
      "Replace or wrap the sign-in form. A replacement uses authClient (signIn.magicLink({ email, callbackURL }) only), no native POST to /api/auth/sign-in/social.",
    );
  });

  it("fits the description in 160 characters", () => {
    expect(
      extensionPoints.components["auth.sign-in-form"].description.length,
    ).toBe(156);
  });
});
