import { describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import { socialCallbackUrls } from "../social-redirects";

const INV_A = "11111111-1111-4111-8111-111111111111";

describe("socialCallbackUrls", () => {
  it("prefixes a non-default locale on both urls for sign-in", () => {
    expect(
      socialCallbackUrls({
        mode: "sign-in",
        locale: "en",
        defaultLocale: "pl",
        next: "/users",
        provider: "google",
      }),
    ).toEqual({
      callbackURL: "/en/users",
      errorCallbackURL: "/en/sign-in?provider=google",
    });
  });

  it("leaves the default locale without a prefix", () => {
    expect(
      socialCallbackUrls({
        mode: "sign-in",
        locale: "pl",
        defaultLocale: "pl",
        next: "/users",
        provider: "github",
      }),
    ).toEqual({
      callbackURL: "/users",
      errorCallbackURL: "/sign-in?provider=github",
    });
  });

  it("keeps the query string of a safe next path", () => {
    expect(
      socialCallbackUrls({
        mode: "sign-in",
        locale: "en",
        defaultLocale: "pl",
        next: "/users?tab=1",
        provider: "google",
      }).callbackURL,
    ).toBe("/en/users?tab=1");
  });

  it("falls back to the home path when next is missing", () => {
    expect(
      socialCallbackUrls({
        mode: "sign-in",
        locale: "pl",
        defaultLocale: "pl",
        provider: "google",
      }).callbackURL,
    ).toBe("/dashboard");
    expect(
      socialCallbackUrls({
        mode: "sign-in",
        locale: "en",
        defaultLocale: "pl",
        provider: "google",
      }).callbackURL,
    ).toBe("/en/dashboard");
  });

  it("carries the invitation id on the sign-up error url", () => {
    expect(
      socialCallbackUrls({
        mode: "sign-up",
        locale: "pl",
        defaultLocale: "pl",
        invitationId: INV_A,
        provider: "google",
      }),
    ).toEqual({
      callbackURL: "/dashboard",
      errorCallbackURL: `/sign-up?invitationId=${INV_A}&provider=google`,
    });
  });

  it("prefixes the locale on the sign-up error url", () => {
    expect(
      socialCallbackUrls({
        mode: "sign-up",
        locale: "en",
        defaultLocale: "pl",
        invitationId: INV_A,
        provider: "github",
      }).errorCallbackURL,
    ).toBe(`/en/sign-up?invitationId=${INV_A}&provider=github`);
  });

  it("omits the invitation id from a sign-up error url when there is none", () => {
    expect(
      socialCallbackUrls({
        mode: "sign-up",
        locale: "pl",
        defaultLocale: "pl",
        provider: "google",
      }).errorCallbackURL,
    ).toBe("/sign-up?provider=google");
  });

  it("ignores an invitation id on sign-in", () => {
    expect(
      socialCallbackUrls({
        mode: "sign-in",
        locale: "pl",
        defaultLocale: "pl",
        invitationId: INV_A,
        provider: "google",
      }).errorCallbackURL,
    ).toBe("/sign-in?provider=google");
  });

  it("percent-encodes an invitation id that is not a plain token", () => {
    expect(
      socialCallbackUrls({
        mode: "sign-up",
        locale: "pl",
        defaultLocale: "pl",
        invitationId: "a&b=c",
        provider: "google",
      }).errorCallbackURL,
    ).toBe("/sign-up?invitationId=a%26b%3Dc&provider=google");
  });

  it.each([
    ["600 characters", `/${"a".repeat(599)}`],
    ["a slash and a backslash", "/\\evil.example"],
    ["a control character", "/ok\nx"],
    ["a protocol-relative url", "//evil.example"],
    ["an absolute url", "https://evil.example"],
    ["an encoded protocol-relative url", "%2F%2Fevil.example"],
    ["a javascript url", "javascript:alert(1)"],
    ["a relative path", "users"],
  ])("uses the home path when next is %s", (_label, next) => {
    expect(
      socialCallbackUrls({
        mode: "sign-in",
        locale: "en",
        defaultLocale: "pl",
        next,
        provider: "google",
      }).callbackURL,
    ).toBe("/en/dashboard");
    expect(
      socialCallbackUrls({
        mode: "sign-in",
        locale: "pl",
        defaultLocale: "pl",
        next,
        provider: "google",
      }).callbackURL,
    ).toBe("/dashboard");
  });

  test.prop([fc.string()])(
    "keeps the callback url on the app's own origin for any next",
    (next) => {
      const { callbackURL } = socialCallbackUrls({
        mode: "sign-in",
        locale: "en",
        defaultLocale: "pl",
        next,
        provider: "google",
      });

      expect(callbackURL.startsWith("/en/")).toBe(true);
      expect(callbackURL.includes("\\")).toBe(false);
      expect(new URL(callbackURL, "https://app.test").origin).toBe(
        "https://app.test",
      );
    },
  );

  test.prop([fc.string()])(
    "keeps the callback url on the app's own origin without a locale prefix",
    (next) => {
      const { callbackURL } = socialCallbackUrls({
        mode: "sign-in",
        locale: "pl",
        defaultLocale: "pl",
        next,
        provider: "google",
      });

      expect(callbackURL.startsWith("//")).toBe(false);
      expect(new URL(callbackURL, "https://app.test").origin).toBe(
        "https://app.test",
      );
    },
  );
});
