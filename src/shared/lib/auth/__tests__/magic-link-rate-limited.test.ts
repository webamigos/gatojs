import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { magicLinkRateLimitRedirect } from "../magic-link-rate-limited";

const APP_URL = "http://localhost:3000";
const VERIFY = "http://localhost:3000/api/auth/magic-link/verify";
const TOKEN = "SecretTokenValue0123456789";
const FALLBACK =
  "http://localhost:3000/sign-in?method=magic-link&error=RATE_LIMITED";

function limited(headers: Record<string, string> = {}): Response {
  return new Response(
    JSON.stringify({ message: "Too many requests. Please try again later." }),
    {
      status: 429,
      headers: { "content-type": "application/json", ...headers },
    },
  );
}

function verifyUrl(errorCallbackURL: string): string {
  return `${VERIFY}?token=${TOKEN}&callbackURL=%2Fen%2Fsettings&errorCallbackURL=${encodeURIComponent(errorCallbackURL)}`;
}

function redirectFor(url: string, response: Response = limited()) {
  return magicLinkRateLimitRedirect({
    request: new Request(url),
    response,
    appUrl: APP_URL,
  });
}

describe("magicLinkRateLimitRedirect: where the browser goes", () => {
  it("answers 302 to the error callback with error=RATE_LIMITED", () => {
    const redirect = redirectFor(verifyUrl("/en/sign-in?method=magic-link"));

    expect(redirect?.status).toBe(302);
    expect(redirect?.headers.get("location")).toBe(
      "http://localhost:3000/en/sign-in?method=magic-link&error=RATE_LIMITED",
    );
  });

  it("accepts an absolute error callback on the app's origin", () => {
    const redirect = redirectFor(
      verifyUrl("http://localhost:3000/pl/sign-in?method=magic-link"),
    );

    expect(redirect?.headers.get("location")).toBe(
      "http://localhost:3000/pl/sign-in?method=magic-link&error=RATE_LIMITED",
    );
  });

  it("replaces an error the callback already carries", () => {
    const redirect = redirectFor(
      verifyUrl("/en/sign-in?method=magic-link&error=INVALID_TOKEN"),
    );

    expect(redirect?.headers.get("location")).toBe(
      "http://localhost:3000/en/sign-in?method=magic-link&error=RATE_LIMITED",
    );
  });

  it("uses the default sign-in page without an error callback", () => {
    const redirect = redirectFor(`${VERIFY}?token=${TOKEN}`);

    expect(redirect?.status).toBe(302);
    expect(redirect?.headers.get("location")).toBe(FALLBACK);
  });

  it("treats a repeated error callback as absent", () => {
    const redirect = redirectFor(
      `${VERIFY}?token=${TOKEN}&errorCallbackURL=%2Fen%2Fsign-in&errorCallbackURL=%2Fpl%2Fsign-in`,
    );

    expect(redirect?.status).toBe(302);
    expect(redirect?.headers.get("location")).toBe(FALLBACK);
  });

  it.each([
    "https://evil.example/x",
    "//evil.example/x",
    "/\\evil.example/x",
    ["http://localhost:3000", "evil.example/x"].join("@"),
    "http://localhost:3000.evil.example/x",
    "https://localhost:3000/en/sign-in",
    "http://localhost:3001/en/sign-in",
    "javascript:alert(1)",
    "http://[",
  ])("ignores the error callback %s", (errorCallbackURL) => {
    const redirect = redirectFor(verifyUrl(errorCallbackURL));

    expect(redirect?.status).toBe(302);
    expect(redirect?.headers.get("location")).toBe(FALLBACK);
  });

  it("takes the origin from the app URL, not from the request behind a proxy", () => {
    const redirect = magicLinkRateLimitRedirect({
      request: new Request(
        "http://0.0.0.0:3000/api/auth/magic-link/verify?token=x&errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link",
      ),
      response: limited(),
      appUrl: "https://app.example.com",
    });

    expect(redirect?.headers.get("location")).toBe(
      "https://app.example.com/en/sign-in?method=magic-link&error=RATE_LIMITED",
    );
  });

  it("does not trust the request's own host as an error callback", () => {
    const redirect = magicLinkRateLimitRedirect({
      request: new Request(
        "http://evil.example/api/auth/magic-link/verify?token=x&errorCallbackURL=http%3A%2F%2Fevil.example%2Fx",
      ),
      response: limited(),
      appUrl: "https://app.example.com",
    });

    expect(redirect?.headers.get("location")).toBe(
      "https://app.example.com/sign-in?method=magic-link&error=RATE_LIMITED",
    );
  });

  test.prop([fc.oneof(fc.string(), fc.webUrl(), fc.webPath())])(
    "stays on the app's origin and never carries the token",
    (errorCallbackURL) => {
      const location =
        redirectFor(verifyUrl(errorCallbackURL))?.headers.get("location") ?? "";

      expect(new URL(location).origin).toBe("http://localhost:3000");
      expect(new URL(location).searchParams.getAll("error")).toEqual([
        "RATE_LIMITED",
      ]);
      expect(location).not.toContain("SecretTokenValue0123456789");
    },
  );
});

describe("magicLinkRateLimitRedirect: headers", () => {
  it("is never stored by a cache", () => {
    const redirect = redirectFor(verifyUrl("/en/sign-in"));

    expect(redirect?.headers.get("cache-control")).toBe("no-store");
  });

  it("keeps both retry headers of the limited response", () => {
    const redirect = redirectFor(
      verifyUrl("/en/sign-in"),
      limited({ "Retry-After": "41", "X-Retry-After": "42" }),
    );

    expect(redirect?.headers.get("retry-after")).toBe("41");
    expect(redirect?.headers.get("x-retry-after")).toBe("42");
  });

  it("adds no retry header the limited response does not have", () => {
    const redirect = redirectFor(verifyUrl("/en/sign-in"));

    expect(redirect?.status).toBe(302);
    expect(redirect?.headers.has("retry-after")).toBe(false);
    expect(redirect?.headers.has("x-retry-after")).toBe(false);
  });
});

describe("magicLinkRateLimitRedirect: answers it leaves alone", () => {
  it.each([200, 302, 400, 403, 404, 428, 430, 500, 503])(
    "leaves a verify answer with status %i alone",
    (status) => {
      expect(
        redirectFor(
          verifyUrl("/en/sign-in"),
          new Response(null, { status, headers: { "X-Retry-After": "42" } }),
        ),
      ).toBeNull();
    },
  );

  it.each([
    "http://localhost:3000/api/auth/get-session",
    "http://localhost:3000/api/auth/sign-in/magic-link",
    "http://localhost:3000/api/auth/magic-link/verify-other",
    "http://localhost:3000/api/auth/magic-link",
    "http://localhost:3000/api/auth/verify-email?token=x&errorCallbackURL=%2Fen%2Fsign-in",
    "http://localhost:3000/api/auth/get-session?next=/api/auth/magic-link/verify",
  ])("leaves a limited GET of %s alone", (url) => {
    expect(redirectFor(url)).toBeNull();
  });

  it("leaves a limited POST of the verify path alone", () => {
    expect(
      magicLinkRateLimitRedirect({
        request: new Request(verifyUrl("/en/sign-in"), { method: "POST" }),
        response: limited(),
        appUrl: APP_URL,
      }),
    ).toBeNull();
  });
});
