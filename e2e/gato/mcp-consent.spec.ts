import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page, type Response } from "@playwright/test";
import { collectPolicyViolations, LABELS, signUp, t } from "../helpers";

const OLA = {
  name: "Ola Connect",
  email: `mcp-${randomUUID().slice(0, 8)}@test.pl`,
  password: "OlaPassword123!",
};
const SECOND_ORGANIZATION = "Second Connect";

const RATE_LIMITED_RETRY = {
  intervals: [1_000, 3_000, 5_000],
  timeout: 40_000,
};

interface WaitingClient {
  server: Server;
  redirectUri: string;
  received: URL[];
}

let client: WaitingClient;
let clientId: string;
let secondOrganizationId: string;

async function openClient(): Promise<WaitingClient> {
  const received: URL[] = [];
  const server = createServer((request, response) => {
    const address = new URL(request.url ?? "/", "http://127.0.0.1");
    if (address.pathname === "/cb") {
      received.push(address);
    }
    response.end("You can close this window.");
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  return { server, received, redirectUri: `http://127.0.0.1:${port}/cb` };
}

function connection(baseURL: string): { address: string; verifier: string } {
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: client.redirectUri,
    scope: "mcp:read offline_access",
    state: "e2e-state",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${baseURL}/api/mcp`,
  });
  return {
    address: `${baseURL}/api/auth/oauth2/authorize?${query.toString()}`,
    verifier,
  };
}

function expectNotFramed(response: Response | null): void {
  const headers = response?.headers() ?? {};
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
}

async function signInOnThePage(page: Page): Promise<void> {
  await expect(async () => {
    await page.getByLabel(LABELS.email).fill(OLA.email);
    await page.locator("input#password").fill(OLA.password);
    await page.getByRole("button", { name: LABELS.signInSubmit }).click();
    await page.waitForURL(/\/oauth\/organization\?/, { timeout: 5_000 });
  }).toPass(RATE_LIMITED_RETRY);
}

function claimsOf(jwt: string): Record<string, unknown> {
  return JSON.parse(
    Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8"),
  ) as Record<string, unknown>;
}

test.describe.configure({ mode: "serial" });

test.describe("connecting an AI app on the overlay build", () => {
  test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.61" } });

  test.beforeAll(async () => {
    client = await openClient();
  });

  test.afterAll(async () => {
    await new Promise((resolve) => {
      client.server.close(resolve);
    });
  });

  test("setup: Ola has two organizations and an app is registered", async ({
    page,
    request: aiApp,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    await signUp(page, OLA);
    await expect(async () => {
      const signedIn = await page.request.post("/api/auth/sign-in/email", {
        headers: { origin: baseURL! },
        data: { email: OLA.email, password: OLA.password },
      });
      expect(signedIn.status()).toBe(200);
    }).toPass(RATE_LIMITED_RETRY);
    const created = await page.request.post("/api/auth/organization/create", {
      headers: { origin: baseURL! },
      data: {
        name: SECOND_ORGANIZATION,
        slug: `second-connect-${randomUUID().slice(0, 8)}`,
      },
    });
    expect(created.status()).toBe(200);
    secondOrganizationId = ((await created.json()) as { id: string }).id;

    // WHY: an AI app has no cookies of the person; better-auth refuses cookies without an Origin header.
    const registered = await aiApp.post("/api/auth/oauth2/register", {
      data: {
        client_name: "Claude",
        redirect_uris: [client.redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        token_endpoint_auth_method: "none",
      },
    });
    expect(registered.status()).toBe(201);
    clientId = ((await registered.json()) as { client_id: string }).client_id;
  });

  test("sign-in, picker and consent give a token for the chosen organization", async ({
    page,
    request: aiApp,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const violations = collectPolicyViolations(page);
    const { address, verifier } = connection(baseURL!);
    await page.goto(address);
    await page.waitForURL(/\/sign-in\?/);

    await signInOnThePage(page);
    expectNotFramed(await page.reload());
    await page
      .getByRole("button", { name: SECOND_ORGANIZATION, exact: true })
      .click();

    await page.waitForURL(/\/oauth\/consent\?/);
    expectNotFramed(await page.reload());
    await expect(page.locator("body")).toContainText("Claude");
    await expect(page.locator("body")).toContainText("127.0.0.1");
    await expect(page.locator("body")).toContainText(SECOND_ORGANIZATION);
    await expect(page.locator("body")).toContainText(OLA.email);
    await page.getByRole("button", { name: /^(Allow|Zezwól)$/ }).click();
    await page.waitForURL(/127\.0\.0\.1:\d+\/cb\?/);

    expect(client.received).toHaveLength(1);
    const [callback] = client.received;
    expect(callback?.searchParams.get("state")).toBe("e2e-state");
    const exchanged = await aiApp.post("/api/auth/oauth2/token", {
      form: {
        grant_type: "authorization_code",
        client_id: clientId,
        code: callback?.searchParams.get("code") ?? "",
        code_verifier: verifier,
        redirect_uri: client.redirectUri,
        resource: `${baseURL}/api/mcp`,
      },
    });
    expect(exchanged.status()).toBe(200);
    const { access_token: accessToken } = (await exchanged.json()) as {
      access_token: string;
    };
    expect(claimsOf(accessToken)).toMatchObject({
      aud: `${baseURL}/api/mcp`,
      scope: "mcp:read offline_access",
      org_id: secondOrganizationId,
    });

    const askForTools = (headers: Record<string, string>) =>
      aiApp.post("/api/mcp", {
        headers: {
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-06-18",
          ...headers,
        },
        data: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
      });
    expect((await askForTools({})).status()).toBe(401);
    const listed = await askForTools({
      authorization: `Bearer ${accessToken}`,
    });
    expect(listed.status()).toBe(200);
    expect(await listed.text()).toContain('"organizations_list-members"');
    expect(violations).toEqual([]);
  });

  test("Deny sends the app access_denied and no code", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    client.received.length = 0;
    await page.goto(connection(baseURL!).address);
    await page.waitForURL(/\/sign-in\?/);
    await signInOnThePage(page);
    await page
      .getByRole("button", {
        name: t("organizations.default-organization-name", { name: OLA.name }),
        exact: true,
      })
      .click();
    await page.waitForURL(/\/oauth\/consent\?/);

    await page.getByRole("button", { name: /^(Deny|Odmów)$/ }).click();
    await page.waitForURL(/127\.0\.0\.1:\d+\/cb\?/);

    expect(client.received).toHaveLength(1);
    expect(client.received[0]?.searchParams.get("error")).toBe("access_denied");
    expect(client.received[0]?.searchParams.has("code")).toBe(false);
  });
});
