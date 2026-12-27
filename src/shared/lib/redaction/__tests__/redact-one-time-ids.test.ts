// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import {
  InMemorySpanExporter,
  NodeTracerProvider,
  SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace-node";
import { describe, expect, it } from "vitest";
import { redactLogEntry } from "@/shared/lib/logger";
import { hidePrivateUrlParts } from "../private-url-span-exporter";
import { hideOneTimeIds, redact } from "../redact";

const MASKED = [
  ["/en/accept-invitation/abc_def", "/en/accept-invitation/[REDACTED]"],
  ["/accept-invitation/abc_def", "/accept-invitation/[REDACTED]"],
  ["/api/auth/reset-password/tok123", "/api/auth/reset-password/[REDACTED]"],
  ["/reset-password/tok123", "/reset-password/[REDACTED]"],
  [
    "/api/auth/reset-password/tok123?callbackURL=x",
    "/api/auth/reset-password/[REDACTED]?callbackURL=x",
  ],
  [
    "/en/accept-invitation/abc_def?callbackURL=x",
    "/en/accept-invitation/[REDACTED]?callbackURL=x",
  ],
  ["/accept-invitation/abc_def/", "/accept-invitation/[REDACTED]/"],
  ["/EN/ACCEPT-INVITATION/ABC_DEF", "/EN/ACCEPT-INVITATION/[REDACTED]"],
  ["/API/AUTH/RESET-PASSWORD/TOK123", "/API/AUTH/RESET-PASSWORD/[REDACTED]"],
  [
    "https://app.example.test/pl/accept-invitation/abc_def",
    "https://app.example.test/pl/accept-invitation/[REDACTED]",
  ],
  [
    "from /en/accept-invitation/abc_def to /api/auth/reset-password/tok123 today",
    "from /en/accept-invitation/[REDACTED] to /api/auth/reset-password/[REDACTED] today",
  ],
  [
    "/accept-invitation/abc_def /accept-invitation/ghi_jkl",
    "/accept-invitation/[REDACTED] /accept-invitation/[REDACTED]",
  ],
] as const;

const KEPT = [
  "/api/auth/reset-password",
  "/api/auth/reset-password/",
  "/reset-password?callbackURL=x",
  "/en/accept-invitation",
  "/[locale]/accept-invitation/[id]",
  "/reset-password/:token",
  "/en/users/abc_def",
  "/accept-invitations/abc_def",
  "/webhooks/wh_123",
  "",
];

describe("hideOneTimeIds", () => {
  it.each(MASKED)("turns %s into %s", (text, expected) => {
    expect(hideOneTimeIds(text)).toBe(expected);
  });

  it.each(KEPT)("keeps %j", (text) => {
    expect(hideOneTimeIds(text)).toBe(text);
  });

  test.prop([fc.stringMatching(/^[A-Za-z0-9_-]{1,200}$/)])(
    "hides every id",
    (id) => {
      expect(hideOneTimeIds(`/en/accept-invitation/${id}?a=1`)).toBe(
        "/en/accept-invitation/[REDACTED]?a=1",
      );
      expect(hideOneTimeIds(`/api/auth/reset-password/${id}`)).toBe(
        "/api/auth/reset-password/[REDACTED]",
      );
    },
  );

  test.prop([
    fc.array(
      fc.constantFrom(
        "/",
        "accept-invitation",
        "reset-password",
        "abc_def",
        "?",
        " ",
        "[id]",
        ":token",
      ),
      { maxLength: 12 },
    ),
  ])("changes nothing in its own result", (parts) => {
    const once = hideOneTimeIds(parts.join(""));

    expect(hideOneTimeIds(once)).toBe(once);
  });

  it.each([
    ["one long segment", `/${"a".repeat(100_000)}`],
    ["only slashes", "/".repeat(100_000)],
    ["short segments", "/a".repeat(50_000)],
    ["one long pattern", `/accept-invitation/[${"a".repeat(100_000)}`],
    ["the prefix without an id", "/accept-invitation".repeat(5_600)],
  ])("handles 100,000 characters in linear time: %s", (_label, text) => {
    const start = performance.now();

    hideOneTimeIds(text);

    expect(performance.now() - start).toBeLessThan(200);
  });

  it("masks an id of 100,000 characters in linear time", () => {
    const start = performance.now();

    const masked = hideOneTimeIds(`/accept-invitation/${"a".repeat(100_000)}`);

    expect(performance.now() - start).toBeLessThan(200);
    expect(masked).toBe("/accept-invitation/[REDACTED]");
  });
});

describe("redact with a one-time id in an address", () => {
  it.each(MASKED)("turns %s into %s", (text, expected) => {
    expect(redact(text)).toBe(expected);
  });

  it.each(KEPT)("keeps %j", (text) => {
    expect(redact(text)).toBe(text);
  });

  it("hides it in a nested object, an array and an error", () => {
    expect(
      redact({
        call: { page: "/en/accept-invitation/abc_def" },
        urls: ["/api/auth/reset-password/tok123"],
        err: new Error("No answer from /accept-invitation/abc_def in time"),
      }),
    ).toEqual({
      call: { page: "/en/accept-invitation/[REDACTED]" },
      urls: ["/api/auth/reset-password/[REDACTED]"],
      err: {
        name: "Error",
        message: "No answer from /accept-invitation/[REDACTED] in time",
      },
    });
  });

  it("hides an id that crosses the length limit of a string", () => {
    const text = `${"x".repeat(1975)}/accept-invitation/${"T0k3n".repeat(200)}`;

    expect(redact(text)).not.toMatch(/T0k3n/);
  });
});

describe("a one-time id in a log entry", () => {
  it("is hidden in the message, an attribute and an error", () => {
    const { message, attributes } = redactLogEntry(
      "GET /en/accept-invitation/abc_def",
      {
        url: "/api/auth/reset-password/tok123?callbackURL=x",
        err: new Error("Refused by /accept-invitation/abc_def today"),
      },
    );

    expect(message).toBe("GET /en/accept-invitation/[REDACTED]");
    expect(attributes!.url).toBe(
      "/api/auth/reset-password/[REDACTED]?callbackURL=x",
    );
    const logged = attributes!.err as Error;
    expect(logged.message).toBe(
      "Refused by /accept-invitation/[REDACTED] today",
    );
    expect(logged.stack).not.toContain("abc_def");
  });
});

describe("a one-time id in an exported span", () => {
  it.each([
    ["/EN/ACCEPT-INVITATION/ABC_DEF", "/EN/ACCEPT-INVITATION/[REDACTED]"],
    ["/api/auth/reset-password/tok123", "/api/auth/reset-password/[REDACTED]"],
    ["/[locale]/accept-invitation/[id]", "/[locale]/accept-invitation/[id]"],
  ])("http.target %s is exported as %s", async (target, expected) => {
    const memory = new InMemorySpanExporter();
    const provider = new NodeTracerProvider({
      spanProcessors: [new SimpleSpanProcessor(hidePrivateUrlParts(memory))],
    });

    provider
      .getTracer("probe")
      .startSpan("GET", { attributes: { "http.target": target } })
      .end();
    await provider.forceFlush();

    expect(
      memory.getFinishedSpans().map((span) => span.attributes["http.target"]),
    ).toEqual([expected]);
  });
});

describe("a one-time id in a percent-encoded address", () => {
  const ENCODED = [
    [
      "/en/sign-in?redirect=%2Fen%2Faccept-invitation%2Fabc_def",
      "/en/sign-in?redirect=%2Fen%2Faccept-invitation%2F[REDACTED]",
    ],
    [
      "/sign-in?redirect=%2fen%2faccept-invitation%2fabc_def",
      "/sign-in?redirect=%2fen%2faccept-invitation%2f[REDACTED]",
    ],
    [
      "/sign-in?next=%2Fapi%2Fauth%2Freset-password%2Ftok123",
      "/sign-in?next=%2Fapi%2Fauth%2Freset-password%2F[REDACTED]",
    ],
    [
      "/sign-in?next=%2FEN%2FACCEPT-INVITATION%2FABC_DEF",
      "/sign-in?next=%2FEN%2FACCEPT-INVITATION%2F[REDACTED]",
    ],
    [
      "/sign-in?redirect=%2Faccept-invitation%2Fabc_def&tab=2",
      "/sign-in?redirect=%2Faccept-invitation%2F[REDACTED]&tab=2",
    ],
    [
      "from /accept-invitation/abc_def to /sign-in?redirect=%2Faccept-invitation%2Fabc_def today",
      "from /accept-invitation/[REDACTED] to /sign-in?redirect=%2Faccept-invitation%2F[REDACTED] today",
    ],
    [
      "/sign-in?redirect=%2Faccept-invitation%2Fabc%41def",
      "/sign-in?redirect=%2Faccept-invitation%2F[REDACTED]",
    ],
    [
      "/sign-in?redirect=%2Faccept-invitation%2Fabc_def%2Fnext",
      "/sign-in?redirect=%2Faccept-invitation%2F[REDACTED]%2Fnext",
    ],
    [
      "/sign-in?redirect=%2Freset-password%2Ftok123%3Fa%3D1",
      "/sign-in?redirect=%2Freset-password%2F[REDACTED]%3Fa%3D1",
    ],
    [
      "/sign-in?redirect=%2Faccept-invitation%2Fabc_def%23top",
      "/sign-in?redirect=%2Faccept-invitation%2F[REDACTED]%23top",
    ],
    [
      "/sign-in?redirect=%2Faccept-invitation%2Fabc_def%26tab%3D2",
      "/sign-in?redirect=%2Faccept-invitation%2F[REDACTED]%26tab%3D2",
    ],
    [
      "/sign-in?redirect=%2faccept-invitation%2fabc_def%2fnext",
      "/sign-in?redirect=%2faccept-invitation%2f[REDACTED]%2fnext",
    ],
    [
      "/sign-in?redirect=%2freset-password%2ftok123%3fa%3d1",
      "/sign-in?redirect=%2freset-password%2f[REDACTED]%3fa%3d1",
    ],
  ] as const;

  const PATTERNS = [
    "/sign-in?redirect=%2F%5Blocale%5D%2Faccept-invitation%2F%5Bid%5D",
    "/sign-in?redirect=%2faccept-invitation%2f%5bid%5d",
    "/sign-in?redirect=%2Fapi%2Fauth%2Freset-password",
    "/sign-in?redirect=%2Fen%2Fusers%2Fabc_def",
  ];

  it.each(ENCODED)("turns %s into %s", (text, expected) => {
    expect(hideOneTimeIds(text)).toBe(expected);
    expect(redact(text)).toBe(expected);
  });

  it.each(PATTERNS)("keeps %s", (text) => {
    expect(hideOneTimeIds(text)).toBe(text);
    expect(redact(text)).toBe(text);
  });

  test.prop([fc.stringMatching(/^[A-Za-z0-9_-]{1,200}$/)])(
    "hides every id",
    (id) => {
      expect(
        hideOneTimeIds(`/sign-in?redirect=%2Faccept-invitation%2F${id}`),
      ).toBe("/sign-in?redirect=%2Faccept-invitation%2F[REDACTED]");
    },
  );

  test.prop([
    fc.array(
      fc.constantFrom(
        "/",
        "%2F",
        "%2f",
        "accept-invitation",
        "reset-password",
        "abc_def",
        "%5Bid%5D",
        "[id]",
        "?",
        "&",
      ),
      { maxLength: 12 },
    ),
  ])("changes nothing in its own result", (parts) => {
    const once = hideOneTimeIds(parts.join(""));

    expect(hideOneTimeIds(once)).toBe(once);
  });

  it.each([
    ["only encoded slashes", "%2F".repeat(33_000)],
    ["the prefix without an id", "%2Faccept-invitation".repeat(5_000)],
    ["one long pattern", `%2Faccept-invitation%2F%5B${"a".repeat(100_000)}`],
  ])("handles 100,000 characters in linear time: %s", (_label, text) => {
    const start = performance.now();

    hideOneTimeIds(text);

    expect(performance.now() - start).toBeLessThan(200);
  });
});
