import { describe, expect, it } from "vitest";
import extensionPoints from "../extension-points.json";

describe("auth.sign-in-form extension point", () => {
  it("tells a replacement to use authClient only, never post natively to social sign-in and stop when a code is needed", () => {
    expect(extensionPoints.components["auth.sign-in-form"].description).toBe(
      "Replace or wrap the sign-in form. Use authClient only (signIn.magicLink({ email, callbackURL })), no native social POST; stop if data.twoFactorRedirect is true.",
    );
  });

  it("fits the description in 160 characters", () => {
    expect(
      extensionPoints.components["auth.sign-in-form"].description.length,
    ).toBeLessThanOrEqual(160);
  });
});
