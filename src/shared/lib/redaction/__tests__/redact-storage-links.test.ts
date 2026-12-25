import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { redact } from "../redact";

const SIGNATURE = "ab12".repeat(16);
const CREDENTIAL = "test-access-key%2F20261225%2Fauto%2Fs3%2Faws4_request";
const SESSION = "session%2Fvalue%2B".repeat(4);
const TOKEN = "eyJrIjoiYSJ9.Zm9v-YmFy_YmF6";

const S3_LINK = [
  "https://bucket.example.test/orgs/org1/exports/a.csv?X-Amz-Algorithm=AWS4-HMAC-SHA256",
  `X-Amz-Credential=${CREDENTIAL}`,
  "X-Amz-Date=20261225T120000Z",
  "X-Amz-Expires=900",
  `X-Amz-Security-Token=${SESSION}`,
  `X-Amz-Signature=${SIGNATURE}`,
  "X-Amz-SignedHeaders=host",
  "x-id=GetObject",
].join("&");
const CLEAN_S3_LINK =
  "https://bucket.example.test/orgs/org1/exports/a.csv?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=[REDACTED]&X-Amz-Date=20261225T120000Z&X-Amz-Expires=900&X-Amz-Security-Token=[REDACTED]&X-Amz-Signature=[REDACTED]&X-Amz-SignedHeaders=host&x-id=GetObject";

describe("redact with a link to a stored object", () => {
  it.each([
    ["a signed S3 link", S3_LINK, CLEAN_S3_LINK],
    [
      "a link of the local storage",
      `https://app.example.test/api/storage/links/${TOKEN}`,
      "https://app.example.test/api/storage/links/[REDACTED]",
    ],
    [
      "the path of such a link",
      `/api/storage/links/${TOKEN}`,
      "/api/storage/links/[REDACTED]",
    ],
    [
      "a path with a query",
      `/api/storage/links/${TOKEN}?part=1`,
      "/api/storage/links/[REDACTED]?part=1",
    ],
    [
      "a sentence with both",
      `GET /api/storage/links/${TOKEN} failed, tried ${S3_LINK} next`,
      `GET /api/storage/links/[REDACTED] failed, tried ${CLEAN_S3_LINK} next`,
    ],
    [
      "two links in one text",
      `/api/storage/links/${TOKEN} /api/storage/links/${TOKEN}`,
      "/api/storage/links/[REDACTED] /api/storage/links/[REDACTED]",
    ],
    [
      "the signature as the last parameter",
      `https://bucket.example.test/a.csv?X-Amz-Expires=900&X-Amz-Signature=${SIGNATURE}`,
      "https://bucket.example.test/a.csv?X-Amz-Expires=900&X-Amz-Signature=[REDACTED]",
    ],
  ])(
    "hides the secret part of %s and keeps the rest",
    (_label, input, expected) => {
      expect(redact(input)).toBe(expected);
    },
  );

  it("hides it in a nested object, an array and an error", () => {
    expect(
      redact({
        call: { link: { method: "GET", url: S3_LINK } },
        urls: [`/api/storage/links/${TOKEN}`],
        err: new Error(`No answer from /api/storage/links/${TOKEN} in time`),
      }),
    ).toEqual({
      call: { link: { method: "GET", url: CLEAN_S3_LINK } },
      urls: ["/api/storage/links/[REDACTED]"],
      err: {
        name: "Error",
        message: "No answer from /api/storage/links/[REDACTED] in time",
      },
    });
  });

  it("hides a token that crosses the length limit of a string", () => {
    const text = `${"x".repeat(1970)}/api/storage/links/${"T0k3n".repeat(200)}`;

    expect(redact(text)).not.toMatch(/T0k3n/);
  });

  it.each([
    "/api/storage/links/",
    "/api/storage/links",
    "/api/uploads/11111111-1111-4111-8111-111111111111",
    "https://bucket.example.test/a.csv?X-Amz-Date=20261225T120000Z&X-Amz-Expires=900",
  ])("keeps %s", (text) => {
    expect(redact(text)).toBe(text);
  });

  test.prop([fc.stringMatching(/^[A-Za-z0-9_-][A-Za-z0-9._~-]{15,199}$/)])(
    "hides every token",
    (token) => {
      expect(
        redact(`https://app.example.test/api/storage/links/${token}`),
      ).toBe("https://app.example.test/api/storage/links/[REDACTED]");
    },
  );
});
