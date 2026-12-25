import { beforeEach, describe, expect, it, vi } from "vitest";

const { findConsent, warn } = vi.hoisted(() => ({
  findConsent: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { oauthConsent: { findFirst: findConsent } },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: { warn } }));

import {
  allowedTheClient,
  isAnswerToAFetch,
  isLibraryError,
  leavesTheApp,
  logRefusedConnection,
} from "../services/authorize-answer";

const APP = "http://localhost:3000";

beforeEach(() => {
  findConsent.mockResolvedValue({ id: "consent-1" });
});

describe("an answer of authorize", () => {
  it.each([
    ["the header", `https://client.example/cb`, { url: "/oauth/consent" }],
    ["the body", "/oauth/consent", { url: "https://client.example/cb" }],
    ["an address nobody can read", "http://", null],
  ])("leaves the app when it does so in %s", (_label, location, returned) => {
    expect(leavesTheApp({ location, returned }, APP)).toBe(true);
  });

  it.each([
    ["both addresses in the app", "/sign-in", { url: "/oauth/consent" }],
    ["nothing returned", "/sign-in", undefined],
    ["null returned", null, null],
    ["no address at all", undefined, {}],
    [
      "an address that is not text",
      "/sign-in",
      { url: new URL("https://client.example/cb") },
    ],
  ])("stays in the app with %s", (_label, location, returned) => {
    expect(leavesTheApp({ location, returned }, APP)).toBe(false);
  });

  it.each([
    [undefined, false],
    [null, false],
    [{}, false],
    [{ url: "/oauth/consent" }, true],
  ])("%j is for a fetch: %s", (returned, expected) => {
    expect(isAnswerToAFetch({ location: null, returned })).toBe(expected);
  });
});

describe("a client the person allowed", () => {
  it.each([
    ["the query, without a body", { query: { client_id: "client-1" } }],
    ["the body, without a query", { body: { client_id: "client-1" } }],
    [
      "the query, with an empty body",
      { query: { client_id: "client-1" }, body: null },
    ],
  ])("is named in %s", async (_label, request) => {
    expect(await allowedTheClient("user-1", request)).toBe(true);
  });

  it.each([
    ["a list of clients", { query: { client_id: ["client-1", "client-2"] } }],
    ["a filter instead of a client", { body: { client_id: { not: "x" } } }],
    [
      "two clients",
      { query: { client_id: "client-1" }, body: { client_id: "client-2" } },
    ],
    ["no client", { query: {}, body: {} }],
  ])("is not in a request with %s", async (_label, request) => {
    expect(await allowedTheClient("user-1", request)).toBe(false);
  });

  it("is nobody's without a session or a consent", async () => {
    const request = { query: { client_id: "client-1" } };

    expect(await allowedTheClient(undefined, request)).toBe(false);
    findConsent.mockResolvedValue(null);
    expect(await allowedTheClient("user-1", request)).toBe(false);
  });
});

describe("the error page of the library", () => {
  it.each([
    ["a relative address", "/sign-in?error=invalid_client", undefined],
    [
      "an absolute address in the app",
      "http://localhost:3000/sign-in?error=invalid_client",
      null,
    ],
    ["an error without a value", "/sign-in?error=", null],
    ["the body only", null, { url: "/sign-in?error=invalid_client" }],
    [
      "the header, next to another address in the body",
      "/sign-in?error=invalid_client",
      { url: "/oauth/consent" },
    ],
    [
      "the body, next to an address nobody can read in the header",
      "http://",
      { url: "/sign-in?error=invalid_client" },
    ],
  ])("is recognized in %s", (_label, location, returned) => {
    expect(isLibraryError({ location, returned }, APP)).toBe(true);
  });

  it.each([
    ["a signed request", "/sign-in?error=login_required&sig=abc", null],
    ["a sign-in without an error", "/sign-in?client_id=client-1", null],
    ["another path", "/oauth/error?error=invalid_client", null],
    ["a longer path", "/sign-in/help?error=invalid_client", null],
    [
      "another origin",
      "https://client.example/sign-in?error=invalid_client",
      null,
    ],
    [
      "another port",
      "http://localhost:3001/sign-in?error=invalid_client",
      null,
    ],
    ["an address nobody can read", "http://", null],
    [
      "an address that is not text",
      null,
      { url: new URL("http://localhost:3000/sign-in?error=invalid_client") },
    ],
    ["no address", undefined, undefined],
    [
      "an error and a sign-in in two different addresses",
      "/sign-in",
      { url: "/oauth/consent?error=invalid_client" },
    ],
  ])("is not %s", (_label, location, returned) => {
    expect(isLibraryError({ location, returned }, APP)).toBe(false);
  });
});

describe("the log line of a refused connection", () => {
  const REFUSED = { location: "/oauth/error?error=denied", returned: null };

  beforeEach(() => {
    warn.mockClear();
  });

  it.each<[string, Parameters<typeof logRefusedConnection>[0], string | null]>([
    ["the query", { query: { client_id: "client-1" } }, "client-1"],
    ["the body", { body: { client_id: "client-1" } }, "client-1"],
    [
      "both, when they agree",
      { query: { client_id: "client-1" }, body: { client_id: "client-1" } },
      "client-1",
    ],
    ["nothing", {}, null],
    ["an empty query and no body", { query: {}, body: null }, null],
    [
      "two different clients",
      { query: { client_id: "client-1" }, body: { client_id: "client-2" } },
      null,
    ],
    ["a list", { query: { client_id: ["client-1"] } }, null],
  ])("names the client of %s", (_label, request, clientId) => {
    logRefusedConnection(request, REFUSED);

    expect(warn.mock.calls).toEqual([
      ["[MCP] A connection was refused", { clientId, errorCode: "denied" }],
    ]);
  });

  it("keeps 100 characters of a client id and cuts the rest", () => {
    const kept = "client-id-".repeat(10);

    logRefusedConnection({ query: { client_id: kept } }, REFUSED);
    logRefusedConnection({ query: { client_id: `${kept}x` } }, REFUSED);

    expect(warn.mock.calls).toEqual([
      [
        "[MCP] A connection was refused",
        { clientId: kept, errorCode: "denied" },
      ],
      [
        "[MCP] A connection was refused",
        { clientId: kept, errorCode: "denied" },
      ],
    ]);
  });

  it.each([
    ["the last of the query", "/cb?error=own&error=denied", null, "denied"],
    [
      "the last of three in the query",
      "/cb?error=own&error=second&error=denied",
      null,
      "denied",
    ],
    [
      "the fragment",
      "https://client.example/cb#error=denied&state=state-1",
      null,
      "denied",
    ],
    [
      "the fragment and not the query",
      "https://client.example/cb?error=own#error=denied",
      null,
      "denied",
    ],
    ["the body", null, { url: "/oauth/error?error=denied" }, "denied"],
    [
      "the body when the header has none",
      "/oauth/error",
      { url: "/oauth/error?error=denied" },
      "denied",
    ],
    [
      "the header before the body",
      "/oauth/error?error=denied",
      { url: "/oauth/error?error=other" },
      "denied",
    ],
    [
      "the body when nobody can read the header",
      "http://",
      { url: "/oauth/error?error=denied" },
      "denied",
    ],
    ["no error", "/oauth/error?state=state-1#top", null, undefined],
    ["no address", undefined, undefined, undefined],
    ["an address nobody can read", "http://", null, undefined],
  ])("has the error code of %s", (_label, location, returned, errorCode) => {
    logRefusedConnection(
      { query: { client_id: "client-1" } },
      { location, returned },
    );

    expect(warn.mock.calls).toEqual([
      ["[MCP] A connection was refused", { clientId: "client-1", errorCode }],
    ]);
  });
});
