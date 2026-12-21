import { describe, expect, it } from "vitest";
import extensionPoints from "../extension-points.json";

describe("auth.sign-in-form extension point", () => {
  it("tells a replacement to call authClient and never post natively to social sign-in", () => {
    expect(extensionPoints.components["auth.sign-in-form"].description).toBe(
      "Replace or wrap the sign-in form. A replacement calls authClient (signupFields, signIn.magicLink), never posts natively to /api/auth/sign-in/social.",
    );
  });
});
