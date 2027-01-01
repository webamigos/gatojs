import { describe, expect, it } from "vitest";
import { hideShareLinkTokens, redact } from "../redact";

const TOKEN =
  "AZCgAAAAcACAAAAAAAAACgk7Rz-Qw_x3LmN8pVt2YbHs5DfGjK1aZcXe9RuTiOqWl";
const OTHER_TOKEN =
  "AZCgAAAAcACAAAAAAAAACwQ9f-Zk_7mBvCxNs4LpOiUyTrEwGhJdKa2S3D5F6H8Mn";
const CHARACTERS_40 = "AZCgAAAAcACAAAAAAAAACgk7Rz-Qw_x3LmN8pVt2";
const CHARACTERS_39 = "AZCgAAAAcACAAAAAAAAACgk7Rz-Qw_x3LmN8pVt";
const LONG_FILE = "offer-for-the-new-office-building-in-warsaw";
const LONG_FEATURE = "quotes-with-a-very-long-name-of-the-feature";

const ADDRESSES: [string, string, string][] = [
  ["the path", `/shared/quotes/${TOKEN}`, "/shared/quotes/[REDACTED]"],
  [
    "the whole address",
    `https://app.example.test/shared/quotes/${TOKEN}`,
    "https://app.example.test/shared/quotes/[REDACTED]",
  ],
  [
    "a host with a port",
    `http://localhost:3000/shared/quotes/${TOKEN}`,
    "http://localhost:3000/shared/quotes/[REDACTED]",
  ],
  [
    "a path with a locale",
    `/pl/shared/quotes/${TOKEN}`,
    "/pl/shared/quotes/[REDACTED]",
  ],
  [
    "a path with a query",
    `/shared/quotes/${TOKEN}?x=1`,
    "/shared/quotes/[REDACTED]?x=1",
  ],
  [
    "a path with a fragment",
    `/shared/quotes/${TOKEN}#a`,
    "/shared/quotes/[REDACTED]#a",
  ],
  [
    "a path with a query and a fragment",
    `/shared/quotes/${TOKEN}?x=1#a`,
    "/shared/quotes/[REDACTED]?x=1#a",
  ],
  [
    "a path that goes on after the token",
    `/shared/quotes/${TOKEN}/pdf`,
    "/shared/quotes/[REDACTED]/pdf",
  ],
  [
    "a path with two segments before the token",
    `/shared/sales/quotes/${TOKEN}`,
    "/shared/sales/quotes/[REDACTED]",
  ],
  [
    "a path with the token straight after shared",
    `/shared/${TOKEN}`,
    "/shared/[REDACTED]",
  ],
  [
    "a route handler",
    `/api/shared/quotes/${TOKEN}/file`,
    "/api/shared/quotes/[REDACTED]/file",
  ],
  [
    "an encoded path",
    `%2Fshared%2Fquotes%2F${TOKEN}`,
    "%2Fshared%2Fquotes%2F[REDACTED]",
  ],
  [
    "an encoded path in small letters",
    `%2fshared%2fquotes%2f${TOKEN}`,
    "%2fshared%2fquotes%2f[REDACTED]",
  ],
  [
    "an encoded path in a query",
    `/sign-in?callback=%2Fshared%2Fquotes%2F${TOKEN}&x=1`,
    "/sign-in?callback=%2Fshared%2Fquotes%2F[REDACTED]&x=1",
  ],
  [
    "an encoded path that goes on after the token",
    `callback=%2Fshared%2Fquotes%2F${TOKEN}%2Fpdf%3Fx%3D1`,
    "callback=%2Fshared%2Fquotes%2F[REDACTED]%2Fpdf%3Fx%3D1",
  ],
  [
    "a token cut to 40 characters",
    `/shared/quotes/${CHARACTERS_40}`,
    "/shared/quotes/[REDACTED]",
  ],
  [
    "a feature with a name of 43 characters",
    `/shared/${LONG_FEATURE}/${TOKEN}`,
    "/shared/[REDACTED]/[REDACTED]",
  ],
  [
    "a path with a long file name after the token",
    `/shared/quotes/${TOKEN}/${LONG_FILE}`,
    "/shared/quotes/[REDACTED]/[REDACTED]",
  ],
  [
    "an encoded path with a long file name after the token",
    `%2Fshared%2Fquotes%2F${TOKEN}%2F${LONG_FILE}`,
    "%2Fshared%2Fquotes%2F[REDACTED]%2F[REDACTED]",
  ],
  [
    "a path encoded twice",
    `callback=%252Fshared%252Fquotes%252F${TOKEN}&x=1`,
    "callback=%252Fshared%252Fquotes%252F[REDACTED]&x=1",
  ],
  [
    "a path encoded twice in small letters",
    `%252fshared%252fquotes%252f${TOKEN}%252fpdf`,
    "%252fshared%252fquotes%252f[REDACTED]%252fpdf",
  ],
  [
    "two addresses in one text",
    `GET /shared/quotes/${TOKEN} then https://app.example.test/shared/forms/${OTHER_TOKEN} failed`,
    "GET /shared/quotes/[REDACTED] then https://app.example.test/shared/forms/[REDACTED] failed",
  ],
  [
    "a sentence that ends with the address",
    `No answer from /shared/quotes/${TOKEN}.`,
    "No answer from /shared/quotes/[REDACTED].",
  ],
  [
    "JSON",
    `{"path":"/shared/quotes/${TOKEN}","status":500}`,
    '{"path":"/shared/quotes/[REDACTED]","status":500}',
  ],
  [
    "brackets and a comma",
    `failed (/shared/quotes/${TOKEN}), again`,
    "failed (/shared/quotes/[REDACTED]), again",
  ],
];

const UNCHANGED: [string, string][] = [
  ["an empty text", ""],
  ["39 characters", `/shared/quotes/${CHARACTERS_39}`],
  ["39 encoded characters", `%2Fshared%2Fquotes%2F${CHARACTERS_39}`],
  [
    "a line of a stack",
    "at clean (/app/src/shared/lib/redaction/private-url-span-exporter.ts:30:5)",
  ],
  ["another word that ends with shared", `/unshared/quotes/${TOKEN}`],
  ["another word that starts with shared", `/shared-files/quotes/${TOKEN}`],
  ["a long segment before shared", `/${TOKEN}/shared/quotes`],
  ["a long segment without shared", `/files/quotes/${TOKEN}`],
  ["a long word after the path", `/shared/quotes ${TOKEN}`],
  ["a route pattern", "/[locale]/shared/quotes/[token]"],
];

describe("hideShareLinkTokens", () => {
  it.each(ADDRESSES)("hides only the token in %s", (_label, text, expected) => {
    expect(hideShareLinkTokens(text)).toBe(expected);
  });

  it.each(UNCHANGED)("keeps %s", (_label, text) => {
    expect(hideShareLinkTokens(text)).toBe(text);
  });

  it("gives the same text when it runs twice", () => {
    const once = hideShareLinkTokens(
      `/shared/quotes/${TOKEN} %2Fshared%2Fforms%2F${OTHER_TOKEN}%2Fpdf`,
    );

    expect(once).toBe(
      "/shared/quotes/[REDACTED] %2Fshared%2Fforms%2F[REDACTED]%2Fpdf",
    );
    expect(hideShareLinkTokens(once)).toBe(
      "/shared/quotes/[REDACTED] %2Fshared%2Fforms%2F[REDACTED]%2Fpdf",
    );
  });

  it.each(ADDRESSES)(
    "changes nothing in a second run on %s",
    (_label, _text, expected) => {
      expect(hideShareLinkTokens(expected)).toBe(expected);
    },
  );

  it.each([
    ["shared", "/shared".repeat(20_000)],
    ["encoded shared", "%2Fshared".repeat(20_000)],
    ["shared encoded twice", "%252Fshared".repeat(20_000)],
    ["short segments after shared", `/shared${"/a".repeat(70_000)}`],
    [
      "segments of 39 characters",
      `/shared${`/${CHARACTERS_39}`.repeat(4_000)}`,
    ],
    ["one segment that ends badly", `/shared/${"a".repeat(140_000)}!`],
  ])("reads a hostile text of %s quickly", (_label, text) => {
    const start = performance.now();
    hideShareLinkTokens(text);

    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe("redact with the address of a share link", () => {
  it.each(ADDRESSES)("hides only the token in %s", (_label, text, expected) => {
    expect(redact(text)).toBe(expected);
  });

  it("hides it in a nested object, an array and an error", () => {
    expect(
      redact({
        call: { url: `/shared/quotes/${TOKEN}` },
        urls: [`/pl/shared/quotes/${TOKEN}`],
        err: new Error(`No answer from /shared/quotes/${TOKEN} in time`),
      }),
    ).toEqual({
      call: { url: "/shared/quotes/[REDACTED]" },
      urls: ["/pl/shared/quotes/[REDACTED]"],
      err: {
        name: "Error",
        message: "No answer from /shared/quotes/[REDACTED] in time",
      },
    });
  });

  it("hides a token that crosses the length limit of a string", () => {
    expect(redact(`${"x".repeat(1_970)}/shared/quotes/${TOKEN}`)).not.toContain(
      "AZCg",
    );
  });
});
