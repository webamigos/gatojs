import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { openAuthBrowser } from "@/test/integration/auth-browser";
import { resetDatabase } from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";
import { createPasswordUser } from "@/test/integration/two-factor-user";
import {
  authorizePath,
  clearOauthTables,
  nextAddress,
  PASSWORD,
  REDIRECT_URI,
  register,
  rowsOf,
  send,
  storedCodes,
} from "./oauth-flow-fixture";
import { refusalLines } from "./refusal-log-fixture";
import {
  ACCEPTED_REDIRECTS,
  CURSOR_CALLBACK,
  FIELDS_THE_SERVER_WOULD_CALL,
  REFUSED_REDIRECTS,
} from "./registration-cases-fixture";

const ANNA = "anna@example.com";

let logs: LogCapture | undefined;

function startLogs(): void {
  logs?.restore();
  logs = captureLogs();
}

async function expectConnectionRefused(
  address: URL | null,
  clientId: string,
  errorCode: string,
): Promise<void> {
  expect(address?.href).toBe("http://localhost:3000/oauth/error");
  expect(refusalLines(logs)).toEqual([
    { level: "warn", attributes: { clientId, errorCode } },
  ]);
  expect(await storedCodes()).toBe(0);
}

async function expectRefused(response: Response, error: string) {
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    error,
    error_description: expect.stringMatching(/\S/),
  });
  expect(await rowsOf("oauthClient")).toEqual([]);
}

beforeEach(async () => {
  await resetDatabase();
  await clearOauthTables();
  startLogs();
});

afterEach(() => {
  logs?.restore();
  logs = undefined;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("POST /oauth2/register", () => {
  it.each(ACCEPTED_REDIRECTS)("stores a client for %j", async (uri) => {
    const response = await register({ redirect_uris: [uri] });

    expect(response.status).toBe(201);
    expect(await rowsOf("oauthClient")).toEqual([
      expect.objectContaining({ redirectUris: [uri] }),
    ]);
  });

  it.each(REFUSED_REDIRECTS)("refuses %s: %j", async (_label, uri) => {
    await expectRefused(
      await register({ redirect_uris: [uri] }),
      "invalid_redirect_uri",
    );
  });

  it.each(["web", "native"])(
    "refuses a private scheme and an insecure host for application_type %s",
    async (applicationType) => {
      await expectRefused(
        await register({
          application_type: applicationType,
          redirect_uris: ["cursor://anysphere.cursor-mcp/cb"],
        }),
        "invalid_redirect_uri",
      );
      await expectRefused(
        await register({
          application_type: applicationType,
          redirect_uris: ["http://client.example/cb"],
        }),
        "invalid_redirect_uri",
      );
    },
  );

  it.each([
    "vscode://anysphere.cursor-mcp/oauth/callback",
    "cursor://evil.cursor-mcp/oauth/callback",
    "cursor://anysphere.cursor-mcp/oauth/callback?from=mcp",
    "com.example.app:/oauth/callback",
  ])("refuses %s for application_type native", async (uri) => {
    await expectRefused(
      await register({ application_type: "native", redirect_uris: [uri] }),
      "invalid_redirect_uri",
    );
    await expectRefused(
      await register({
        application_type: "native",
        redirect_uris: [CURSOR_CALLBACK, uri],
      }),
      "invalid_redirect_uri",
    );
  });

  it("stores a client with five redirect addresses and refuses one with six", async () => {
    const five = [
      "https://client.example/1",
      "https://client.example/2",
      "https://client.example/3",
      "https://client.example/4",
      "https://client.example/5",
    ];
    await expectRefused(
      await register({
        redirect_uris: [...five, "https://client.example/6"],
      }),
      "invalid_redirect_uri",
    );

    expect((await register({ redirect_uris: five })).status).toBe(201);
  });

  it("stores a name with 100 characters and refuses one with 101", async () => {
    await expectRefused(
      await register({ client_name: "x".repeat(101) }),
      "invalid_client_metadata",
    );

    expect((await register({ client_name: "x".repeat(100) })).status).toBe(201);
  });

  it.each([[true], [false], [null]])(
    "refuses skip_consent %j",
    async (value) => {
      await expectRefused(
        await register({ skip_consent: value }),
        "invalid_client_metadata",
      );
    },
  );

  it.each(FIELDS_THE_SERVER_WOULD_CALL)(
    "refuses %s with %j, an address the server would call",
    async (field, value) => {
      await expectRefused(
        await register({ [field]: value }),
        "invalid_client_metadata",
      );
    },
  );

  it.each(["client_uri", "logo_uri", "tos_uri", "policy_uri"])(
    "refuses a script or plain http as %s and stores an https address",
    async (field) => {
      await expectRefused(
        await register({ [field]: "javascript:alert(1)" }),
        "invalid_client_metadata",
      );
      await expectRefused(
        await register({ [field]: "http://client.example/x" }),
        "invalid_client_metadata",
      );

      expect(
        (await register({ [field]: "https://client.example/x" })).status,
      ).toBe(201);
    },
  );

  it("refuses a registration over 16 KB and stores a smaller one", async () => {
    await expectRefused(
      await register({ contacts: ["x".repeat(16384)] }),
      "invalid_client_metadata",
    );

    expect((await register({ contacts: ["x".repeat(15000)] })).status).toBe(
      201,
    );
  });

  it("stores a redirect address of 2048 characters and refuses 2049", async () => {
    const longest = `https://client.example/${"x".repeat(2025)}`;
    await expectRefused(
      await register({ redirect_uris: [`${longest}x`] }),
      "invalid_redirect_uri",
    );

    expect((await register({ redirect_uris: [longest] })).status).toBe(201);
  });

  it("refuses a key address also for a client that signs its own assertions", async () => {
    await expectRefused(
      await register({
        token_endpoint_auth_method: "private_key_jwt",
        jwks_uri: "https://client.example/jwks",
      }),
      "invalid_client_metadata",
    );
  });

  it.each([[null], [[]], ["text"], [1]])(
    "answers 400, not 500, for the body %j",
    async (body) => {
      await expectRefused(
        await send("/oauth2/register", { method: "POST", body }),
        "invalid_client_metadata",
      );
    },
  );

  it("applies the same rules to a signed-in user", async () => {
    await resetDatabase();
    await createPasswordUser({
      email: ANNA,
      password: PASSWORD,
      factor: "none",
    });
    const browser = openAuthBrowser(auth.handler);
    await browser.post("/sign-in/email", { email: ANNA, password: PASSWORD });
    expect(await browser.signedInEmail()).toBe(ANNA);

    await expectRefused(
      await browser.post("/oauth2/register", {
        redirect_uris: ["https://client.example/cb"],
        backchannel_logout_uri: "https://client.example/logout",
      }),
      "invalid_client_metadata",
    );
    await expectRefused(
      await browser.post("/oauth2/register", {
        redirect_uris: ["cursor://anysphere.cursor-mcp/cb"],
      }),
      "invalid_redirect_uri",
    );
  });
});

describe("a client on the user's computer", () => {
  it.each([
    ["http://localhost:3118/callback", "http://localhost:49152/callback"],
    ["http://127.0.0.1:5555/cb", "http://127.0.0.1:49152/cb"],
    ["http://[::1]:5555/cb", "http://[::1]:49152/cb"],
  ])(
    "registered with %s is native and may come back on %s",
    async (registered, requested) => {
      const response = await register({ redirect_uris: [registered] });
      const { client_id: clientId } = (await response.json()) as {
        client_id: string;
      };

      expect(await rowsOf("oauthClient")).toEqual([
        expect.objectContaining({ applicationType: "native" }),
      ]);
      const address = await nextAddress(
        await send(authorizePath(clientId, requested)),
      );
      expect(address?.pathname).toBe("/sign-in");
      expect(address?.searchParams.has("error")).toBe(false);
      expect(address?.searchParams.get("redirect_uri")).toBe(requested);
    },
  );

  it.each([
    ["http://localhost:3118/other", "invalid_redirect"],
    ["http://127.0.0.1:3118/callback", "invalid_redirect"],
    ["http://localhost.evil.example:3118/callback", "invalid_request"],
    ["https://localhost:3118/callback", "invalid_redirect"],
  ])("may not come back on %s", async (requested, error) => {
    const response = await register({
      redirect_uris: ["http://localhost:3118/callback"],
    });
    const { client_id: clientId } = (await response.json()) as {
      client_id: string;
    };

    const address = await nextAddress(
      await send(authorizePath(clientId, requested)),
    );

    await expectConnectionRefused(address, clientId, error);
  });
});

describe("the Cursor app", () => {
  it.each([
    ["without application_type", {}],
    ["with application_type native", { application_type: "native" }],
  ])("is stored as native %s", async (_label, metadata) => {
    const response = await register({
      client_name: "Cursor",
      redirect_uris: [CURSOR_CALLBACK],
      ...metadata,
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      redirect_uris: ["cursor://anysphere.cursor-mcp/oauth/callback"],
      application_type: "native",
    });
    expect(await rowsOf("oauthClient")).toEqual([
      expect.objectContaining({
        redirectUris: ["cursor://anysphere.cursor-mcp/oauth/callback"],
        applicationType: "native",
      }),
    ]);
  });

  it("may not call itself a web client", async () => {
    await expectRefused(
      await register({
        application_type: "web",
        redirect_uris: [CURSOR_CALLBACK],
      }),
      "invalid_redirect_uri",
    );
  });

  it("is native with an https and a loopback address, and only the loopback may change its port", async () => {
    const response = await register({
      redirect_uris: [
        CURSOR_CALLBACK,
        REDIRECT_URI,
        "http://localhost:8787/callback",
      ],
    });
    const { client_id: clientId } = (await response.json()) as {
      client_id: string;
    };

    expect(await rowsOf("oauthClient")).toEqual([
      expect.objectContaining({ applicationType: "native" }),
    ]);
    const loopback = await nextAddress(
      await send(authorizePath(clientId, "http://localhost:49152/callback")),
    );
    expect(loopback?.pathname).toBe("/sign-in");
    expect(loopback?.searchParams.has("error")).toBe(false);
    for (const other of [
      "https://client.example:8443/cb",
      "cursor://anysphere.cursor-mcp:8443/oauth/callback",
    ]) {
      startLogs();
      const address = await nextAddress(
        await send(authorizePath(clientId, other)),
      );
      await expectConnectionRefused(address, clientId, "invalid_redirect");
    }
  });
});

describe("a client on a server", () => {
  it("is stored as web and may not come back on another port", async () => {
    const response = await register({ redirect_uris: [REDIRECT_URI] });
    const { client_id: clientId } = (await response.json()) as {
      client_id: string;
    };

    expect(await rowsOf("oauthClient")).toEqual([
      expect.objectContaining({ applicationType: "web" }),
    ]);
    const address = await nextAddress(
      await send(authorizePath(clientId, "https://client.example:8443/cb")),
    );
    await expectConnectionRefused(address, clientId, "invalid_redirect");
  });
});
