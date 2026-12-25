import { afterEach, describe, expect, it, vi } from "vitest";
import { mcpOriginOf } from "../services/mcp-origin";

const REFUSED_ADDRESSES = [
  ["no address", undefined],
  ["an empty text", ""],
  ["a text that is not an address", "app.example.com"],
  ["http on a public host", "http://app.example.com"],
  ["ftp on localhost", "ftp://localhost"],
  ["a websocket on localhost", "ws://localhost:3000"],
  ["a websocket on a public host", "wss://app.example.com"],
  ["a path after an https host", "https://app.example.com/app"],
  ["a path after localhost", "http://localhost:3000/app"],
  ["a query", "https://app.example.com/?x=1"],
] as const;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("the origin of the authorization server", () => {
  it.each([
    ["https://app.example.com", "https://app.example.com"],
    ["https://app.example.com/", "https://app.example.com"],
    ["http://localhost:3000", "http://localhost:3000"],
    ["http://127.0.0.1:3000", "http://127.0.0.1:3000"],
    ["http://[::1]:3000", "http://[::1]:3000"],
  ])("of %s is %s", (appUrl, origin) => {
    expect(mcpOriginOf(appUrl)).toBe(origin);
  });

  it.each(REFUSED_ADDRESSES)("does not exist for %s", (_label, appUrl) => {
    expect(mcpOriginOf(appUrl)).toBeNull();
  });
});

describe("the auth plugins of the module", () => {
  it.each(REFUSED_ADDRESSES)(
    "are left out, without an error, for %s",
    async (_label, appUrl) => {
      vi.stubEnv("APP_URL", appUrl);

      const { authPlugins } = await import("../auth");

      expect(authPlugins).toEqual([]);
    },
  );

  it("are the keys, the authorization server and the guard for an https origin", async () => {
    vi.stubEnv("APP_URL", "https://app.example.com");

    const { authPlugins } = await import("../auth");

    expect(authPlugins.map(({ id }) => id)).toEqual([
      "jwt",
      "oauth-provider",
      "gato-mcp-guard",
    ]);
  });
});
