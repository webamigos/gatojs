import { inspect } from "node:util";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  return {
    default: {
      security: { requestTenantGuard: "error" },
      modules: optionalModulesOff("jobs", "webhooks"),
    },
  };
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  addressFor,
  ANNA,
  BASIA,
  queryOf,
  seedWorld,
  signedIn,
  visitorWithoutSession,
  type Visitor,
  type World,
} from "./consent-world-fixture";
import {
  authorizePath,
  nextAddress,
  ORIGIN,
  registeredClientId,
  storeConsent,
} from "./oauth-flow-fixture";
import { refusalLines } from "./refusal-log-fixture";

const CALLBACK = "https://client.example/callback";
const LOOPBACK_CALLBACK = "http://127.0.0.1:8976/callback";
const LOOPBACK_ON_ANOTHER_PORT = "http://127.0.0.1:9123/callback";
const CURSOR_CALLBACK = "cursor://anysphere.cursor-mcp/oauth/callback";
const CODE = /^[a-zA-Z0-9]{32}$/;

type Changes = Record<string, string | null>;

const UNKNOWN_SCOPE: Changes = { scope: "mcp:everything" };
const PROMPT_NONE: Changes = { prompt: "none" };

const REFUSED_REQUESTS: [string, Changes][] = [
  ["an unknown scope", UNKNOWN_SCOPE],
  ["prompt=none", PROMPT_NONE],
  ["no code challenge", { code_challenge: null, code_challenge_method: null }],
  ["a plain code challenge", { code_challenge_method: "plain" }],
  ["another resource", { resource: "https://other.example/api/mcp" }],
  ["no response type", { response_type: null }],
  [
    "an answer asked for in the fragment",
    { response_type: "token", response_mode: "fragment" },
  ],
  ["a request object", { request: "e30.e30." }],
  ["an unknown prompt", { prompt: "surprise" }],
];

let world: World;
let clientId: string;
let basia: Visitor;
let logs: LogCapture | undefined;

function requestPath(
  client: string,
  changes: Changes = {},
  redirectUri: string = CALLBACK,
): string {
  const [path, parameters = ""] = authorizePath(client, redirectUri).split("?");
  const query = new URLSearchParams(parameters);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) {
      query.delete(name);
    } else {
      query.set(name, value);
    }
  }
  return `${path}?${query.toString()}`;
}

function clientWith(redirectUri: string): Promise<string> {
  return registeredClientId({ redirect_uris: [redirectUri] });
}

function consentOfBasia(client: string): Promise<void> {
  return storeConsent({
    clientId: client,
    userId: world.basiaId,
    organizationId: world.alfaId,
  });
}

function authorizeWithAForm(
  headers: Headers,
  query: string,
  form: string,
): Promise<Response> {
  headers.set("content-type", "application/x-www-form-urlencoded");
  headers.set("origin", ORIGIN);
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/oauth2/authorize?${query}`, {
      method: "POST",
      headers,
      body: form,
    }),
  );
}

function expectErrorPage(address: URL | null): void {
  expect(address?.origin).toBe("http://localhost:3000");
  expect(address?.pathname).toBe("/oauth/error");
  const text = decodeURIComponent(address?.href ?? "");
  expect(text).not.toContain("client.example");
  expect(text).not.toContain("127.0.0.1");
  expect(text).not.toContain("cursor:");
}

async function expectStaysInTheApp(response: Response): Promise<void> {
  expect(response.status).toBe(302);
  expectErrorPage(await nextAddress(response));
}

async function expectAnswerToTheClient(
  response: Response,
  answer: Record<string, unknown>,
): Promise<void> {
  expect(response.status).toBe(302);
  const address = await nextAddress(response);
  expect(`${address?.origin}${address?.pathname}`).toBe(CALLBACK);
  expect(Object.fromEntries(address?.searchParams ?? [])).toMatchObject({
    state: "state-1",
    ...answer,
  });
}

beforeEach(async () => {
  world = await seedWorld();
  clientId = await clientWith(CALLBACK);
  basia = await signedIn(BASIA);
  logs = captureLogs();
});

afterEach(() => {
  logs?.restore();
  logs = undefined;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a refused request for an app the person never allowed", () => {
  it.each(REFUSED_REQUESTS)(
    "stays in the app without a session: %s",
    async (_name, changes) => {
      const { browser } = visitorWithoutSession();

      await expectStaysInTheApp(
        await browser.get(requestPath(clientId, changes)),
      );
    },
  );

  it.each(REFUSED_REQUESTS)(
    "stays in the app with a session: %s",
    async (_name, changes) => {
      await expectStaysInTheApp(
        await basia.browser.get(requestPath(clientId, changes)),
      );
    },
  );

  it.each([
    ["an unknown scope", UNKNOWN_SCOPE],
    ["prompt=none", PROMPT_NONE],
  ])(
    "stays in the app when only another person allowed it: %s",
    async (_name, changes) => {
      await storeConsent({
        clientId,
        userId: world.annaId,
        organizationId: world.alfaId,
      });

      await expectStaysInTheApp(
        await basia.browser.get(requestPath(clientId, changes)),
      );
      await expectStaysInTheApp(
        await visitorWithoutSession().browser.get(
          requestPath(clientId, changes),
        ),
      );
    },
  );

  it("stays in the app when the person allowed only another app", async () => {
    await consentOfBasia(await clientWith(CALLBACK));

    await expectStaysInTheApp(
      await basia.browser.get(requestPath(clientId, UNKNOWN_SCOPE)),
    );
  });

  it("stays in the app when the registered address already has a code", async () => {
    const callback = `${CALLBACK}?code=1`;
    const client = await clientWith(callback);

    await expectStaysInTheApp(
      await basia.browser.get(requestPath(client, UNKNOWN_SCOPE, callback)),
    );
  });

  it("stays in the app when the address of the form names an app the person allowed", async () => {
    const allowed = await clientWith(CALLBACK);
    await consentOfBasia(allowed);
    const [, form = ""] = requestPath(clientId, UNKNOWN_SCOPE).split("?");

    await expectStaysInTheApp(
      await authorizeWithAForm(
        await basia.requestHeaders(),
        `client_id=${allowed}`,
        form,
      ),
    );
  });

  it.each([
    ["an app on this computer", LOOPBACK_CALLBACK, LOOPBACK_ON_ANOTHER_PORT],
    ["the Cursor app", CURSOR_CALLBACK, CURSOR_CALLBACK],
  ])("stays in the app for %s", async (_name, registered, requested) => {
    const client = await clientWith(registered);

    for (const { browser } of [visitorWithoutSession(), basia]) {
      for (const changes of [UNKNOWN_SCOPE, PROMPT_NONE]) {
        await expectStaysInTheApp(
          await browser.get(requestPath(client, changes, requested)),
        );
      }
    }
  });

  it.each<[string, Record<string, string>]>([
    ["asks for JSON", { accept: "application/json" }],
    ["is a fetch of a page", { "sec-fetch-mode": "cors" }],
  ])("names a page of the app to a caller that %s", async (_name, headers) => {
    for (const { browser } of [visitorWithoutSession(), basia]) {
      for (const changes of [UNKNOWN_SCOPE, PROMPT_NONE]) {
        const response = await browser.get(
          requestPath(clientId, changes),
          headers,
        );

        expect(response.status).toBe(200);
        expect(response.headers.has("location")).toBe(false);
        const answer = (await response.json()) as {
          redirect: boolean;
          url: string;
        };
        expect(answer.redirect).toBe(true);
        expectErrorPage(new URL(answer.url, ORIGIN));
      }
    }
  });
});

describe("a refused request for an app the person allowed", () => {
  it("returns to the app with invalid_scope and the state", async () => {
    await consentOfBasia(clientId);

    await expectAnswerToTheClient(
      await basia.browser.get(requestPath(clientId, UNKNOWN_SCOPE)),
      { error: "invalid_scope" },
    );
  });

  it("returns to the app also when the consent is for another organization", async () => {
    await storeConsent({
      clientId,
      userId: world.annaId,
      organizationId: world.betaId,
    });
    const { browser } = await signedIn(ANNA);

    await expectAnswerToTheClient(
      await browser.get(requestPath(clientId, UNKNOWN_SCOPE)),
      { error: "invalid_scope" },
    );
    await expectAnswerToTheClient(
      await browser.get(requestPath(clientId, PROMPT_NONE)),
      { error: "interaction_required" },
    );
  });

  it("returns to an app on this computer, on the port of the request", async () => {
    const client = await clientWith(LOOPBACK_CALLBACK);
    await consentOfBasia(client);

    const address = await nextAddress(
      await basia.browser.get(
        requestPath(client, UNKNOWN_SCOPE, LOOPBACK_ON_ANOTHER_PORT),
      ),
    );

    expect(`${address?.origin}${address?.pathname}`).toBe(
      "http://127.0.0.1:9123/callback",
    );
    expect(address?.searchParams.get("error")).toBe("invalid_scope");
  });

  it("names the address of the app to a caller that asks for JSON", async () => {
    await consentOfBasia(clientId);

    const response = await basia.browser.get(
      requestPath(clientId, UNKNOWN_SCOPE),
      { accept: "application/json" },
    );

    expect(response.status).toBe(200);
    const { redirect, url } = (await response.json()) as {
      redirect: boolean;
      url: string;
    };
    expect(redirect).toBe(true);
    expect(url).toMatch(/^https:\/\/client\.example\/callback\?/);
    expect(new URL(url).searchParams.get("error")).toBe("invalid_scope");
  });
});

describe("the log of a refused connection", () => {
  it.each<[string, Changes, string]>([
    ["an unknown scope", UNKNOWN_SCOPE, "invalid_scope"],
    ["prompt=none", PROMPT_NONE, "login_required"],
    [
      "no code challenge",
      { code_challenge: null, code_challenge_method: null },
      "invalid_request",
    ],
    [
      "another resource",
      { resource: "https://other.example/api/mcp" },
      "invalid_target",
    ],
  ])(
    "has one warning with the client and the error code: %s",
    async (_name, changes, code) => {
      await expectStaysInTheApp(
        await visitorWithoutSession().browser.get(
          requestPath(clientId, changes),
        ),
      );

      const lines = refusalLines(logs);
      expect(lines.map(({ level }) => level)).toEqual(["warn"]);
      expect(lines[0]?.attributes.clientId).toBe(clientId);
      expect(Object.values(lines[0]?.attributes ?? {}).toSorted()).toEqual(
        [clientId, code].toSorted(),
      );
    },
  );

  it("has the same line for a caller that asks for JSON", async () => {
    await basia.browser.get(requestPath(clientId, UNKNOWN_SCOPE), {
      accept: "application/json",
    });

    const lines = refusalLines(logs);
    expect(lines.map(({ level }) => level)).toEqual(["warn"]);
    expect(Object.values(lines[0]?.attributes ?? {}).toSorted()).toEqual(
      [clientId, "invalid_scope"].toSorted(),
    );
  });

  it.each<[string, string, Changes, string]>([
    [
      "in the fragment",
      CALLBACK,
      { response_type: "token", response_mode: "fragment" },
      "unsupported_response_type",
    ],
    [
      "after the own error parameter of the address",
      `${CALLBACK}?error=own`,
      UNKNOWN_SCOPE,
      "invalid_scope",
    ],
    [
      "in the fragment of an address with an own error parameter",
      `${CALLBACK}?error=own`,
      { response_type: "token", response_mode: "fragment" },
      "unsupported_response_type",
    ],
  ])(
    "has the code of the library when it is %s",
    async (_name, callback, changes, errorCode) => {
      const client = await clientWith(callback);

      await expectStaysInTheApp(
        await visitorWithoutSession().browser.get(
          requestPath(client, changes, callback),
        ),
      );

      expect(refusalLines(logs).map(({ attributes }) => attributes)).toEqual([
        { clientId: client, errorCode },
      ]);
    },
  );

  it("has neither the address, the state nor the query of the request", async () => {
    await visitorWithoutSession().browser.get(
      requestPath(clientId, {
        scope: "mcp:secret-scope",
        state: "state-of-the-app",
        login_hint: "hint-of-the-app",
      }),
    );

    expect(refusalLines(logs)).toHaveLength(1);
    expect(inspect(logs?.records, { depth: 10 })).not.toMatch(
      /client\.example|secret-scope|state-of-the-app|hint-of-the-app|code_challenge|redirect_uri/,
    );
  });

  it("has no such line when nothing is refused", async () => {
    await addressFor(visitorWithoutSession(), clientId, CALLBACK);
    await addressFor(basia, clientId, CALLBACK);
    await consentOfBasia(clientId);
    await expectAnswerToTheClient(
      await basia.browser.get(requestPath(clientId)),
      { code: expect.stringMatching(CODE) },
    );

    expect(refusalLines(logs)).toEqual([]);
  });
});

describe("a request that is not refused", () => {
  it("goes to the sign-in page without a session", async () => {
    const address = await addressFor(
      visitorWithoutSession(),
      clientId,
      CALLBACK,
    );

    expect(address.origin).toBe("http://localhost:3000");
    expect(address.pathname).toBe("/sign-in");
  });

  it("goes to the pages of the connection without a consent", async () => {
    const anna = await signedIn(ANNA);

    expect((await addressFor(basia, clientId, CALLBACK)).pathname).toBe(
      "/oauth/consent",
    );
    expect((await addressFor(anna, clientId, CALLBACK)).pathname).toBe(
      "/oauth/organization",
    );
  });

  it.each<[string, Changes]>([
    ["", {}],
    [" and prompt=none", PROMPT_NONE],
  ])("gives a code with the own consent%s", async (_name, changes) => {
    await consentOfBasia(clientId);

    await expectAnswerToTheClient(
      await basia.browser.get(requestPath(clientId, changes)),
      { code: expect.stringMatching(CODE) },
    );
  });

  it("gives a code at a registered address that has an error of its own", async () => {
    const callback = `${CALLBACK}?error=1`;
    const client = await clientWith(callback);
    await consentOfBasia(client);

    await expectAnswerToTheClient(
      await basia.browser.get(requestPath(client, {}, callback)),
      { code: expect.stringMatching(CODE) },
    );
  });
});

describe("a request the library itself does not send to the client", () => {
  const UNTRUSTED: [string, Changes, () => Record<string, string>][] = [
    [
      "an unknown client",
      { client_id: "nobody" },
      () => ({ clientId: "nobody", errorCode: "invalid_client" }),
    ],
    [
      "no client",
      { client_id: null },
      () => ({ errorCode: "invalid_request" }),
    ],
    [
      "an address nobody registered",
      { redirect_uri: "https://x.example/cb" },
      () => ({ clientId, errorCode: "invalid_redirect" }),
    ],
    [
      "no address",
      { redirect_uri: null },
      () => ({ clientId, errorCode: "invalid_redirect" }),
    ],
    [
      "a choice of the account, which the app does not have",
      { prompt: "select_account" },
      () => ({ clientId, errorCode: "unsupported_prompt_select_account" }),
    ],
  ];

  it.each(UNTRUSTED)(
    "goes to the error page of the app with %s, with one warning",
    async (_name, changes, attributes) => {
      const response = await visitorWithoutSession().browser.get(
        requestPath(clientId, changes),
      );

      await expectStaysInTheApp(response);
      expect(response.headers.get("location")).not.toContain("x.example");
      expect(refusalLines(logs)).toEqual([
        { level: "warn", attributes: attributes() },
      ]);
    },
  );

  it.each([
    ["100 characters whole", `${"a".repeat(99)}b`, `${"a".repeat(99)}b`],
    ["101 characters cut to 100", `${"a".repeat(99)}bc`, `${"a".repeat(99)}b`],
  ])("is logged with a client of %s", async (_name, sent, logged) => {
    await expectStaysInTheApp(
      await visitorWithoutSession().browser.get(
        requestPath(clientId, { client_id: sent }),
      ),
    );

    expect(refusalLines(logs)).toEqual([
      {
        level: "warn",
        attributes: { clientId: logged, errorCode: "invalid_client" },
      },
    ]);
  });

  it.each(UNTRUSTED)(
    "goes there also for a person who allowed the app: %s",
    async (_name, changes) => {
      await consentOfBasia(clientId);

      await expectStaysInTheApp(
        await basia.browser.get(requestPath(clientId, changes)),
      );
      expect(refusalLines(logs)).toHaveLength(1);
    },
  );

  it.each(UNTRUSTED)(
    "names the error page to a caller that asks for JSON: %s",
    async (_name, changes) => {
      const response = await visitorWithoutSession().browser.get(
        requestPath(clientId, changes),
        { accept: "application/json" },
      );

      expect(response.status).toBe(200);
      expect(response.headers.has("location")).toBe(false);
      const answer = (await response.json()) as {
        redirect: boolean;
        url: string;
      };
      expect(answer.redirect).toBe(true);
      expectErrorPage(new URL(answer.url, ORIGIN));
      expect(refusalLines(logs)).toHaveLength(1);
    },
  );

  it("is not a request that only carries an error parameter of its own", async () => {
    const address = await nextAddress(
      await visitorWithoutSession().browser.get(
        requestPath(clientId, { error: "own" }),
      ),
    );

    expect(address?.pathname).toBe("/sign-in");
    expect(address?.searchParams.get("client_id")).toBe(clientId);
    expect(address?.searchParams.has("sig")).toBe(true);
    expect(refusalLines(logs)).toEqual([]);
  });
});

describe("Deny", () => {
  it.each([CALLBACK, LOOPBACK_CALLBACK])(
    "still returns to %s without a stored consent",
    async (callback) => {
      const client = await clientWith(callback);
      const consent = await addressFor(basia, client, callback);
      expect(consent.pathname).toBe("/oauth/consent");

      const response = await basia.browser.post("/oauth2/consent", {
        accept: false,
        oauth_query: queryOf(consent),
      });

      const address = await nextAddress(response);
      expect(`${address?.origin}${address?.pathname}`).toBe(callback);
      expect(address?.searchParams.get("error")).toBe("access_denied");
      expect(address?.searchParams.get("state")).toBe("state-1");
    },
  );
});
