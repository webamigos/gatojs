import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { modules: { mcp: { enabled: false } } },
}));
vi.mock("@/shared/lib/auth", () => {
  const unavailable = () => {
    throw new Error("the authorization server is not available");
  };
  return {
    auth: {
      handler: unavailable,
      api: { getOAuthServerConfig: unavailable },
    },
  };
});

import {
  askAuthorizationServer,
  askProtectedResource,
} from "./discovery-fixture";

beforeEach(() => {
  vi.stubEnv("APP_URL", "https://app.example.com");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a project that disabled the mcp module", () => {
  it.each([[["api", "mcp"]], [[]], [["other"]]])(
    "has no protected resource document for the path %j",
    async (rest) => {
      const answers = [
        await askProtectedResource(rest),
        await askProtectedResource(rest, { method: "OPTIONS" }),
      ];

      expect(answers.map(({ status }) => status)).toEqual([404, 404]);
      expect(
        answers.map(({ headers }) => headers.get("cache-control")),
      ).toEqual(["no-store", "no-store"]);
    },
  );

  it.each([[["api", "auth"]], [[]], [["other"]]])(
    "has no authorization server document for the path %j",
    async (rest) => {
      const answers = [
        await askAuthorizationServer(rest),
        await askAuthorizationServer(rest, { method: "OPTIONS" }),
      ];

      expect(answers.map(({ status }) => status)).toEqual([404, 404]);
      expect(
        answers.map(({ headers }) => headers.get("cache-control")),
      ).toEqual(["no-store", "no-store"]);
    },
  );
});
