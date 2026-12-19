import { describe, expect, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import { socialCallbackUrls } from "../social-redirects";

const ORIGIN = "https://app.example.test";
function hasControlCharacter(value: string): boolean {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}

describe("socialCallbackUrls callbackURL invariants", () => {
  test.prop([fc.string(), fc.constantFrom("sign-in", "sign-up")])(
    "stays a same-origin path for any next on the default locale",
    (next, mode) => {
      const { callbackURL } = socialCallbackUrls({
        mode,
        locale: "pl",
        defaultLocale: "pl",
        next,
        provider: "google",
      });

      expect(callbackURL.startsWith("/")).toBe(true);
      expect(callbackURL.startsWith("//")).toBe(false);
      expect(callbackURL).not.toContain("\\");
      expect(hasControlCharacter(callbackURL)).toBe(false);
      expect(new URL(callbackURL, ORIGIN).origin).toBe(ORIGIN);
    },
  );

  test.prop([fc.string(), fc.constantFrom("sign-in", "sign-up")])(
    "stays a same-origin path under the locale prefix for any next",
    (next, mode) => {
      const { callbackURL } = socialCallbackUrls({
        mode,
        locale: "en",
        defaultLocale: "pl",
        next,
        provider: "google",
      });

      expect(callbackURL.startsWith("/en/")).toBe(true);
      expect(callbackURL).not.toContain("\\");
      expect(hasControlCharacter(callbackURL)).toBe(false);
      expect(new URL(callbackURL, ORIGIN).origin).toBe(ORIGIN);
    },
  );

  test.prop([
    fc.constantFrom(
      "//evil.test",
      "https://evil.test",
      "\\evil",
      "/a\\b",
      "/a\nb",
    ),
  ])("never passes an unsafe next through", (next) => {
    const { callbackURL } = socialCallbackUrls({
      mode: "sign-in",
      locale: "pl",
      defaultLocale: "pl",
      next,
      provider: "google",
    });

    expect(callbackURL).not.toContain("evil");
    expect(callbackURL).not.toContain("\n");
  });
});
