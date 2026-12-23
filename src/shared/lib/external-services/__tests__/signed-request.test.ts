import { describe, expect, it } from "vitest";
import { ServiceRequestError } from "@/shared/lib/external-services/request-target";
import {
  canonicalText,
  signedHeaders,
} from "@/shared/lib/external-services/signed-request";
import { verifyWebhook } from "@/shared/lib/signing/webhook-signature";

const SECRET_A = "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=";
const SECRET_B = "whsec_AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI=";
const ID = "0190a000-0000-7000-8000-00000000000a";
const TIMESTAMP = 1797930000;
const CONTEXT =
  "eyJ2IjoxLCJzZXJ2aWNlIjoicmVwb3J0cyIsIm9yZ2FuaXphdGlvbklkIjoiMDE5MGEwMDAtMDAwMC03MDAwLTgwMDAtMDAwMDAwMDAwMDAxIiwiYWN0b3IiOnsidHlwZSI6InVzZXIiLCJ1c2VySWQiOiIwMTkwYTAwMC0wMDAwLTcwMDAtODAwMC0wMDAwMDAwMDAwMDIifSwic2VydmljZU1vZGUiOmZhbHNlLCJpbXBlcnNvbmF0ZWRCeSI6bnVsbH0";
const POST_SIGNATURE_A = "v1,HlcB/FGn8wO9Ao3sIdHYOOFgntXksKc6RgipBzwb3Rc=";
const POST_SIGNATURE_B = "v1,51Cb3p12Zbo7LiqGhB158zDrKOPhvj4kU8lrANkQRT0=";
const GET_SIGNATURE_A = "v1,GCIZpxBE3OX0Czc143USjjwYgklmFeY8ac9TSh3SNGA=";

const POST_TEXT = [
  "gato-service-v1",
  "POST",
  "/api/v1/reports/%C5%82%C3%B3d%C5%BA%201?tag=x+y&tag=z",
  CONTEXT,
  "create-report-1",
  "31e7f383bc35ff51f371a3ed0cee9b0083d59b16b6f4e13333a0ca5cbef5c858",
].join("\n");
const GET_TEXT = [
  "gato-service-v1",
  "GET",
  "/api/v1/reports",
  CONTEXT,
  "",
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
].join("\n");

const POST_PARTS = {
  method: "POST",
  pathAndQuery: "/api/v1/reports/%C5%82%C3%B3d%C5%BA%201?tag=x+y&tag=z",
  context: CONTEXT,
  idempotencyKey: "create-report-1",
  body: '{"title":"Zażółć","year":2026}',
};
const POST_REQUEST = {
  method: "POST",
  url: new URL(
    "http://reports:8000/api/v1/reports/%C5%82%C3%B3d%C5%BA%201?tag=x+y&tag=z",
  ),
  context: CONTEXT,
  idempotencyKey: "create-report-1",
  body: '{"title":"Zażółć","year":2026}',
  secrets: [SECRET_A],
  id: ID,
  timestamp: TIMESTAMP,
};
const GET_REQUEST = {
  method: "GET",
  url: new URL("http://reports:8000/api/v1/reports"),
  context: CONTEXT,
  idempotencyKey: null,
  body: undefined,
  secrets: [SECRET_A],
  id: ID,
  timestamp: TIMESTAMP,
};

function verifyText(headers: Record<string, string>, body: string) {
  return verifyWebhook({
    secrets: [SECRET_A],
    headers,
    body,
    now: () => 1797930000,
  });
}

describe("canonicalText", () => {
  it("builds the POST text of the published test vector", () => {
    expect(canonicalText(POST_PARTS)).toBe(POST_TEXT);
  });

  it("leaves the key line empty and hashes zero bytes for a GET", () => {
    expect(
      canonicalText({
        method: "GET",
        pathAndQuery: "/api/v1/reports",
        context: CONTEXT,
        idempotencyKey: null,
        body: undefined,
      }),
    ).toBe(GET_TEXT);
  });
});

describe("signedHeaders", () => {
  it("returns exactly the five headers of the POST vector", () => {
    expect(signedHeaders(POST_REQUEST)).toStrictEqual({
      "webhook-id": "0190a000-0000-7000-8000-00000000000a",
      "webhook-timestamp": "1797930000",
      "webhook-signature": POST_SIGNATURE_A,
      "gato-context": CONTEXT,
      "idempotency-key": "create-report-1",
    });
  });

  it("returns exactly four headers for the GET vector, without a key", () => {
    expect(signedHeaders(GET_REQUEST)).toStrictEqual({
      "webhook-id": "0190a000-0000-7000-8000-00000000000a",
      "webhook-timestamp": "1797930000",
      "webhook-signature": GET_SIGNATURE_A,
      "gato-context": CONTEXT,
    });
  });

  it("signs the POST vector with another secret", () => {
    expect(
      signedHeaders({ ...POST_REQUEST, secrets: [SECRET_B] }),
    ).toHaveProperty("webhook-signature", POST_SIGNATURE_B);
  });

  it("signs with every secret, in the given order", () => {
    expect(
      signedHeaders({ ...POST_REQUEST, secrets: [SECRET_A, SECRET_B] }),
    ).toHaveProperty(
      "webhook-signature",
      `${POST_SIGNATURE_A} ${POST_SIGNATURE_B}`,
    );
  });

  it.each([
    ["one character", "a"],
    ["the first and last visible characters", "!~"],
    ["255 characters", "k".repeat(255)],
  ])("accepts an idempotency key of %s", (_label, idempotencyKey) => {
    expect(signedHeaders({ ...POST_REQUEST, idempotencyKey })).toHaveProperty(
      "idempotency-key",
      idempotencyKey,
    );
  });

  it.each([
    ["an empty string", ""],
    ["256 characters", "k".repeat(256)],
    ["a space", "a b"],
    ["a line break", "a\nb"],
    ["a line break at the end", "ab\n"],
    ["a delete character", "a\u007fb"],
    ["a non-ASCII letter", "ą"],
  ])("refuses an idempotency key with %s", (_label, idempotencyKey) => {
    expect(() => signedHeaders({ ...POST_REQUEST, idempotencyKey })).toThrow(
      ServiceRequestError,
    );
  });
});

describe("the refusal of an idempotency key", () => {
  it("explains the rule without repeating the key", () => {
    const run = () =>
      signedHeaders({ ...POST_REQUEST, idempotencyKey: "planted key" });

    expect(run).toThrow(
      new ServiceRequestError(
        "idempotencyKey must have 1 to 255 visible ASCII characters",
      ),
    );
    expect(run).not.toThrow("planted");
  });
});

describe("verification by the receiver", () => {
  it("accepts the signed headers for the canonical text", () => {
    expect(
      verifyText(signedHeaders(POST_REQUEST), canonicalText(POST_PARTS)),
    ).toEqual({ ok: true });
  });

  it.each([
    ["method", { method: "PUT" }],
    [
      "path",
      { pathAndQuery: "/api/v1/reports/%C5%82%C3%B3d%C5%BA%202?tag=x+y&tag=z" },
    ],
    [
      "query",
      { pathAndQuery: "/api/v1/reports/%C5%82%C3%B3d%C5%BA%201?tag=x+y&tag=q" },
    ],
    ["context", { context: "eyJ2IjoxfQ" }],
    ["idempotency key", { idempotencyKey: "create-report-2" }],
    ["missing idempotency key", { idempotencyKey: null }],
    ["body", { body: '{"title":"Zażółć","year":2027}' }],
    ["missing body", { body: undefined }],
  ])("refuses a changed %s", (_label, change) => {
    expect(
      verifyText(
        signedHeaders(POST_REQUEST),
        canonicalText({ ...POST_PARTS, ...change }),
      ),
    ).toEqual({ ok: false, problem: "signature" });
  });
});
