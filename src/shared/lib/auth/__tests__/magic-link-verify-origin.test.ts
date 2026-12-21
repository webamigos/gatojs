import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { app: { homePath: "/configured-home" } },
}));

import { magicLinkLandingRedirect } from "../magic-link-verify-origin";

type Input = Parameters<typeof magicLinkLandingRedirect>[0];

function verifyRequest(fetchSite?: string): Request {
  return new Request("http://internal:8080/api/auth/magic-link/verify", {
    headers: fetchSite === undefined ? {} : { "sec-fetch-site": fetchSite },
  });
}

function landing(input: Partial<Input> = {}): string | null {
  return magicLinkLandingRedirect({
    request: verifyRequest("cross-site"),
    token: "abc",
    callbackURL: "/en/settings",
    appUrl: "https://app.example.com",
    homePath: "/start",
    ...input,
  });
}

describe("which verify requests go to the landing page", () => {
  it.each(["cross-site", "same-site", "none", "unexpected"])(
    "redirects a %s request",
    (fetchSite) => {
      expect(landing({ request: verifyRequest(fetchSite) })).toBe(
        "https://app.example.com/en/magic-link?token=abc&next=%2Fen%2Fsettings",
      );
    },
  );

  it("lets a same-origin request verify", () => {
    expect(landing({ request: verifyRequest("same-origin") })).toBeNull();
  });

  it("lets a request without the header verify", () => {
    expect(landing({ request: verifyRequest() })).toBeNull();
  });

  it("lets a server-side call without a request verify", () => {
    expect(landing({ request: undefined })).toBeNull();
  });

  it("leaves a request without a token to the verify endpoint", () => {
    expect(landing({ token: undefined })).toBeNull();
  });
});

describe("the landing page address", () => {
  it.each([
    ["/settings", "/magic-link?token=abc&next=%2Fsettings"],
    ["/pl/settings", "/magic-link?token=abc&next=%2Fpl%2Fsettings"],
    ["/english", "/magic-link?token=abc&next=%2Fenglish"],
    ["/en", "/en/magic-link?token=abc&next=%2Fen"],
    ["/en/settings", "/en/magic-link?token=abc&next=%2Fen%2Fsettings"],
    [
      "/en/settings?tab=a&token=other#top",
      "/en/magic-link?token=abc&next=%2Fen%2Fsettings%3Ftab%3Da%26token%3Dother%23top",
    ],
    ["/en?tab=a", "/en/magic-link?token=abc&next=%2Fen%3Ftab%3Da"],
  ])("takes the locale and the next path from %s", (callbackURL, expected) => {
    expect(landing({ callbackURL })).toBe(`https://app.example.com${expected}`);
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["on another origin", "https://evil.example/en/settings"],
    ["protocol-relative", "//evil.example/en/settings"],
    ["written with a backslash", "/\\evil.example"],
    ["a script URL", "javascript:alert(1)"],
    ["without a leading slash", "en/settings"],
    ["unparseable", "http://["],
    ["carrying a control character", "/en/\nsettings"],
    ["longer than 512 characters", `/en/${"a".repeat(509)}`],
  ])(
    "uses the given home path in the default locale when the callback is %s",
    (_label, callbackURL) => {
      expect(landing({ callbackURL })).toBe(
        "https://app.example.com/magic-link?token=abc&next=%2Fstart",
      );
    },
  );

  it("takes the locale from a localized home path when the callback is missing", () => {
    expect(landing({ callbackURL: undefined, homePath: "/en/start" })).toBe(
      "https://app.example.com/en/magic-link?token=abc&next=%2Fen%2Fstart",
    );
  });

  it("encodes special characters of the token", () => {
    expect(landing({ token: "a+b/c=d&next=//evil.example#e%f?ż" })).toBe(
      "https://app.example.com/en/magic-link?token=a%2Bb%2Fc%3Dd%26next%3D%2F%2Fevil.example%23e%25f%3F%C5%BC&next=%2Fen%2Fsettings",
    );
  });

  it("accepts an app URL with a trailing slash", () => {
    expect(landing({ appUrl: "https://app.example.com/" })).toBe(
      "https://app.example.com/en/magic-link?token=abc&next=%2Fen%2Fsettings",
    );
  });

  test.prop([fc.string({ minLength: 1 }), fc.oneof(fc.string(), fc.webUrl())])(
    "stays on the app origin and carries the token unchanged whatever the query holds",
    (token, callbackURL) => {
      const url = new URL(landing({ token, callbackURL }) ?? "");

      expect(url.origin).toBe("https://app.example.com");
      expect(["/magic-link", "/en/magic-link"]).toContain(url.pathname);
      expect(url.searchParams.getAll("token")).toEqual([token]);
      expect(url.searchParams.get("next")).toMatch(/^\/(?!\/)/);
    },
  );
});
