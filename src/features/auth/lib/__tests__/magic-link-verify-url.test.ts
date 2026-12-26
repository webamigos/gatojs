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
      "/api/auth/magic-link/verify?token=abc&callbackURL=%2Fen%2Fsettings&newUserCallbackURL=%2Fen%2Fdashboard&errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link%26next%3D%252Fsettings",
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
      "/api/auth/magic-link/verify?token=abc&callbackURL=%2Fsettings&newUserCallbackURL=%2Fdashboard&errorCallbackURL=%2Fsign-in%3Fmethod%3Dmagic-link%26next%3D%252Fsettings",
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
      const errorCallbackURL = parsed.searchParams.get("errorCallbackURL");
      const errorPage = new URL(errorCallbackURL ?? "", ORIGIN);
      expect(errorPage.origin).toBe(ORIGIN);
      expect(errorPage.pathname).toBe("/en/sign-in");
      expect(errorPage.searchParams.getAll("method")).toEqual(["magic-link"]);
      for (const kept of errorPage.searchParams.getAll("next")) {
        expect(kept).toBe(next);
        expect(new URL(kept, ORIGIN).origin).toBe(ORIGIN);
      }
      expect(parsed.searchParams.get("newUserCallbackURL")).toBe(
        "/en/dashboard",
      );
      const callbackURL = parsed.searchParams.get("callbackURL") ?? "";
      expect(callbackURL).toMatch(/^\/(en|pl)\//);
      if (!/^\/pl(?![^/?#])/i.test(next)) {
        expect(callbackURL).toMatch(/^\/en\//);
      }
      expect(callbackURL.startsWith("//")).toBe(false);
      expect(new URL(callbackURL, ORIGIN).origin).toBe(ORIGIN);
    },
  );
});

describe("magicLinkVerifyUrl error callback", () => {
  function errorCallback(next: unknown, locale: "en" | "pl"): string | null {
    return verifyParams(
      magicLinkVerifyUrl({
        token: "abc",
        next,
        locale,
        homePath: "/dashboard",
      }),
    ).get("errorCallbackURL");
  }

  it.each([
    ["en", "/en/sign-in?method=magic-link&next=%2Finvoices%3Fpage%3D2"],
    ["pl", "/sign-in?method=magic-link&next=%2Finvoices%3Fpage%3D2"],
  ] as const)(
    "carries the next path back to the sign-in page in %s",
    (locale, address) => {
      expect(errorCallback("/invoices?page=2", locale)).toBe(address);
    },
  );

  it("lets a next path add no parameter of its own", () => {
    const query = new URL(
      errorCallback("/invoices?a=1&next=//evil.example&method=x", "en") ?? "",
      ORIGIN,
    ).searchParams;

    expect([...query.entries()]).toEqual([
      ["method", "magic-link"],
      ["next", "/invoices?a=1&next=//evil.example&method=x"],
    ]);
  });

  it.each([
    "//evil.example",
    "https://evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "%2F%2Fevil.example",
    "/\n/evil.example",
    "/\t/evil.example",
    " //evil.example",
    "invoices",
    `/${"a".repeat(512)}`,
    "",
    undefined,
    null,
    42,
    ["/invoices"],
  ])("carries no next at all for %j", (next) => {
    expect(errorCallback(next, "en")).toBe("/en/sign-in?method=magic-link");
    expect(errorCallback(next, "pl")).toBe("/sign-in?method=magic-link");
  });
});

describe("magicLinkVerifyUrl with a locale in the next path", () => {
  function callbacks(locale: "en" | "pl", next: string): URLSearchParams {
    return verifyParams(
      magicLinkVerifyUrl({
        token: "abc",
        next,
        locale,
        homePath: "/dashboard",
      }),
    );
  }

  it.each([
    ["en", "/en/invoices?page=2", "/en/invoices?page=2"],
    ["en", "/pl/invoices?page=2", "/pl/invoices?page=2"],
    ["en", "/en", "/en/dashboard"],
    ["en", "/pl", "/pl/dashboard"],
    ["en", "/pL", "/pl/dashboard"],
    ["en", "/PL/settings", "/pl/settings"],
    ["pl", "/EN/settings", "/en/settings"],
    ["en", "/english-course", "/en/english-course"],
    ["en", "/enough", "/en/enough"],
    ["en", "/plan", "/en/plan"],
    ["en", "/en//evil.example", "/en/dashboard"],
    ["en", "/pl//evil.example", "/en/dashboard"],
    ["en", "/en/\\evil.example", "/en/dashboard"],
    ["pl", "/en/invoices", "/en/invoices"],
    ["pl", "/en", "/en/dashboard"],
    ["pl", "/english-course", "/english-course"],
    ["pl", "/en//evil.example", "/dashboard"],
    ["pl", "/pl//evil.example", "/dashboard"],
  ] as const)("on the %s page next %s leads to %s", (locale, next, address) => {
    expect(callbacks(locale, next).get("callbackURL")).toBe(address);
  });

  it.each(["/en//evil.example", "/pl//evil.example", "/en/\\evil.example"])(
    "carries no next to the sign-in page for %s",
    (next) => {
      expect(callbacks("en", next).get("errorCallbackURL")).toBe(
        "/en/sign-in?method=magic-link",
      );
    },
  );
});
