import { describe, expect, it } from "vitest";
import extensionPoints from "../extension-points.json";

describe("auth.sign-in-form extension point", () => {
  it("tells a replacement how to request a sign-in link", () => {
    expect(
      extensionPoints.components["auth.sign-in-form"].description,
    ).toContain(
      "A replacement requests a link with authClient.signIn.magicLink({ email, callbackURL }) only.",
    );
  });
});
