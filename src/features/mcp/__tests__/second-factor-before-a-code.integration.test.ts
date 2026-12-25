import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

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
vi.mock("@/gato.config", () => ({
  default: {
    auth: { twoFactor: true },
    security: { requestTenantGuard: "error" },
  },
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import type { AuthBrowser } from "@/test/integration/auth-browser";
import { createOrganization, resetDatabase } from "@/test/integration/database";
import {
  BACKUP_CODE_1,
  createPasswordUser,
} from "@/test/integration/two-factor-user";
import { visitorWithoutSession, type Visitor } from "./consent-world-fixture";
import {
  authorizePath,
  clearOauthTables,
  exchangeCode,
  nextAddress,
  PASSWORD,
  registeredClientId,
  rowsOf,
  signedQueryFor,
  storeConsent,
  storedCodes,
} from "./oauth-flow-fixture";
import { redirectFromConsent, redirectFromPicker } from "./page-fixture";
import { chooseWith } from "./server-request-fixture";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const ANNA = "anna@example.com";
const CODE_AT_NOW = "559145";
const WRONG_CODE = "000000";

let clientId: string;
let organizationId: string;
let person: Visitor;
let visitor: AuthBrowser;
let oauthQuery: string;

function signInWithPassword(): Promise<Response> {
  return visitor.post("/sign-in/email", {
    email: ANNA,
    password: PASSWORD,
    oauth_query: oauthQuery,
  });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await resetDatabase();
  await clearOauthTables();
  const { id: annaId } = await createPasswordUser({
    email: ANNA,
    password: PASSWORD,
    factor: "on",
  });
  const organization = await createOrganization({
    name: "Alfa",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: annaId, role: "owner" }],
  });
  organizationId = organization.id;
  clientId = await registeredClientId();
  await storeConsent({ clientId, userId: annaId, organizationId });
  person = visitorWithoutSession();
  visitor = person.browser;
  oauthQuery = await signedQueryFor(visitor, clientId);
  expect(oauthQuery).toContain("sig=");
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a password sign-in that still needs a second factor", () => {
  it("asks for the code and gives the waiting app nothing", async () => {
    const response = await signInWithPassword();

    const text = await response.clone().text();
    expect(JSON.parse(text)).toMatchObject({ twoFactorRedirect: true });
    expect(await nextAddress(response)).toBeNull();
    expect(text).not.toContain("client.example");
    expect(await storedCodes()).toBe(0);
    expect(await rowsOf("session")).toEqual([]);
  });

  it("gives nothing on a new authorization request either", async () => {
    await signInWithPassword();

    const address = await nextAddress(
      await visitor.get(authorizePath(clientId)),
    );

    expect(address?.pathname).toBe("/sign-in");
    expect(await storedCodes()).toBe(0);
  });

  it("gives nothing to a consent or a continuation", async () => {
    await signInWithPassword();

    const consent = await visitor.post("/oauth2/consent", {
      accept: true,
      oauth_query: oauthQuery,
    });
    const continuation = await visitor.post("/oauth2/continue", {
      postLogin: true,
      oauth_query: oauthQuery,
    });

    expect([consent.status, continuation.status]).toEqual([401, 401]);
    expect(await storedCodes()).toBe(0);
  });

  it("reaches neither the organization picker nor the consent page", async () => {
    await signInWithPassword();

    const fromPicker = await redirectFromPicker(person, oauthQuery);
    const fromConsent = await redirectFromConsent(person, oauthQuery);

    for (const next of [fromPicker, fromConsent]) {
      expect(next.origin).toBe("http://localhost:3000");
      expect(next.pathname).toBe("/en/sign-in");
    }
    expect(await storedCodes()).toBe(0);
  });

  it("cannot choose an organization", async () => {
    await signInWithPassword();

    expect(
      await chooseWith(person, { oauthQuery, organizationId }),
    ).toMatchObject({ success: false, code: "core.session-expired" });
  });

  it("gives nothing after a wrong code", async () => {
    await signInWithPassword();

    const response = await visitor.post("/two-factor/verify-totp", {
      code: WRONG_CODE,
      oauth_query: oauthQuery,
    });

    expect(response.status).toBe(401);
    expect(await storedCodes()).toBe(0);
    expect(await rowsOf("oauthRefreshToken")).toEqual([]);
  });

  it.each([
    ["/two-factor/verify-totp", CODE_AT_NOW],
    ["/two-factor/verify-backup-code", BACKUP_CODE_1],
  ])("continues to the app after %s", async (path, code) => {
    await signInWithPassword();

    const response = await visitor.post(path, {
      code,
      oauth_query: oauthQuery,
    });

    const address = await nextAddress(response);
    expect(address?.origin).toBe("https://client.example");
    const exchanged = await exchangeCode(
      clientId,
      address?.searchParams.get("code") ?? "missing",
    );
    expect(exchanged.status).toBe(200);
    expect(await visitor.signedInEmail()).toBe(ANNA);
  });
});

describe("the order of the auth plugins", () => {
  it("runs the authorization server after the second factor", async () => {
    const { options } = await auth.$context;
    const ids = (options.plugins ?? []).map(({ id }) => id);

    expect(ids).toContain("oauth-provider");
    expect(ids.indexOf("oauth-provider")).toBeGreaterThan(
      ids.indexOf("two-factor"),
    );
    expect(ids.indexOf("two-factor")).toBeGreaterThan(-1);
  });
});
