import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  ACCEPTED_REDIRECTS,
  CURSOR_CALLBACK,
  FIELDS_THE_SERVER_WOULD_CALL,
  REFUSED_REDIRECTS,
} from "./registration-cases-fixture";

const GOOD = "https://client.example/cb";
const HTTPS_WITHOUT_A_USER = /^https:\/\/[^/?#@\\\s]+(?:[/?][^#\\\s]*)?$/i;
const HTTP_ON_A_LOOPBACK =
  /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?][^#\\\s]*)?$/i;

async function refusalOf(body: unknown): Promise<unknown> {
  const { validateRegistration } =
    await import("@/features/mcp/services/registration-rules");
  return validateRegistration(body);
}

const refusal = (error: string) => ({
  error,
  error_description: expect.stringMatching(/\S/),
});

const INVALID_REDIRECT = refusal("invalid_redirect_uri");
const INVALID_METADATA = refusal("invalid_client_metadata");

describe("the redirect addresses a client may register", () => {
  it.each(ACCEPTED_REDIRECTS)("accepts %j", async (uri) => {
    expect(await refusalOf({ redirect_uris: [uri] })).toBeNull();
  });

  it.each(REFUSED_REDIRECTS)("refuses %s: %j", async (_label, uri) => {
    expect(await refusalOf({ redirect_uris: [uri] })).toEqual(INVALID_REDIRECT);
  });

  it.each([
    ["first", ["http://client.example/cb", GOOD]],
    ["in the middle", [GOOD, "http://client.example/cb", GOOD]],
    ["last", [GOOD, "http://127.0.0.1:5555/cb", "http://client.example/cb"]],
    ["after the Cursor address", [CURSOR_CALLBACK, "http://client.example/cb"]],
    [
      "another Cursor address",
      [CURSOR_CALLBACK, "cursor://evil.cursor-mcp/oauth/callback"],
    ],
  ])("refuses all of them when the bad one is %s", async (_label, uris) => {
    expect(await refusalOf({ redirect_uris: uris })).toEqual(INVALID_REDIRECT);
  });

  it.each([
    ["after an https address", [GOOD, CURSOR_CALLBACK]],
    ["before an https address", [CURSOR_CALLBACK, GOOD]],
    ["next to a loopback", [CURSOR_CALLBACK, "http://localhost:8787/callback"]],
    ["next to both", [GOOD, "http://127.0.0.1:5555/cb", CURSOR_CALLBACK]],
  ])("accepts the Cursor address %s", async (_label, uris) => {
    expect(await refusalOf({ redirect_uris: uris })).toBeNull();
  });

  it("counts the Cursor address as one of the five", async () => {
    const four = [
      "https://client.example/1",
      "https://client.example/2",
      "https://client.example/3",
      "https://client.example/4",
    ];

    expect(
      await refusalOf({ redirect_uris: [...four, CURSOR_CALLBACK] }),
    ).toBeNull();
    expect(
      await refusalOf({
        redirect_uris: [...four, "https://client.example/5", CURSOR_CALLBACK],
      }),
    ).toEqual(INVALID_REDIRECT);
  });

  it.each([
    "https",
    "http on localhost, 127.0.0.1 or [::1]",
    "cursor://anysphere.cursor-mcp/oauth/callback",
  ])("names %s as an allowed form when it refuses", async (form) => {
    expect(
      await refusalOf({ redirect_uris: ["http://client.example/cb"] }),
    ).toEqual({
      error: "invalid_redirect_uri",
      error_description: expect.stringContaining(form),
    });
  });

  it("accepts five and refuses six", async () => {
    const five = [
      "https://client.example/1",
      "https://client.example/2",
      "https://client.example/3",
      "https://client.example/4",
      "https://client.example/5",
    ];

    expect(await refusalOf({ redirect_uris: five })).toBeNull();
    expect(
      await refusalOf({
        redirect_uris: [...five, "https://client.example/6"],
      }),
    ).toEqual(INVALID_REDIRECT);
  });

  it.each([
    ["missing", {}],
    [
      "missing for a client that only refreshes",
      { grant_types: ["refresh_token"] },
    ],
    ["null", { redirect_uris: null }],
    ["an empty list", { redirect_uris: [] }],
    ["a text", { redirect_uris: GOOD }],
    ["an object", { redirect_uris: { 0: GOOD, length: 1 } }],
    ["a list with a number", { redirect_uris: [GOOD, 1] }],
    ["a list with null", { redirect_uris: [null] }],
    ["a list in a list", { redirect_uris: [[GOOD]] }],
    [
      "a list with the Cursor address in a list",
      { redirect_uris: [[CURSOR_CALLBACK]] },
    ],
    ["the Cursor address as a text", { redirect_uris: CURSOR_CALLBACK }],
  ])("refuses redirect addresses that are %s", async (_label, body) => {
    expect(await refusalOf(body)).toEqual(INVALID_REDIRECT);
  });
});

describe("the name of a client", () => {
  it("may have 100 characters and not 101", async () => {
    expect(
      await refusalOf({ redirect_uris: [GOOD], client_name: "x".repeat(100) }),
    ).toBeNull();
    expect(
      await refusalOf({ redirect_uris: [GOOD], client_name: "x".repeat(101) }),
    ).toEqual(INVALID_METADATA);
  });

  it.each([[1], [null], [["Claude"]], [{ length: 1 }]])(
    "is refused when it is %j instead of a text",
    async (name) => {
      expect(
        await refusalOf({ redirect_uris: [GOOD], client_name: name }),
      ).toEqual(INVALID_METADATA);
    },
  );
});

describe("the fields a client may not send", () => {
  it.each([[true], [false], ["true"], [null], [0]])(
    "refuses skip_consent %j",
    async (value) => {
      expect(
        await refusalOf({ redirect_uris: [GOOD], skip_consent: value }),
      ).toEqual(INVALID_METADATA);
    },
  );

  it.each(FIELDS_THE_SERVER_WOULD_CALL)(
    "refuses %s with %j, an address the server would call",
    async (field, value) => {
      expect(
        await refusalOf({ redirect_uris: [GOOD], [field]: value }),
      ).toEqual(INVALID_METADATA);
    },
  );
});

describe("the addresses a client sends about itself", () => {
  const FIELDS = ["client_uri", "logo_uri", "tos_uri", "policy_uri"] as const;

  it.each(FIELDS)("accepts an https address as %s", async (field) => {
    expect(
      await refusalOf({
        redirect_uris: [GOOD],
        [field]: "https://claude.ai/about?lang=en",
      }),
    ).toBeNull();
  });

  describe.each(FIELDS)("%s", (field) => {
    it.each([
      ["a script", "javascript:alert(1)"],
      ["a data address", "data:text/html,x"],
      ["http", "http://client.example"],
      ["http on a loopback", "http://localhost:3118/logo.png"],
      ["an address without a scheme", "//client.example/logo.png"],
      ["a path", "/logo.png"],
      ["an empty text", ""],
      ["https without a host", "https://"],
      ["https without slashes", "https:client.example"],
      ["the Cursor address", CURSOR_CALLBACK],
      ["a user name", "https://claude.ai" + "@" + "evil.example/"],
      ["a new line", "https://client.example/a\nb"],
      ["a direction change", "https://client.example/\u202egnp.exe"],
      ["null", null],
      ["a number", 1],
      ["a list", ["https://client.example"]],
    ])("is refused as %s", async (_label, value) => {
      expect(
        await refusalOf({ redirect_uris: [GOOD], [field]: value }),
      ).toEqual(INVALID_METADATA);
    });
  });
});

describe("the size of a registration", () => {
  const withContact = (contact: string) => ({
    redirect_uris: [GOOD],
    contacts: [contact],
  });

  it("may be 16384 bytes of JSON and not 16385", async () => {
    const accepted = withContact("x".repeat(16321));
    const refused = withContact("x".repeat(16322));
    expect(JSON.stringify(accepted)).toHaveLength(16384);

    expect(await refusalOf(accepted)).toBeNull();
    expect(await refusalOf(refused)).toEqual(INVALID_METADATA);
  });

  it("is counted in bytes, not in characters", async () => {
    expect(await refusalOf(withContact("ż".repeat(8160)))).toBeNull();
    expect(await refusalOf(withContact("ż".repeat(8161)))).toEqual(
      INVALID_METADATA,
    );
  });

  it("counts a redirect address up to 2048 characters", async () => {
    const accepted = `https://client.example/${"x".repeat(2025)}`;
    expect(accepted).toHaveLength(2048);

    expect(await refusalOf({ redirect_uris: [accepted] })).toBeNull();
    expect(await refusalOf({ redirect_uris: [`${accepted}x`] })).toEqual(
      INVALID_REDIRECT,
    );
  });
});

describe("a registration of a known client", () => {
  it("is accepted with the addresses that are only shown or stored", async () => {
    expect(
      await refusalOf({
        client_name: "Claude Code",
        client_uri: "https://claude.ai",
        logo_uri: "https://claude.ai/logo.png",
        tos_uri: "https://claude.ai/terms",
        policy_uri: "https://claude.ai/privacy",
        contacts: ["support@client.example"],
        software_id: "claude-code",
        software_version: "2.1.0",
        redirect_uris: ["http://localhost:3118/callback"],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        scope: "mcp:read offline_access",
      }),
    ).toBeNull();
  });
});

describe("a body that is not a registration", () => {
  it.each([[undefined], [null], ["text"], [1], [true], [[]], [[GOOD]]])(
    "refuses %j",
    async (body) => {
      expect(await refusalOf(body)).toEqual(INVALID_METADATA);
    },
  );
});

const mostly = (usual: string, ...unusual: string[]) =>
  fc.oneof(
    { weight: 4, arbitrary: fc.constant(usual) },
    { weight: 1, arbitrary: fc.constantFrom(...unusual) },
  );

const hosts = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.constantFrom(
      "localhost",
      "LOCALHOST",
      "127.0.0.1",
      "[::1]",
      "127.0.0.2",
      "127.1",
      "localhost.",
      "client.example",
      "localhost.evil.example",
      "127.0.0.1.evil.example",
      "[::ffff:127.0.0.1]",
      "ｌocalhost",
      "anysphere.cursor-mcp",
    ),
  },
  { weight: 1, arbitrary: fc.domain() },
  { weight: 1, arbitrary: fc.ipV4() },
  { weight: 1, arbitrary: fc.ipV6().map((address) => `[${address}]`) },
);

const addresses = fc
  .tuple(
    mostly("http", "https", "HTTP", "ftp", "javascript", "cursor"),
    mostly("://", ":", ":/", ":///", ":\\\\"),
    mostly("", "user@", "@", "localhost@", "localhost\\@"),
    hosts,
    mostly("", ":5555", ":", "\t", " "),
    mostly("/cb", "", "?a=1", "#", "/cb#x", "\\cb", "/c\nb", "/oauth/callback"),
  )
  .map((parts) => parts.join(""));

describe("whatever address a client sends", () => {
  test.prop(
    [fc.oneof({ weight: 8, arbitrary: addresses }, fc.webUrl(), fc.string())],
    { numRuns: 2000 },
  )(
    "an accepted one is https, http on one of the three loopback hosts, or the Cursor address",
    async (uri) => {
      const accepted = (await refusalOf({ redirect_uris: [uri] })) === null;

      expect(
        !accepted ||
          uri === "cursor://anysphere.cursor-mcp/oauth/callback" ||
          HTTPS_WITHOUT_A_USER.test(uri) ||
          HTTP_ON_A_LOOPBACK.test(uri),
      ).toBe(true);
    },
  );

  test.prop([
    fc.constantFrom("localhost", "127.0.0.1", "[::1]"),
    fc.integer({ min: 1, max: 65535 }),
    fc.stringMatching(/^[a-z0-9/_-]{0,30}$/),
  ])(
    "a loopback is accepted with every port and path",
    async (host, port, path) => {
      expect(
        await refusalOf({ redirect_uris: [`http://${host}:${port}/${path}`] }),
      ).toBeNull();
    },
  );

  test.prop(
    [
      fc.constantFrom("replace", "insert", "remove"),
      fc.nat({ max: CURSOR_CALLBACK.length }),
      fc.oneof(
        fc.string({ minLength: 1, maxLength: 1 }),
        fc.string({ unit: "binary", minLength: 1, maxLength: 1 }),
      ),
    ],
    { numRuns: 2000 },
  )(
    "the Cursor address with one character changed is refused",
    async (change, position, character) => {
      const written = change === "remove" ? "" : character;
      const kept = change === "insert" ? position : position + 1;
      const changed = `${CURSOR_CALLBACK.slice(0, position)}${written}${CURSOR_CALLBACK.slice(kept)}`;
      fc.pre(changed !== CURSOR_CALLBACK);

      expect(await refusalOf({ redirect_uris: [changed] })).toEqual(
        INVALID_REDIRECT,
      );
    },
  );

  test.prop([fc.anything()])(
    "a body of any shape gets an answer, not an exception",
    async (body) => {
      const answer = await refusalOf(body);

      expect(
        [null, "invalid_redirect_uri", "invalid_client_metadata"].includes(
          (answer as { error: string } | null)?.error ?? null,
        ),
      ).toBe(true);
    },
  );
});
