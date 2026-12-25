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
vi.mock("next/headers", async () => {
  const { nextHeaders } = await import("./server-request-fixture");
  return nextHeaders;
});
vi.mock("@/i18n/routing", async () => {
  const { nextRouting } = await import("./routing-fixture");
  return nextRouting;
});
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import { prisma } from "@/shared/lib/prisma";
import {
  addGlobalUser,
  addressFor,
  allow,
  ANNA,
  BASIA,
  continued,
  impersonated,
  queryOf,
  removeMember,
  seedWorld,
  signedIn,
  visitorWithoutSession,
  type Visitor,
  type World,
} from "./consent-world-fixture";
import {
  clearOauthTables,
  registeredClientId,
  rowsOf,
  signedQueryFor,
} from "./oauth-flow-fixture";
import {
  openConsent,
  openPicker,
  pickerTitle,
  redirectFromConsent,
  redirectFromPicker,
} from "./page-fixture";
import { chooseWith } from "./server-request-fixture";

const CLAUDE_CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const NOW = new Date("2027-01-15T10:00:00.000Z");
const SECONDS_LATER_601 = new Date("2027-01-15T10:10:01.000Z");
const RIGHT_TO_LEFT = "\u202e";

const EXPIRED = {
  en: "This link has expired or is not valid. Start again from your AI app.",
  pl: "Ten link wygasł lub jest nieprawidłowy. Zacznij ponownie w swojej aplikacji AI.",
};
const IMPERSONATING = {
  en: "Connecting AI apps is not available while you act as another user.",
  pl: "Łączenie aplikacji AI jest niedostępne, gdy działasz jako inny użytkownik.",
};
const OWN_COMPUTER = {
  en: "This app runs on your computer. Connect only if you started it yourself.",
  pl: "Ta aplikacja działa na Twoim komputerze. Połącz ją tylko, jeśli to Ty ją uruchamiasz.",
};

let world: World;
let basia: Visitor;

async function registered(body: Record<string, unknown> = {}): Promise<string> {
  return registeredClientId({ redirect_uris: [CLAUDE_CALLBACK], ...body });
}

async function consentQuery(
  visitor: Visitor,
  clientId: string,
  redirectUri: string = CLAUDE_CALLBACK,
): Promise<string> {
  const address = await addressFor(visitor, clientId, redirectUri);
  expect(address.pathname).toBe("/oauth/consent");
  return queryOf(address);
}

async function pickerQuery(
  visitor: Visitor,
  clientId: string,
): Promise<string> {
  const address = await addressFor(visitor, clientId, CLAUDE_CALLBACK);
  expect(address.pathname).toBe("/oauth/organization");
  return queryOf(address);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  world = await seedWorld();
  basia = await signedIn(BASIA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the organization picker", () => {
  it.each([
    ["en", "Choose an organization"],
    ["pl", "Wybierz organizację"],
  ] as const)(
    "offers in %s the two organizations of the user and no third one",
    async (locale, title) => {
      const anna = await signedIn(ANNA);

      const page = await openPicker(
        anna,
        await pickerQuery(anna, await registered()),
        locale,
      );

      expect(page.text).toContain(title);
      expect(page.buttons).toEqual(["Alfa", "Beta"]);
      expect(page.html).not.toContain("Gamma");
      expect(page.html).not.toContain(world.gammaId);
    },
  );

  it("gets only the id and the name of an organization, and whether it may be picked", async () => {
    const { organizationOptionsOf } =
      await import("@/features/mcp/services/connect-organization");

    const options = await organizationOptionsOf(world.basiaId);

    expect(options).toEqual([
      { id: world.alfaId, name: "Alfa", mayConnect: true },
    ]);
  });

  it.each(["en", "pl"] as const)(
    "names in %s the app that asks",
    async (locale) => {
      const anna = await signedIn(ANNA);
      const clientId = await registered({
        client_name: "\u202eAcme \u2066Helper\u200f",
      });

      const page = await openPicker(
        anna,
        await pickerQuery(anna, clientId),
        locale,
      );

      expect(page.text).toContain("Acme Helper");
      expect(page.html).not.toContain(RIGHT_TO_LEFT);
      expect(page.usableButtons).toEqual(["Alfa", "Beta"]);
    },
  );

  it.each([
    ["en", /app without a name/i],
    ["pl", /aplikacj\S* bez nazwy/i],
  ] as const)(
    "says in %s that the app that asks has no name",
    async (locale, text) => {
      const anna = await signedIn(ANNA);
      const clientId = await registered({ client_name: "\u202e\u200b" });

      const page = await openPicker(
        anna,
        await pickerQuery(anna, clientId),
        locale,
      );

      expect(page.text).toMatch(text);
      expect(page.text).not.toMatch(/null|undefined/);
    },
  );

  it("offers a superadmin only the own memberships", async () => {
    await addGlobalUser("adam@example.com", "superadmin", [
      world.betaId,
      world.gammaId,
    ]);
    const adam = await signedIn("adam@example.com");

    const page = await openPicker(
      adam,
      await pickerQuery(adam, await registered()),
    );

    expect(page.buttons).toEqual(["Beta", "Gamma"]);
    expect(page.html).not.toContain("Alfa");
  });

  it.each([
    [
      "en",
      "You do not belong to any organization, so there is nothing to connect.",
    ],
    ["pl", "Nie należysz do żadnej organizacji, więc nie ma czego połączyć."],
  ] as const)(
    "says in %s that a user without a membership has nothing to connect",
    async (locale, message) => {
      await removeMember(world.alfaId, world.basiaId);

      const page = await openPicker(
        basia,
        await pickerQuery(basia, await registered()),
        locale,
      );

      expect(page.text).toContain(message);
      expect(page.buttons).toEqual([]);
    },
  );

  it.each([
    ["en", "Connect an AI app", "Choose an organization"],
    ["pl", "Połącz aplikację AI", "Wybierz organizację"],
  ] as const)(
    "has in %s the title of its heading, with and without a membership",
    async (locale, withoutOne, withOne) => {
      const anna = await signedIn(ANNA);
      const clientId = await registered();
      await removeMember(world.alfaId, world.basiaId);

      expect(
        await pickerTitle(basia, await pickerQuery(basia, clientId), locale),
      ).toBe(withoutOne);
      expect(
        await pickerTitle(anna, await pickerQuery(anna, clientId), locale),
      ).toBe(withOne);
    },
  );

  it.each([
    ["en", "Connect an AI app"],
    ["pl", "Połącz aplikację AI"],
  ] as const)(
    "has in %s the title of the notice for an impersonated session and an expired link",
    async (locale, title) => {
      const anna = await signedIn(ANNA);
      const query = await pickerQuery(anna, await registered());

      expect(
        await pickerTitle(await impersonated(world.annaId), query, locale),
      ).toBe(title);
      vi.setSystemTime(SECONDS_LATER_601);
      expect(await pickerTitle(anna, query, locale)).toBe(title);
    },
  );

  it.each(["en", "pl"] as const)(
    "refuses in %s a person who acts as another user",
    async (locale) => {
      const anna = await signedIn(ANNA);
      const query = await pickerQuery(anna, await registered());

      const page = await openPicker(
        await impersonated(world.annaId),
        query,
        locale,
      );

      expect(page.text).toContain(IMPERSONATING[locale]);
      expect(page.buttons).toEqual([]);
    },
  );

  it.each(["en", "pl"] as const)(
    "shows in %s no organization after the link has expired",
    async (locale) => {
      const anna = await signedIn(ANNA);
      const query = await pickerQuery(anna, await registered());
      vi.setSystemTime(SECONDS_LATER_601);

      const page = await openPicker(anna, query, locale);

      expect(page.text).toContain(EXPIRED[locale]);
      expect(page.buttons).toEqual([]);
      expect(page.html).not.toContain("Alfa");
    },
  );
});

describe("the consent page", () => {
  it("names the app, the host, the organization, the user and the access", async () => {
    const page = await openConsent(
      basia,
      await consentQuery(basia, await registered()),
    );

    expect(page.text).toContain(
      'This app says its name is "Claude". Allow it only if you started this connection.',
    );
    expect(page.text).toMatch(/(^|[^\w.-])claude\.ai([^\w-]|$)/);
    expect(page.text).toContain("Read data of Alfa");
    expect(page.text).toContain("basia@example.com");
    expect(page.buttons.toSorted()).toEqual(["Allow", "Deny"]);
    expect(page.text).not.toContain(OWN_COMPUTER.en);
  });

  it("says the same in Polish", async () => {
    const page = await openConsent(
      basia,
      await consentQuery(basia, await registered()),
      "pl",
    );

    expect(page.text).toContain(
      "Ta aplikacja podaje nazwę „Claude”. Zezwól tylko, jeśli to Ty rozpoczynasz łączenie.",
    );
    expect(page.text).toContain("claude.ai");
    expect(page.text).toContain("Odczyt danych organizacji Alfa");
    expect(page.text).toContain("basia@example.com");
    expect(page.buttons.toSorted()).toEqual(["Odmów", "Zezwól"]);
  });

  it("shows the chosen organization and not the other one", async () => {
    const anna = await signedIn(ANNA);
    const oauthQuery = await pickerQuery(anna, await registered());
    await chooseWith(anna, { oauthQuery, organizationId: world.betaId });

    const page = await openConsent(
      anna,
      queryOf(await continued(anna, oauthQuery)),
    );

    expect(page.text).toContain("Read data of Beta");
    expect(page.html).not.toContain("Alfa");
  });

  it("shows a name with tags as text", async () => {
    const page = await openConsent(
      basia,
      await consentQuery(basia, await registered({ client_name: "<b>x</b>" })),
    );

    expect(page.text).toContain('says its name is "<b>x</b>"');
    expect(page.html).not.toContain("<b>x</b>");
  });

  it("removes control and direction characters from the name", async () => {
    const page = await openConsent(
      basia,
      await consentQuery(
        basia,
        await registered({
          client_name: "\u202eCla\u2066u\u0007de\u200f",
        }),
      ),
    );

    expect(page.text).toContain(
      'This app says its name is "Claude". Allow it only if you started this connection.',
    );
    expect(page.html).not.toContain(RIGHT_TO_LEFT);
    expect(page.html).not.toContain("\u2066");
  });

  it.each([
    ["en", "no name", undefined, "an app without a name"],
    ["pl", "no name", undefined, "aplikacja bez nazwy"],
    [
      "en",
      "only invisible ones",
      "\u202e\u200b \u0007",
      "an app without a name",
    ],
    ["pl", "only invisible ones", "\u202e\u200b \u0007", "aplikacja bez nazwy"],
  ] as const)(
    "says in %s that an app with %s has no name, and still shows the host",
    async (locale, _label, clientName, text) => {
      const page = await openConsent(
        basia,
        await consentQuery(
          basia,
          await registered({ client_name: clientName }),
        ),
        locale,
      );

      expect(page.text).toContain(text);
      expect(page.text).toContain("claude.ai");
      expect(page.html).not.toContain(RIGHT_TO_LEFT);
    },
  );

  it("shows none of the addresses the client sent about itself", async () => {
    const clientId = await registered({
      client_uri: "https://site.example/about",
      logo_uri: "https://logo.example/logo.png",
      tos_uri: "https://terms.example/terms",
      policy_uri: "https://policy.example/privacy",
    });
    const anna = await signedIn(ANNA);

    const consent = await openConsent(
      basia,
      await consentQuery(basia, clientId),
    );
    const picker = await openPicker(anna, await pickerQuery(anna, clientId));

    expect(consent.buttons).toHaveLength(2);
    expect(picker.buttons).toHaveLength(2);
    for (const { html } of [consent, picker]) {
      expect(html).not.toMatch(
        /site\.example|logo\.example|terms\.example|policy\.example|<img/,
      );
    }
  });

  it.each(["en", "pl"] as const)(
    "warns in %s about an app that has only loopback addresses",
    async (locale) => {
      const clientId = await registered({
        redirect_uris: ["http://localhost:3118/callback", "http://[::1]/cb"],
      });

      const page = await openConsent(
        basia,
        await consentQuery(basia, clientId, "http://localhost:49152/callback"),
        locale,
      );

      expect(page.text).toContain(OWN_COMPUTER[locale]);
      expect(page.text).toContain("localhost");
    },
  );

  it("does not say so about an app that has a public address too", async () => {
    const clientId = await registered({
      application_type: "native",
      redirect_uris: ["http://localhost:3118/callback", CLAUDE_CALLBACK],
    });

    const page = await openConsent(basia, await consentQuery(basia, clientId));

    expect(page.buttons).toHaveLength(2);
    expect(page.text).not.toContain(OWN_COMPUTER.en);
  });

  it.each(["en", "pl"] as const)(
    "refuses in %s a person who acts as another user",
    async (locale) => {
      const query = await consentQuery(basia, await registered());

      const page = await openConsent(
        await impersonated(world.basiaId),
        query,
        locale,
      );

      expect(page.text).toContain(IMPERSONATING[locale]);
      expect(page.buttons).toEqual([]);
      expect(await rowsOf("oauthConsent")).toEqual([]);
    },
  );
});

describe("a link the consent page cannot trust", () => {
  async function expectNoForm(
    visitor: Visitor,
    query: string,
    locale: "en" | "pl" = "en",
  ): Promise<void> {
    const page = await openConsent(visitor, query, locale);

    expect(page.text).toContain(EXPIRED[locale]);
    expect(page.buttons).toEqual([]);
    expect(page.html).not.toMatch(/Claude|Alfa|basia@example\.com|<form/);
  }

  it.each(["en", "pl"] as const)("has expired (%s)", async (locale) => {
    const query = await consentQuery(basia, await registered());
    vi.setSystemTime(SECONDS_LATER_601);
    basia = await signedIn(BASIA);

    await expectNoForm(basia, query, locale);
  });

  it.each([
    ["another host", "claude.ai", "evil.example"],
    ["another state", "state-1", "state-2"],
    ["another signature", "sig=", "sig=A"],
    ["no signature", "sig=", "was="],
  ])("was changed: %s", async (_label, from, to) => {
    const query = await consentQuery(basia, await registered());
    expect(query).toContain(from);

    await expectNoForm(basia, query.replace(from, to));
  });

  it("has an extra parameter, a second client or nothing at all", async () => {
    const clientId = await registered();
    const query = await consentQuery(basia, clientId);

    await expectNoForm(basia, `${query}&organization=${world.betaId}`);
    await expectNoForm(basia, `${query}&client_id=${clientId}`);
    await expectNoForm(basia, "");
  });

  it("belongs to a client that no longer exists", async () => {
    const query = await consentQuery(basia, await registered());
    await clearOauthTables();

    await expectNoForm(basia, query);
  });

  it("belongs to a client that was disabled", async () => {
    const clientId = await registered();
    const query = await consentQuery(basia, clientId);
    await prisma.oauthClient.update({
      where: { clientId },
      data: { disabled: true },
    });

    await expectNoForm(basia, query);
  });

  it("belongs to a person who has left the only organization", async () => {
    const query = await consentQuery(basia, await registered());
    await removeMember(world.alfaId, world.basiaId);

    await expectNoForm(basia, query);
  });

  it("was made in another session of the same person", async () => {
    const query = await consentQuery(basia, await registered());
    const other = await signedIn(BASIA);

    await expectNoForm(other, query);
    expect((await openConsent(basia, query)).buttons).toHaveLength(2);
  });

  it("comes from the picker before a choice was made", async () => {
    const anna = await signedIn(ANNA);
    const query = await pickerQuery(anna, await registered());

    await expectNoForm(anna, query);
  });

  it.each(["en", "pl"] as const)(
    "is opened without a session after it has expired (%s)",
    async (locale) => {
      const query = await consentQuery(basia, await registered());
      vi.setSystemTime(SECONDS_LATER_601);

      await expectNoForm(visitorWithoutSession(), query, locale);
    },
  );

  it.each([
    ["another host", "claude.ai", "evil.example"],
    ["another signature", "sig=", "sig=A"],
    ["no signature", "sig=", "was="],
  ])(
    "is opened without a session and was changed: %s",
    async (_label, from, to) => {
      const query = await consentQuery(basia, await registered());
      expect(query).toContain(from);

      await expectNoForm(visitorWithoutSession(), query.replace(from, to));
    },
  );

  it("is opened without a session and has an extra parameter or nothing at all", async () => {
    const query = await consentQuery(basia, await registered());

    await expectNoForm(
      visitorWithoutSession(),
      `${query}&next=https://evil.example`,
    );
    await expectNoForm(visitorWithoutSession(), "");
  });
});

describe("a signed-out visit of the consent page with a valid link", () => {
  it.each([
    ["en", "/en/sign-in"],
    ["pl", "/sign-in"],
  ] as const)(
    "goes in %s to the sign-in page with the whole request",
    async (locale, pathname) => {
      const query = await consentQuery(basia, await registered());

      const next = await redirectFromConsent(
        visitorWithoutSession(),
        query,
        locale,
      );

      expect(next.origin).toBe("http://localhost:3000");
      expect(next.pathname).toBe(pathname);
      expect([...next.searchParams].toSorted()).toEqual(
        [...new URLSearchParams(query)].toSorted(),
      );
    },
  );

  it("goes there too when the session of the cookie has ended", async () => {
    const query = await consentQuery(basia, await registered());
    await prisma.session.deleteMany({ where: { userId: world.basiaId } });

    const next = await redirectFromConsent(basia, query);

    expect(next.pathname).toBe("/en/sign-in");
  });

  it("comes back to the consent of the same app after the sign-in", async () => {
    const query = await consentQuery(basia, await registered());
    const visitor = visitorWithoutSession();
    const signInPage = await redirectFromConsent(visitor, query);

    const response = await visitor.browser.post("/sign-in/email", {
      email: BASIA,
      password: "Password-123",
      oauth_query: queryOf(signInPage),
    });

    const { url } = (await response.json()) as { url: string };
    const consentAddress = new URL(url, "http://localhost:3000");
    expect(consentAddress.pathname).toBe("/oauth/consent");
    const page = await openConsent(visitor, queryOf(consentAddress));
    expect(page.text).toContain('says its name is "Claude"');
    expect(page.buttons).toHaveLength(2);
  });
});

describe("a signed-out visit of the picker with a valid link", () => {
  let query: string;

  beforeEach(async () => {
    query = await pickerQuery(await signedIn(ANNA), await registered());
  });

  it.each([
    ["en", "/en/sign-in"],
    ["pl", "/sign-in"],
  ] as const)(
    "goes in %s to the sign-in page with the whole request",
    async (locale, pathname) => {
      const next = await redirectFromPicker(
        visitorWithoutSession(),
        query,
        locale,
      );

      expect(next.origin).toBe("http://localhost:3000");
      expect(next.pathname).toBe(pathname);
      expect([...next.searchParams].toSorted()).toEqual(
        [...new URLSearchParams(query)].toSorted(),
      );
    },
  );

  it("goes there too when the session of the cookie has ended", async () => {
    const anna = await signedIn(ANNA);
    await prisma.session.deleteMany({ where: { userId: world.annaId } });

    const next = await redirectFromPicker(anna, query);

    expect(next.pathname).toBe("/en/sign-in");
  });

  it("comes back to the picker of the same app after the sign-in", async () => {
    const visitor = visitorWithoutSession();
    const signInPage = await redirectFromPicker(visitor, query);

    const response = await visitor.browser.post("/sign-in/email", {
      email: ANNA,
      password: "Password-123",
      oauth_query: queryOf(signInPage),
    });

    const { url } = (await response.json()) as { url: string };
    const pickerAddress = new URL(url, "http://localhost:3000");
    expect(pickerAddress.pathname).toBe("/oauth/organization");
    const page = await openPicker(visitor, queryOf(pickerAddress));
    expect(page.text).toContain("Claude");
    expect(page.buttons).toEqual(["Alfa", "Beta"]);
  });
});

describe("a signed-out visit of the picker with a link it cannot trust", () => {
  let query: string;

  beforeEach(async () => {
    query = await pickerQuery(await signedIn(ANNA), await registered());
  });

  async function expectExpired(
    changed: string,
    locale: "en" | "pl" = "en",
  ): Promise<void> {
    const page = await openPicker(visitorWithoutSession(), changed, locale);

    expect(page.text).toContain(EXPIRED[locale]);
    expect(page.buttons).toEqual([]);
    expect(page.html).not.toMatch(/Claude|Alfa|evil\.example/);
  }

  it.each(["en", "pl"] as const)(
    "says in %s that the link has expired",
    async (locale) => {
      vi.setSystemTime(SECONDS_LATER_601);

      await expectExpired(query, locale);
    },
  );

  it.each([
    ["another host", "claude.ai", "evil.example"],
    ["another signature", "sig=", "sig=A"],
    ["no signature", "sig=", "was="],
  ])("says so after a change: %s", async (_label, from, to) => {
    expect(query).toContain(from);

    await expectExpired(query.replace(from, to));
  });

  it("says so with an extra parameter or nothing at all", async () => {
    await expectExpired(`${query}&next=https://evil.example`);
    await expectExpired("");
  });
});

describe("the pages and the endpoints together", () => {
  it("run from the sign-in page to a stored consent with the guard on error", async () => {
    const clientId = await registeredClientId();
    const visitor = visitorWithoutSession();
    const signInQuery = await signedQueryFor(visitor.browser, clientId);
    const signedInResponse = await visitor.browser.post("/sign-in/email", {
      email: ANNA,
      password: "Password-123",
      oauth_query: signInQuery,
    });
    const { url } = (await signedInResponse.json()) as { url: string };
    const pickerAddress = new URL(url, "http://localhost:3000");
    expect(pickerAddress.pathname).toBe("/oauth/organization");

    const oauthQuery = queryOf(pickerAddress);
    expect((await openPicker(visitor, oauthQuery)).buttons).toEqual([
      "Alfa",
      "Beta",
    ]);
    await chooseWith(visitor, { oauthQuery, organizationId: world.alfaId });
    const consentAddress = await continued(visitor, oauthQuery);
    const page = await openConsent(visitor, queryOf(consentAddress));
    expect(page.text).toContain("Read data of Alfa");
    const response = await allow(
      visitor,
      queryOf(consentAddress),
      world.alfaId,
    );

    expect(response.status).toBe(200);
    expect(await rowsOf("oauthConsent")).toEqual([
      expect.objectContaining({
        userId: world.annaId,
        referenceId: world.alfaId,
      }),
    ]);
  });
});
