import { describe, it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  runScenario,
  type HttpRequest,
  type HttpResponse,
  type ScenarioOptions,
} from "../scenario.ts";

const SIGN_IN = "POST /api/auth/sign-in/email";
const INVITE = "POST /api/auth/organization/invite-member";
const MESSAGES = "GET /api/v1/messages";
const UPLOAD = "POST /api/uploads";
const DOWNLOAD = "GET /api/uploads/upload-1";

function respond(
  status: number,
  body: string,
  headers: Record<string, string[]> = {},
): HttpResponse {
  return { status, headers, body: new TextEncoder().encode(body) };
}

function mailTo(address: string): HttpResponse {
  return respond(
    200,
    JSON.stringify({ messages: [{ To: [{ Address: address }] }] }),
  );
}

type Routes = Record<string, HttpResponse[]>;

function workingRoutes(): Routes {
  return {
    [SIGN_IN]: [
      respond(200, "{}", {
        "set-cookie": [
          "__Secure-better-auth.session_token=token.signature%3D; Max-Age=604800; Path=/; HttpOnly; Secure; SameSite=Lax",
        ],
      }),
    ],
    [INVITE]: [respond(200, "{}")],
    [MESSAGES]: [mailTo("egress-member@example.com")],
    [UPLOAD]: [respond(201, '{"id":"upload-1"}')],
    [DOWNLOAD]: [respond(200, "png", { "content-type": ["image/png"] })],
  };
}

type Harness = {
  options: ScenarioOptions;
  requests: HttpRequest[];
  paths: () => string[];
};

function harness(
  routes: Routes = {},
  overrides: Partial<ScenarioOptions> = {},
): Harness {
  const requests: HttpRequest[] = [];
  const responses = { ...workingRoutes(), ...routes };
  const calls = new Map<string, number>();
  const pathOf = (request: HttpRequest) =>
    `${request.method} ${new URL(request.url).pathname}`;
  const options: ScenarioOptions = {
    appUrl: "http://app:3000",
    publicUrl: "https://app.example.com",
    relayUrl: "http://relay:8025",
    email: "admin@example.com",
    password: "secret-password",
    log: () => {},
    http: async (request) => {
      requests.push(request);
      if (requests.length > 200) {
        throw new Error("runaway: the scenario never stopped polling");
      }
      const key = pathOf(request);
      const queue = responses[key];
      if (!queue) {
        throw new Error(`unexpected request ${request.method} ${request.url}`);
      }
      const call = calls.get(key) ?? 0;
      calls.set(key, call + 1);
      return queue[Math.min(call, queue.length - 1)];
    },
    ...overrides,
  };
  return { options, requests, paths: () => requests.map(pathOf) };
}

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

async function runOnFakeClock(
  context: TestContext,
  options: ScenarioOptions,
): Promise<{ error: Error | undefined; elapsed: number }> {
  context.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  let settled = false;
  let error: Error | undefined;
  const run = runScenario(options)
    .catch((reason: Error) => {
      error = reason;
    })
    .finally(() => {
      settled = true;
    });
  await nextTurn();
  for (let second = 0; second < 300 && !settled; second += 1) {
    context.mock.timers.tick(1000);
    await nextTurn();
  }
  assert.ok(settled, "the scenario did not settle within 300 s");
  await run;
  return { error, elapsed: Date.now() - 1_000_000 };
}

describe("runScenario behind an https address", () => {
  it("sends every request to the container and the relay, in order", async () => {
    const { options, requests } = harness();
    await runScenario(options);
    assert.deepStrictEqual(
      requests.map((request) => `${request.method} ${request.url}`),
      [
        "POST http://app:3000/api/auth/sign-in/email",
        "POST http://app:3000/api/auth/organization/invite-member",
        "GET http://relay:8025/api/v1/messages",
        "POST http://app:3000/api/uploads",
        "GET http://app:3000/api/uploads/upload-1",
      ],
    );
  });

  it("names the public address as the origin of the sign-in", async () => {
    const { options, requests } = harness();
    await runScenario(options);
    assert.equal(requests[0].headers?.origin, "https://app.example.com");
  });

  it("names the public address as the origin of the invitation", async () => {
    const { options, requests } = harness();
    await runScenario(options);
    assert.equal(requests[1].headers?.origin, "https://app.example.com");
  });

  it("names the public address as the origin of the upload", async () => {
    const { options, requests } = harness();
    await runScenario(options);
    assert.equal(requests[3].headers?.origin, "https://app.example.com");
  });

  it("never sends another origin than the public address", async () => {
    const { options, requests } = harness();
    await runScenario(options);
    const origins = requests.flatMap((request) =>
      Object.entries(request.headers ?? {})
        .filter(([name]) => name.toLowerCase() === "origin")
        .map(([, value]) => value),
    );
    assert.deepStrictEqual([...new Set(origins)], ["https://app.example.com"]);
  });

  it("takes both addresses from the options", async () => {
    const { options, requests } = harness(
      {},
      {
        appUrl: "http://web:8080",
        publicUrl: "https://panel.example.org:8443",
      },
    );
    await runScenario(options);
    assert.deepStrictEqual(
      requests.map((request) => new URL(request.url).host),
      ["web:8080", "web:8080", "relay:8025", "web:8080", "web:8080"],
    );
    assert.deepStrictEqual(
      [0, 1, 3].map((index) => requests[index].headers?.origin),
      [
        "https://panel.example.org:8443",
        "https://panel.example.org:8443",
        "https://panel.example.org:8443",
      ],
    );
  });

  it("sends the secure session cookie back to the app and not to the relay", async () => {
    const { options, requests } = harness();
    await runScenario(options);
    assert.deepStrictEqual(
      requests.map((request) => request.headers?.cookie),
      [
        undefined,
        "__Secure-better-auth.session_token=token.signature%3D",
        undefined,
        "__Secure-better-auth.session_token=token.signature%3D",
        "__Secure-better-auth.session_token=token.signature%3D",
      ],
    );
  });

  it("sends back every cookie the sign-in sets", async () => {
    const { options, requests } = harness({
      [SIGN_IN]: [
        respond(200, "{}", {
          "set-cookie": [
            "__Secure-better-auth.session_token=abc; Path=/; Secure",
            "__Secure-better-auth.session_data=def; Path=/; Secure",
          ],
        }),
      ],
    });
    await runScenario(options);
    assert.equal(
      requests[1].headers?.cookie,
      "__Secure-better-auth.session_token=abc; __Secure-better-auth.session_data=def",
    );
  });
});

describe("runScenario requests", () => {
  it("signs in with the admin credentials", async () => {
    const { options, requests } = harness();
    await runScenario(options);
    assert.deepStrictEqual(requests[0].json, {
      email: "admin@example.com",
      password: "secret-password",
    });
  });

  it("invites the member the relay is checked for", async () => {
    const { options, requests } = harness();
    await runScenario(options);
    assert.deepStrictEqual(requests[1].json, {
      email: "egress-member@example.com",
      role: "member",
    });
  });

  it("uploads a png as an editor image", async () => {
    const { options, requests } = harness();
    await runScenario(options);
    const file = requests[3].file;
    assert.equal(file?.field, "file");
    assert.equal(file?.type, "image/png");
    assert.deepStrictEqual(file?.fields, { purpose: "editor-image" });
    assert.deepStrictEqual(
      [...(file?.bytes ?? []).slice(0, 8)],
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    );
  });
});

describe("runScenario waiting for the invitation", () => {
  it("polls the relay every 2 s until the mail to the invitee arrives", async (context) => {
    const { options, paths } = harness({
      [MESSAGES]: [
        respond(200, '{"messages":[]}'),
        mailTo("someone-else@example.com"),
        mailTo("egress-member@example.com"),
      ],
    });
    const { error, elapsed } = await runOnFakeClock(context, options);
    assert.equal(error, undefined);
    assert.equal(elapsed, 4000);
    assert.deepStrictEqual(paths(), [
      "POST /api/auth/sign-in/email",
      "POST /api/auth/organization/invite-member",
      "GET /api/v1/messages",
      "GET /api/v1/messages",
      "GET /api/v1/messages",
      "POST /api/uploads",
      "GET /api/uploads/upload-1",
    ]);
  });

  it("gives up after about 60 s and uploads nothing when only another address got mail", async (context) => {
    const { options, paths } = harness({
      [MESSAGES]: [mailTo("someone-else@example.com")],
    });
    const { error, elapsed } = await runOnFakeClock(context, options);
    assert.match(
      error?.message ?? "",
      /without a mail to egress-member@example\.com within 60 s/,
    );
    assert.ok(elapsed >= 58_000 && elapsed <= 64_000, String(elapsed));
    assert.equal(paths().includes("POST /api/uploads"), false);
  });

  it("does not accept a mail listed by a failing relay", async (context) => {
    const { options } = harness({
      [MESSAGES]: [{ ...mailTo("egress-member@example.com"), status: 500 }],
    });
    const { error } = await runOnFakeClock(context, options);
    assert.match(error?.message ?? "", /relay returned 500/);
  });
});

describe("runScenario failures", () => {
  it("stops when the app refuses the sign-in", async () => {
    const { options, paths } = harness({
      [SIGN_IN]: [respond(403, "Invalid origin")],
    });
    await assert.rejects(runScenario(options), {
      message: "sign-in returned 403 (expected 200): Invalid origin",
    });
    assert.deepStrictEqual(paths(), ["POST /api/auth/sign-in/email"]);
  });

  it("stops when the sign-in sets no cookie", async () => {
    const { options, paths } = harness({ [SIGN_IN]: [respond(200, "{}")] });
    await assert.rejects(runScenario(options), /without a session cookie/);
    assert.deepStrictEqual(paths(), ["POST /api/auth/sign-in/email"]);
  });

  it("stops when the app refuses the invitation", async () => {
    const { options, paths } = harness({
      [INVITE]: [respond(403, "Invalid origin")],
    });
    await assert.rejects(runScenario(options), {
      message: "invite returned 403 (expected 200): Invalid origin",
    });
    assert.deepStrictEqual(paths(), [
      "POST /api/auth/sign-in/email",
      "POST /api/auth/organization/invite-member",
    ]);
  });

  it("stops when the upload is refused", async () => {
    const { options, paths } = harness({ [UPLOAD]: [respond(403, "no")] });
    await assert.rejects(runScenario(options), {
      message: "upload returned 403 (expected 201): no",
    });
    assert.equal(paths().length, 4);
  });

  it("stops when the upload returns no id", async () => {
    const { options, paths } = harness({ [UPLOAD]: [respond(201, "{}")] });
    await assert.rejects(runScenario(options), /without an id/);
    assert.equal(paths().length, 4);
  });

  it("fails when the uploaded file cannot be downloaded", async () => {
    const { options } = harness({ [DOWNLOAD]: [respond(404, "missing")] });
    await assert.rejects(runScenario(options), {
      message: "download returned 404 (expected 200): missing",
    });
  });

  it("fails when the download is a page and not an image", async () => {
    const { options } = harness({
      [DOWNLOAD]: [respond(200, "<html>", { "content-type": ["text/html"] })],
    });
    await assert.rejects(runScenario(options), /instead of an image/);
  });

  it("passes on a network failure", async () => {
    const { options } = harness(
      {},
      {
        http: async () => {
          throw new Error("connection refused");
        },
      },
    );
    await assert.rejects(runScenario(options), {
      message: "connection refused",
    });
  });
});
