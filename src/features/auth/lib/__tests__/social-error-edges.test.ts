import { describe, expect, it } from "vitest";
import { socialErrorMessage } from "../social-error";

const google = [{ id: "google", label: "Google" }];

describe("socialErrorMessage edge inputs", () => {
  it("maps the upper-case EMAIL_NOT_VERIFIED code to the email-not-verified key without values", () => {
    expect(
      socialErrorMessage({
        error: "EMAIL_NOT_VERIFIED",
        provider: "google",
        providers: google,
      }),
    ).toStrictEqual({ key: "auth.error-email-not-verified" });
  });

  it("maps the lower-case email_not_verified code to the same key without values", () => {
    expect(
      socialErrorMessage({
        error: "email_not_verified",
        provider: "google",
        providers: google,
      }),
    ).toStrictEqual({ key: "auth.error-email-not-verified" });
  });

  it("returns null for a null error", () => {
    expect(
      socialErrorMessage({
        error: null,
        provider: "google",
        providers: google,
      }),
    ).toBeNull();
  });

  it("returns null for an undefined error", () => {
    expect(
      socialErrorMessage({
        error: undefined,
        provider: "google",
        providers: google,
      }),
    ).toBeNull();
  });

  it("returns the generic key for a numeric error", () => {
    expect(
      socialErrorMessage({ error: 5, provider: "google", providers: google }),
    ).toStrictEqual({ key: "auth.error-social-generic" });
  });

  it("returns the generic key for an array error even when it holds a known code", () => {
    expect(
      socialErrorMessage({
        error: ["account_not_linked"],
        provider: "google",
        providers: google,
      }),
    ).toStrictEqual({ key: "auth.error-social-generic" });
  });
});
