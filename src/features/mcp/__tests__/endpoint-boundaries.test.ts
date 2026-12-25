import { beforeEach, describe, expect, it, vi } from "vitest";

const { env } = vi.hoisted(() => ({
  env: { APP_URL: "", MCP_ALLOWED_ORIGINS: [] as string[] },
}));

vi.mock("@/env", () => ({ env }));

import {
  endpointDisabled,
  errorAnswer,
  methodNotAllowed,
  preflightAnswer,
} from "../services/endpoint-answers";
import { appOrigin } from "../services/endpoint-settings";
import {
  comesFromAllowedOrigin,
  corsHeaders,
  isSentToThisApp,
  preflightHeaders,
} from "../services/origin-check";
import { verificationRequest } from "../services/verification-request";

const RESOURCE = "https://app.example.com/api/mcp";

function requestWith(headers: Record<string, string> = {}): Request {
  return new Request("http://10.0.0.5:8080/api/mcp?x=1", {
    method: "POST",
    headers,
    body: "{}",
  });
}

beforeEach(() => {
  env.APP_URL = "https://app.example.com";
  env.MCP_ALLOWED_ORIGINS = ["https://claude.ai", "https://chat.example"];
});

describe("the origin of the app", () => {
  it("is APP_URL without a slash at the end", () => {
    env.APP_URL = "https://app.example.com/";

    expect(appOrigin()).toBe("https://app.example.com");
  });

  it.each(["http://app.example.com", "https://app.example.com/app", ""])(
    "cannot be %j, and the error names the variable",
    (appUrl) => {
      env.APP_URL = appUrl;

      expect(() => appOrigin()).toThrow(
        "APP_URL is not an origin the mcp module can use",
      );
    },
  );
});

describe("a call to the endpoint", () => {
  it.each([
    ["no origin", {}, true],
    ["the app", { origin: "https://app.example.com" }, true],
    ["a listed origin", { origin: "https://claude.ai" }, true],
    ["an origin not listed", { origin: "https://evil.example" }, false],
    ["an opaque origin", { origin: "null" }, false],
  ])("from %s is accepted: %s", (_label, headers, expected) => {
    expect(comesFromAllowedOrigin(requestWith(headers))).toBe(expected);
  });

  it.each([
    ["APP.example.com", true],
    ["app.example.com:8080", false],
    ["evil.example", false],
  ])("sent to the host %s is for this app: %s", (host, expected) => {
    expect(
      isSentToThisApp(
        requestWith({ host, "x-forwarded-host": "app.example.com" }),
      ),
    ).toBe(expected);
  });
});

describe("what a page of another site may read and send", () => {
  it("is named for a listed origin", () => {
    const request = requestWith({ origin: "https://claude.ai" });

    expect(corsHeaders(request)).toEqual({
      "Access-Control-Allow-Origin": "https://claude.ai",
      "Access-Control-Expose-Headers":
        "WWW-Authenticate, Retry-After, X-Correlation-Id",
      Vary: "Origin",
    });
    expect(preflightHeaders(request)).toEqual({
      "Access-Control-Allow-Origin": "https://claude.ai",
      "Access-Control-Expose-Headers":
        "WWW-Authenticate, Retry-After, X-Correlation-Id",
      Vary: "Origin",
      "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers":
        "Authorization, Content-Type, DPoP, MCP-Protocol-Version, Mcp-Method, Mcp-Name",
    });
  });

  it.each([
    ["no origin", {}],
    ["the app itself", { origin: "https://app.example.com" }],
    ["an origin not listed", { origin: "https://evil.example" }],
  ])("is nothing for %s", (_label, headers) => {
    expect(corsHeaders(requestWith(headers))).toEqual({});
    expect(preflightHeaders(requestWith(headers))).toEqual({});
  });
});

describe("the answers of the endpoint", () => {
  it("name the methods it has, and are never cached", async () => {
    const answers = [
      methodNotAllowed(),
      preflightAnswer({ Vary: "Origin" }),
      endpointDisabled(),
      errorAnswer(400, "invalid_request", { "X-Correlation-Id": "id-1" }),
    ];

    expect(
      answers.map(({ status, headers }) => [
        status,
        Object.fromEntries(headers),
      ]),
    ).toEqual([
      [405, { "cache-control": "no-store", allow: "POST, OPTIONS" }],
      [
        204,
        {
          "cache-control": "no-store",
          allow: "POST, OPTIONS",
          vary: "Origin",
        },
      ],
      [404, { "cache-control": "no-store" }],
      [
        400,
        {
          "cache-control": "no-store",
          "content-type": "application/json",
          "x-correlation-id": "id-1",
        },
      ],
    ]);
    expect(await answers[3]?.json()).toEqual({ error: "invalid_request" });
  });
});

describe("the request the auth library sees", () => {
  it("has the public address and only the headers of the token", () => {
    const seen = verificationRequest(
      requestWith({
        authorization: "DPoP token-1",
        dpop: "proof-1",
        cookie: "session=1",
        "x-forwarded-host": "evil.example",
      }),
      RESOURCE,
    );

    expect(seen.url).toBe("https://app.example.com/api/mcp");
    expect(seen.method).toBe("POST");
    expect(Object.fromEntries(seen.headers)).toEqual({
      authorization: "DPoP token-1",
      dpop: "proof-1",
    });
  });

  it("does not invent a header the caller left out", () => {
    expect(
      Object.fromEntries(
        verificationRequest(requestWith({ dpop: "proof-1" }), RESOURCE).headers,
      ),
    ).toEqual({ dpop: "proof-1" });
    expect(
      Object.fromEntries(verificationRequest(requestWith(), RESOURCE).headers),
    ).toEqual({});
  });
});
