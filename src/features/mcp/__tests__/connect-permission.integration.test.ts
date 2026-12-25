import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: { mcp: { permissions: { "mcp.connect": ["owner"] } } },
  },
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
  queryOf,
  seedWorld,
  signedIn,
  storedSelections,
  type World,
} from "./consent-world-fixture";
import {
  codeOf,
  exchangeCode,
  refresh,
  registeredClientId,
  rowsOf,
  storeConsent,
  storedCodes,
  type TokenAnswer,
} from "./oauth-flow-fixture";
import { openConsent, openPicker } from "./page-fixture";
import { chooseWith } from "./server-request-fixture";

const NOT_ALLOWED = {
  en: "You cannot connect AI apps in this organization.",
  pl: "Nie możesz łączyć aplikacji AI w tej organizacji.",
};

const NO_PERMISSION_HERE = {
  en: "You don't have permission to connect AI apps here.",
  pl: "Nie masz uprawnień do łączenia aplikacji AI w tej organizacji.",
};

let world: World;
let clientId: string;

async function tokensOfAnna(): Promise<TokenAnswer> {
  const response = await exchangeCode(clientId, await codeOfAnna());
  expect(response.status).toBe(200);
  return (await response.json()) as TokenAnswer;
}

async function codeOfAnna(): Promise<string> {
  const anna = await signedIn(ANNA);
  const oauthQuery = queryOf(await addressFor(anna, clientId));
  await chooseWith(anna, { oauthQuery, organizationId: world.alfaId });
  const consentQuery = queryOf(await continued(anna, oauthQuery));
  const code = await codeOf(await allow(anna, consentQuery, world.alfaId));
  expect(code).not.toBeNull();
  return code ?? "";
}

async function demoteAnna(): Promise<void> {
  await prisma.member.updateMany({
    where: { organizationId: world.alfaId, userId: world.annaId },
    data: { role: "member" },
  });
}

beforeEach(async () => {
  world = await seedWorld();
  clientId = await registeredClientId();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a role without mcp.connect", () => {
  it.each([
    ["en", "Allow"],
    ["pl", "Zezwól"],
  ] as const)("sees the reason and no Allow in %s", async (locale, button) => {
    const basia = await signedIn(BASIA);
    const address = await addressFor(basia, clientId);
    expect(address.pathname).toBe("/oauth/consent");

    const page = await openConsent(basia, queryOf(address), locale);

    expect(page.text).toContain(NOT_ALLOWED[locale]);
    expect(page.buttons).not.toContain(button);
  });

  it("cannot allow an app past the page", async () => {
    const basia = await signedIn(BASIA);
    const oauthQuery = queryOf(await addressFor(basia, clientId));

    const response = await allow(basia, oauthQuery, world.alfaId);

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "MCP_CONNECT_REFUSED",
    });
    expect(await rowsOf("oauthConsent")).toEqual([]);
    expect(await storedCodes()).toBe(0);
  });

  it("cannot choose the organization in the picker", async () => {
    const anna = await signedIn(ANNA);
    const oauthQuery = queryOf(await addressFor(anna, clientId));

    expect(
      await chooseWith(anna, { oauthQuery, organizationId: world.betaId }),
    ).toEqual({
      success: false,
      code: "mcp.connect-not-allowed",
      error: "You cannot connect AI apps in this organization.",
    });
    expect(await storedSelections()).toEqual([]);
  });

  it.each(["en", "pl"] as const)(
    "sees in the picker in %s which organization cannot be chosen",
    async (locale) => {
      const anna = await signedIn(ANNA);
      const oauthQuery = queryOf(await addressFor(anna, clientId));

      const page = await openPicker(anna, oauthQuery, locale);

      expect(page.text).toContain("Alfa");
      expect(page.text).toContain("Beta");
      expect(page.usableButtons).toEqual(["Alfa"]);
      expect(page.text.split(NO_PERMISSION_HERE[locale])).toHaveLength(2);
    },
  );

  it.each(["admin", "superadmin"] as const)(
    "is not helped in the picker by being a global %s",
    async (role) => {
      await addGlobalUser("adam@example.com", role, [
        world.betaId,
        world.gammaId,
      ]);
      const adam = await signedIn("adam@example.com");
      const oauthQuery = queryOf(await addressFor(adam, clientId));

      const page = await openPicker(adam, oauthQuery);

      expect(page.text).toContain("Beta");
      expect(page.text).toContain("Gamma");
      expect(page.usableButtons).toEqual([]);
      expect(page.text.split(NO_PERMISSION_HERE.en)).toHaveLength(3);
    },
  );

  it("gets no code from a consent given before the role changed", async () => {
    await storeConsent({
      clientId,
      userId: world.basiaId,
      organizationId: world.alfaId,
    });

    const address = await addressFor(await signedIn(BASIA), clientId);

    expect(address.pathname).toBe("/oauth/consent");
    expect(await storedCodes()).toBe(0);
  });

  it.each([
    ["no organization", null],
    ["an empty organization", ""],
  ])(
    "gets no code from a stored consent with %s",
    async (_label, organizationId) => {
      await storeConsent({ clientId, userId: world.basiaId, organizationId });

      const address = await addressFor(await signedIn(BASIA), clientId);

      expect(address.pathname).toBe("/oauth/consent");
      expect(await storedCodes()).toBe(0);
    },
  );

  it.each(["admin", "superadmin"] as const)(
    "is not helped by being a global %s",
    async (role) => {
      await addGlobalUser("adam@example.com", role, [world.betaId]);
      const adam = await signedIn("adam@example.com");
      const oauthQuery = queryOf(await addressFor(adam, clientId));

      const page = await openConsent(adam, oauthQuery);
      const chosen = await chooseWith(adam, {
        oauthQuery,
        organizationId: world.betaId,
      });
      const response = await allow(adam, oauthQuery, world.betaId);

      expect(page.text).toContain(NOT_ALLOWED.en);
      expect(chosen).toMatchObject({ success: false });
      expect(response.status).toBe(403);
      expect(await rowsOf("oauthConsent")).toEqual([]);
    },
  );
});

describe("a role that loses mcp.connect after the consent", () => {
  it("gets no token for the code", async () => {
    const code = await codeOfAnna();
    await demoteAnna();

    const response = await exchangeCode(clientId, code);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_grant" });
    expect(await rowsOf("oauthRefreshToken")).toEqual([]);
  });

  it("gets no new token from a refresh", async () => {
    const { refresh_token: refreshToken } = await tokensOfAnna();
    await demoteAnna();

    const response = await refresh(clientId, refreshToken);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_grant" });
  });
});
