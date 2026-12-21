import { describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import { magicLinkVerifyUrl } from "../magic-link-verify-url";

const ORIGIN = "https://app.example.test";

function verifyParams(url: string): URLSearchParams {
  return new URL(url, ORIGIN).searchParams;
}

describe("magicLinkVerifyUrl", () => {
  it("builds the en verify url with localized callbacks and the magic-link marker", () => {
    expect(
      magicLinkVerifyUrl({
        token: "abc",
        next: "/settings",
        locale: "en",
        homePath: "/dashboard",
      }),
    ).toBe(
      "/api/auth/magic-link/verify?token=abc&callbackURL=%2Fen%2Fsettings&newUserCallbackURL=%2Fen%2Fdashboard&errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link",
    );
  });

  it("builds the default-locale verify url without a locale prefix", () => {
    expect(
      magicLinkVerifyUrl({
        token: "abc",
        next: "/settings",
        locale: "pl",
        homePath: "/dashboard",
      }),
    ).toBe(
      "/api/auth/magic-link/verify?token=abc&callbackURL=%2Fsettings&newUserCallbackURL=%2Fdashboard&errorCallbackURL=%2Fsign-in%3Fmethod%3Dmagic-link",
    );
  });

  it.each([
    ["a protocol-relative url", "//evil.com"],
    ["an absolute url", "https://evil.com"],
    ["a slash-backslash url", "/\\evil.com"],
    ["a relative path", "settings"],
    ["undefined", undefined],
    ["a number", 42],
    ["an array", ["/settings"]],
  ])("falls back to the home path when next is %s", (_label, next) => {
    expect(
      verifyParams(
        magicLinkVerifyUrl({
          token: "abc",
          next,
          locale: "en",
          homePath: "/dashboard",
        }),
      ).get("callbackURL"),
    ).toBe("/en/dashboard");
  });

  it("uses the given home path for the fallback and for new users", () => {
    const params = verifyParams(
      magicLinkVerifyUrl({
        token: "abc",
        next: "//evil.com",
        locale: "en",
        homePath: "/projects",
      }),
    );

    expect(params.get("callbackURL")).toBe("/en/projects");
    expect(params.get("newUserCallbackURL")).toBe("/en/projects");
  });

  it("does not prefix a next path that already carries the locale", () => {
    expect(
      verifyParams(
        magicLinkVerifyUrl({
          token: "abc",
          next: "/en/settings",
          locale: "en",
          homePath: "/dashboard",
        }),
      ).get("callbackURL"),
    ).toBe("/en/settings");
  });

  it("keeps the query string of a local next path", () => {
    expect(
      verifyParams(
        magicLinkVerifyUrl({
          token: "abc",
          next: "/accept-invitation/inv-1?x=1",
          locale: "pl",
          homePath: "/dashboard",
        }),
      ).get("callbackURL"),
    ).toBe("/accept-invitation/inv-1?x=1");
  });

  test.prop([fc.string({ minLength: 1 }), fc.string()])(
    "carries the token unchanged and keeps every callback on the app origin",
    (token, next) => {
      const url = magicLinkVerifyUrl({
        token,
        next,
        locale: "en",
        homePath: "/dashboard",
      });
      const parsed = new URL(url, ORIGIN);

      expect(parsed.origin).toBe(ORIGIN);
      expect(parsed.pathname).toBe("/api/auth/magic-link/verify");
      expect(parsed.searchParams.get("token")).toBe(token);
      expect(parsed.searchParams.get("errorCallbackURL")).toBe(
        "/en/sign-in?method=magic-link",
      );
      expect(parsed.searchParams.get("newUserCallbackURL")).toBe(
        "/en/dashboard",
      );
      const callbackURL = parsed.searchParams.get("callbackURL") ?? "";
      expect(callbackURL.startsWith("/en")).toBe(true);
      expect(callbackURL.startsWith("//")).toBe(false);
      expect(new URL(callbackURL, ORIGIN).origin).toBe(ORIGIN);
    },
  );
});
