import { APIError } from "better-auth/api";
import { describe, expect, it } from "vitest";
import { magicLinkVerifyErrorLocation } from "../magic-link-verify-error";

const BANNED = new APIError("FORBIDDEN", { code: "BANNED_USER", message: "x" });

describe("magicLinkVerifyErrorLocation", () => {
  it("sends a coded error to the error callback with error=<code>", () => {
    expect(
      magicLinkVerifyErrorLocation({
        returned: BANNED,
        errorCallbackURL: "/en/sign-in?method=magic-link",
        appUrl: "http://localhost:3000",
      }),
    ).toBe(
      "http://localhost:3000/en/sign-in?method=magic-link&error=BANNED_USER",
    );
  });

  it("falls back to the default-locale sign-in page with the magic-link marker", () => {
    expect(
      magicLinkVerifyErrorLocation({
        returned: BANNED,
        errorCallbackURL: undefined,
        appUrl: "http://localhost:3000",
      }),
    ).toBe("http://localhost:3000/sign-in?method=magic-link&error=BANNED_USER");
  });

  it("uses the code of the error it got", () => {
    expect(
      magicLinkVerifyErrorLocation({
        returned: new APIError("FORBIDDEN", {
          code: "SESSION_REFUSED",
          message: "y",
        }),
        errorCallbackURL: "/en/sign-in?method=magic-link",
        appUrl: "http://localhost:3000",
      }),
    ).toBe(
      "http://localhost:3000/en/sign-in?method=magic-link&error=SESSION_REFUSED",
    );
  });

  it("leaves a successful answer alone", () => {
    expect(
      magicLinkVerifyErrorLocation({
        returned: { status: true },
        errorCallbackURL: "/en/sign-in?method=magic-link",
        appUrl: "http://localhost:3000",
      }),
    ).toBeNull();
  });

  it("leaves an error without a code alone", () => {
    expect(
      magicLinkVerifyErrorLocation({
        returned: new APIError("FORBIDDEN", { message: "x" }),
        errorCallbackURL: "/en/sign-in?method=magic-link",
        appUrl: "http://localhost:3000",
      }),
    ).toBeNull();
  });

  it("leaves better-auth's own redirect alone", () => {
    expect(
      magicLinkVerifyErrorLocation({
        returned: new APIError("FOUND", undefined, {
          Location:
            "http://localhost:3000/en/sign-in?method=magic-link&error=INVALID_TOKEN",
        }),
        errorCallbackURL: "/en/sign-in?method=magic-link",
        appUrl: "http://localhost:3000",
      }),
    ).toBeNull();
  });

  it("answers null when nothing was returned", () => {
    expect(
      magicLinkVerifyErrorLocation({
        returned: undefined,
        errorCallbackURL: undefined,
        appUrl: "http://localhost:3000",
      }),
    ).toBeNull();
  });
  it("ignores an error callback on another origin and uses the default sign-in page", () => {
    expect(
      magicLinkVerifyErrorLocation({
        returned: BANNED,
        errorCallbackURL: "https://evil.example/x",
        appUrl: "http://localhost:3000",
      }),
    ).toBe("http://localhost:3000/sign-in?method=magic-link&error=BANNED_USER");
  });

  it("ignores a protocol-relative error callback and uses the default sign-in page", () => {
    expect(
      magicLinkVerifyErrorLocation({
        returned: BANNED,
        errorCallbackURL: "//evil.example/x",
        appUrl: "http://localhost:3000",
      }),
    ).toBe("http://localhost:3000/sign-in?method=magic-link&error=BANNED_USER");
  });

  it("uses the default sign-in page for an unparsable error callback", () => {
    expect(
      magicLinkVerifyErrorLocation({
        returned: BANNED,
        errorCallbackURL: "http://[",
        appUrl: "http://localhost:3000",
      }),
    ).toBe("http://localhost:3000/sign-in?method=magic-link&error=BANNED_USER");
  });

  it("leaves an error with an empty code alone", () => {
    expect(
      magicLinkVerifyErrorLocation({
        returned: new APIError("FORBIDDEN", { code: "", message: "x" }),
        errorCallbackURL: "/en/sign-in?method=magic-link",
        appUrl: "http://localhost:3000",
      }),
    ).toBeNull();
  });
});
