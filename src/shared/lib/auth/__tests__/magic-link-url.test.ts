import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { localizedPath, magicLinkLandingUrl } from "../magic-link-url";

const appPath = fc.stringMatching(/^\/[a-z0-9\-/]{0,30}$/);

describe("localizedPath", () => {
  it("leaves a default-locale path as it is", () => {
    expect(localizedPath("pl", "/settings")).toBe("/settings");
  });

  it("prefixes another locale", () => {
    expect(localizedPath("en", "/settings")).toBe("/en/settings");
  });

  it("does not prefix a path that already has the locale", () => {
    expect(localizedPath("en", "/en/settings")).toBe("/en/settings");
  });

  it("does not prefix the bare locale path", () => {
    expect(localizedPath("en", "/en")).toBe("/en");
  });

  it("prefixes a path that only starts with the locale letters", () => {
    expect(localizedPath("en", "/english")).toBe("/en/english");
  });

  test.prop([appPath])("is the identity for the default locale", (path) => {
    expect(localizedPath("pl", path)).toBe(path);
  });

  test.prop([appPath])("is idempotent for another locale", (path) => {
    const once = localizedPath("en", path);

    expect(localizedPath("en", once)).toBe(once);
  });

  test.prop([appPath])("always lands under /en for the en locale", (path) => {
    const localized = localizedPath("en", path);

    expect(localized === "/en" || localized.startsWith("/en/")).toBe(true);
  });
});

describe("magicLinkLandingUrl", () => {
  it("builds the en landing page address with the token and the next path", () => {
    expect(
      magicLinkLandingUrl({
        appUrl: "http://localhost:3000",
        locale: "en",
        token: "abc",
        next: "/settings",
      }),
    ).toBe("http://localhost:3000/en/magic-link?token=abc&next=%2Fsettings");
  });

  it("builds the default-locale address without a prefix", () => {
    expect(
      magicLinkLandingUrl({
        appUrl: "http://localhost:3000",
        locale: "pl",
        token: "abc",
        next: "/settings",
      }),
    ).toBe("http://localhost:3000/magic-link?token=abc&next=%2Fsettings");
  });

  test.prop([fc.string(), fc.string(), fc.constantFrom("pl", "en")])(
    "carries the token and the next path through the query unchanged",
    (token, next, locale) => {
      const url = new URL(
        magicLinkLandingUrl({
          appUrl: "http://localhost:3000",
          locale: locale as "pl" | "en",
          token,
          next,
        }),
      );

      expect(url.origin).toBe("http://localhost:3000");
      expect(url.searchParams.get("token")).toBe(token);
      expect(url.searchParams.get("next")).toBe(next);
    },
  );
});
