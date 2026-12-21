import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));

import { signInPageMessages } from "../sign-in-page-notice";

describe("signInPageMessages with the magic-link marker", () => {
  it("reads the error with the magic-link map", () => {
    expect(
      signInPageMessages({ method: "magic-link", error: "INVALID_TOKEN" }),
    ).toEqual({ error: { key: "auth.error-magic-link-invalid" } });
  });

  it("keeps the social map without the marker", () => {
    expect(signInPageMessages({ error: "INVALID_TOKEN" })).toEqual({
      error: { key: "auth.error-social-generic" },
    });
  });

  it("returns no message for the marker alone", () => {
    expect(signInPageMessages({ method: "magic-link" })).toStrictEqual({});
  });

  it("shows the magic-link impersonation text, not the social one", () => {
    expect(
      signInPageMessages({
        method: "magic-link",
        error: "IMPERSONATION_BLOCKED",
      }),
    ).toEqual({ error: { key: "auth.error-magic-link-impersonating" } });
  });

  it("shows the magic-link generic text for an unknown code", () => {
    expect(
      signInPageMessages({ method: "magic-link", error: "weird" }),
    ).toEqual({ error: { key: "auth.error-magic-link-generic" } });
  });

  it("uses the first value of a repeated marker and error", () => {
    expect(
      signInPageMessages({
        method: ["magic-link", "social"],
        error: ["INVALID_TOKEN", "weird"],
      }),
    ).toEqual({ error: { key: "auth.error-magic-link-invalid" } });
  });

  it("uses the social map for another method value", () => {
    expect(
      signInPageMessages({ method: "social", error: "INVALID_TOKEN" }),
    ).toEqual({ error: { key: "auth.error-social-generic" } });
  });
});
