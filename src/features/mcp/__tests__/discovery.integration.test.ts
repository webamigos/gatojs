import { afterAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.APP_URL = "https://app.example.com";
});
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { GET as authRoute } from "@/app/api/auth/[...all]/route";
import { prisma } from "@/shared/lib/prisma";
import {
  askAuthorizationServer,
  askProtectedResource,
} from "./discovery-fixture";

type Document = Record<string, unknown>;

async function documentOf(response: Response): Promise<Document> {
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("application/json");
  return (await response.json()) as Document;
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the protected resource document", () => {
  it.each([
    ["with the path of the endpoint", ["api", "mcp"]],
    ["without a path", []],
  ])("names the resource and its server %s", async (_label, rest) => {
    const document = await documentOf(await askProtectedResource(rest));

    expect(document).toMatchObject({
      resource: "https://app.example.com/api/mcp",
      authorization_servers: ["https://app.example.com/api/auth"],
      scopes_supported: ["mcp:read"],
      bearer_methods_supported: ["header"],
    });
    expect(JSON.stringify(document)).not.toContain("offline_access");
  });

  it.each([
    [["other"]],
    [["api"]],
    [["api", "mcpx"]],
    [["api", "mcp", "other"]],
    [["API", "MCP"]],
    [["api%2Fmcp"]],
    [["en", "api", "mcp"]],
    [["api", "auth"]],
  ])("does not exist for the unknown path %j", async (rest) => {
    const answers = [
      await askProtectedResource(rest),
      await askProtectedResource(rest, { method: "OPTIONS" }),
    ];

    expect(answers.map(({ status }) => status)).toEqual([404, 404]);
    expect(answers.map(({ headers }) => headers.get("cache-control"))).toEqual([
      "no-store",
      "no-store",
    ]);
    expect(await answers[0]?.text()).not.toContain("authorization_servers");
  });
});

describe("the authorization server document", () => {
  it("describes the server a client may use", async () => {
    const document = await documentOf(
      await askAuthorizationServer(["api", "auth"]),
    );

    expect(document).toMatchObject({
      issuer: "https://app.example.com/api/auth",
      authorization_endpoint:
        "https://app.example.com/api/auth/oauth2/authorize",
      token_endpoint: "https://app.example.com/api/auth/oauth2/token",
      registration_endpoint: "https://app.example.com/api/auth/oauth2/register",
      revocation_endpoint: "https://app.example.com/api/auth/oauth2/revoke",
      jwks_uri: "https://app.example.com/api/auth/jwks",
      scopes_supported: ["mcp:read", "offline_access"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      response_types_supported: ["code"],
      code_challenge_methods_supported: ["S256"],
      authorization_response_iss_parameter_supported: true,
      token_endpoint_auth_methods_supported: expect.arrayContaining(["none"]),
    });
  });

  it("does not offer client metadata documents, which would make the server call the client", async () => {
    const document = await documentOf(
      await askAuthorizationServer(["api", "auth"]),
    );

    expect(document.client_id_metadata_document_supported).not.toBe(true);
  });

  it("does not offer OpenID endpoints the module closes", async () => {
    const document = await documentOf(
      await askAuthorizationServer(["api", "auth"]),
    );

    expect(document).not.toHaveProperty("userinfo_endpoint");
    expect(document).not.toHaveProperty("end_session_endpoint");
  });

  it.each([
    [[]],
    [["other"]],
    [["api"]],
    [["api", "authx"]],
    [["api", "auth", "other"]],
    [["API", "AUTH"]],
    [["api%2Fauth"]],
    [["api", "mcp"]],
  ])("does not exist for the path %j of another issuer", async (rest) => {
    const answers = [
      await askAuthorizationServer(rest),
      await askAuthorizationServer(rest, { method: "OPTIONS" }),
    ];

    expect(answers.map(({ status }) => status)).toEqual([404, 404]);
    expect(answers.map(({ headers }) => headers.get("cache-control"))).toEqual([
      "no-store",
      "no-store",
    ]);
    expect(await answers[0]?.text()).not.toContain("issuer");
  });
});

describe.each([
  ["the protected resource document", askProtectedResource, ["api", "mcp"]],
  ["the bare protected resource document", askProtectedResource, []],
  [
    "the authorization server document",
    askAuthorizationServer,
    ["api", "auth"],
  ],
] as const)("%s", (_label, ask, rest) => {
  it("is readable by a script of any site, without its cookies", async () => {
    const response = await ask([...rest], {
      headers: { origin: "https://inspector.example" },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.has("access-control-allow-credentials")).toBe(
      false,
    );
    expect(response.headers.has("set-cookie")).toBe(false);
  });

  it("answers the preflight a browser sends for the MCP version header", async () => {
    const response = await ask([...rest], {
      method: "OPTIONS",
      headers: {
        origin: "https://inspector.example",
        "access-control-request-method": "GET",
        "access-control-request-headers": "mcp-protocol-version",
      },
    });

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("access-control-allow-methods")).toMatch(
      /\bGET\b/,
    );
    expect(response.headers.get("access-control-allow-headers")).toMatch(
      /(?:^|,\s*)(?:\*|mcp-protocol-version)(?:\s*,|$)/i,
    );
    expect(response.headers.has("access-control-allow-credentials")).toBe(
      false,
    );
  });

  it("keeps the addresses of APP_URL whatever host the request names", async () => {
    const text = await (
      await ask([...rest], {
        headers: {
          host: "evil.example",
          "x-forwarded-host": "evil.example",
          "x-forwarded-proto": "http",
        },
      })
    ).text();

    expect(text).toContain("https://app.example.com/api/auth");
    expect(text).not.toContain("evil.example");
    expect(text).not.toContain("10.0.0.7");
  });
});

describe("a path that does not exist", () => {
  it("is readable by a script, which then tries the next address", async () => {
    const answers = [
      await askProtectedResource(["other"]),
      await askAuthorizationServer([]),
    ];

    expect(
      answers.map(({ headers }) => headers.get("access-control-allow-origin")),
    ).toEqual(["*", "*"]);
  });
});

describe("the discovery routes", () => {
  it("are never rendered in a build, where APP_URL is another one", async () => {
    const routes: { dynamic?: string }[] = [
      await import("@/app/.well-known/oauth-protected-resource/[[...path]]/route"),
      await import("@/app/.well-known/oauth-authorization-server/[[...path]]/route"),
    ];

    expect(routes.map(({ dynamic }) => dynamic)).toEqual([
      "force-dynamic",
      "force-dynamic",
    ]);
  });
});

describe("OpenID discovery", () => {
  it.each([
    "/api/auth/.well-known/openid-configuration",
    "/api/auth/.well-known/openid-configuration?x=1",
  ])("answers 404 for %s, not 500", async (address) => {
    const response = await authRoute(
      new Request(`https://app.example.com${address}`),
    );

    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("issuer");
  });
});
