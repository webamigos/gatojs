import { describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import { socialCallbackUrls } from "../social-redirects";

const INV_A = "11111111-1111-4111-8111-111111111111";
const HAS_OWN_LOCALE = /^\/(?:en|pl)(?:[/?#]|$)/i;

const anyNext = fc.oneof(
  fc.string(),
  fc
    .tuple(fc.constantFrom("/pl", "/pL", "/en", "/EN"), fc.string())
    .map(([locale, rest]) => `${locale}${rest}`),
);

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
      errorCallbackURL: "/en/sign-in?provider=google&next=%2Fusers",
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
      errorCallbackURL: "/sign-in?provider=github&next=%2Fusers",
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

  test.prop([anyNext])(
    "keeps the callback url on the app's own origin for any next",
    (next) => {
      const { callbackURL } = socialCallbackUrls({
        mode: "sign-in",
        locale: "en",
        defaultLocale: "pl",
        next,
        provider: "google",
      });

      expect(callbackURL).toMatch(
        HAS_OWN_LOCALE.test(next) ? /^\/(?:en|pl)\// : /^\/en\//,
      );
      expect(callbackURL.includes("\\")).toBe(false);
      expect(new URL(callbackURL, "https://app.test").origin).toBe(
        "https://app.test",
      );
    },
  );

  test.prop([anyNext])(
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

describe("socialCallbackUrls error url and the next path", () => {
  function errorUrl(
    next: string | undefined,
    locale: "en" | "pl",
    mode: "sign-in" | "sign-up" = "sign-in",
  ): string {
    return socialCallbackUrls({
      mode,
      locale,
      defaultLocale: "pl",
      next,
      provider: "google",
    }).errorCallbackURL;
  }

  it.each([
    ["en", "/en/sign-in?provider=google&next=%2Finvoices%3Fpage%3D2"],
    ["pl", "/sign-in?provider=google&next=%2Finvoices%3Fpage%3D2"],
  ] as const)(
    "carries the next path back to the sign-in page in %s",
    (locale, address) => {
      expect(errorUrl("/invoices?page=2", locale)).toBe(address);
    },
  );

  it("lets a next path add no parameter of its own", () => {
    const query = new URL(
      errorUrl("/invoices?a=1&next=//evil.example&provider=x", "en"),
      "https://app.test",
    ).searchParams;

    expect([...query.entries()]).toEqual([
      ["provider", "google"],
      ["next", "/invoices?a=1&next=//evil.example&provider=x"],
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
    "users",
    `/${"a".repeat(512)}`,
    "",
    undefined,
  ])("carries no next at all for %j", (next) => {
    expect(errorUrl(next, "en")).toBe("/en/sign-in?provider=google");
    expect(errorUrl(next, "pl")).toBe("/sign-in?provider=google");
  });

  it("leaves the sign-up error url as it is", () => {
    expect(errorUrl("/invoices?page=2", "en", "sign-up")).toBe(
      "/en/sign-up?provider=google",
    );
  });
});

describe("socialCallbackUrls with a locale in the next path", () => {
  function urls(locale: "en" | "pl", next: string) {
    return socialCallbackUrls({
      mode: "sign-in",
      locale,
      defaultLocale: "pl",
      next,
      provider: "google",
    });
  }

  it.each([
    ["en", "/en/invoices?page=2", "/en/invoices?page=2"],
    ["en", "/pl/invoices?page=2", "/pl/invoices?page=2"],
    ["en", "/en", "/en/dashboard"],
    ["en", "/pl", "/pl/dashboard"],
    ["en", "/pL", "/pl/dashboard"],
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
    expect(urls(locale, next).callbackURL).toBe(address);
  });

  it.each(["/en//evil.example", "/pl//evil.example", "/en/\\evil.example"])(
    "carries no next to the sign-in page for %s",
    (next) => {
      expect(urls("en", next).errorCallbackURL).toBe(
        "/en/sign-in?provider=google",
      );
    },
  );
});
