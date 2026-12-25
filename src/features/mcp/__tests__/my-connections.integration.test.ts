import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next/headers", async () => {
  const { nextHeaders } = await import("./server-request-fixture");
  return nextHeaders;
});
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("sent to the sign-in page");
  },
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import { prisma } from "@/shared/lib/prisma";
import { actIn } from "./connected-app-fixture";
import {
  ANNA,
  BASIA,
  seedWorld,
  signedIn,
  visitorWithoutSession,
  type Visitor,
  type World,
} from "./consent-world-fixture";
import { storeGrant } from "./grants-fixture";
import { registeredClientId } from "./oauth-flow-fixture";
import { openConnections } from "./page-fixture";
import { CURSOR_CALLBACK } from "./registration-cases-fixture";
import { serverRequest } from "./server-request-fixture";

const MAY = new Date("2026-05-01T10:00:00.000Z");
const JUNE = new Date("2026-06-01T10:00:00.000Z");
const JULY = new Date("2026-07-01T10:00:00.000Z");
const AUGUST = new Date("2026-08-01T10:00:00.000Z");

let world: World;
let anna: Visitor;

function registered(
  clientName: string,
  ...redirectUris: string[]
): Promise<string> {
  return registeredClientId({
    client_name: clientName,
    redirect_uris: redirectUris,
  });
}

async function connectionsOf(visitor: Visitor): Promise<unknown[]> {
  serverRequest.headers = await visitor.requestHeaders();
  const { getMyConnections } =
    await import("@/features/mcp/services/queries/my-connections-query");
  return getMyConnections();
}

function annaIn(organizationId: string, clientId: string) {
  return { userId: world.annaId, clientId, organizationId };
}

beforeEach(async () => {
  world = await seedWorld();
  anna = await signedIn(ANNA);
  await actIn(anna, world.alfaId);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of my connected apps", () => {
  it("has only my grants of the active organization, the newest first", async () => {
    const claude = await registered("Claude", "https://claude.ai/cb");
    const other = await registered("Other", "https://other.example:8443/cb");
    const newest = await registered("Cla\u202eude 2", "https://claude.ai/cb");
    const ofBasia = await registered("Of Basia", "https://basia.example/cb");
    const inBeta = await registered("In Beta", "https://beta.example/cb");
    await storeGrant(annaIn(world.alfaId, other), {
      connectedAt: JUNE,
      lastUsedAt: null,
    });
    await storeGrant(annaIn(world.alfaId, newest), {
      connectedAt: JULY,
      lastUsedAt: AUGUST,
    });
    await storeGrant(annaIn(world.alfaId, claude), {
      connectedAt: MAY,
      lastUsedAt: JUNE,
    });
    for (const clientId of [ofBasia, other]) {
      await storeGrant(
        { ...annaIn(world.alfaId, clientId), userId: world.basiaId },
        { connectedAt: AUGUST, lastUsedAt: AUGUST },
      );
    }
    for (const clientId of [inBeta, other, claude]) {
      await storeGrant(annaIn(world.betaId, clientId), {
        connectedAt: AUGUST,
        lastUsedAt: AUGUST,
      });
    }

    const list = await connectionsOf(anna);

    expect(list).toEqual([
      {
        clientId: newest,
        clientName: "Claude 2",
        redirectHost: "claude.ai",
        desktopApp: null,
        scopes: ["mcp:read", "offline_access"],
        connectedAt: JULY,
        lastUsedAt: AUGUST,
      },
      {
        clientId: other,
        clientName: "Other",
        redirectHost: "other.example:8443",
        desktopApp: null,
        scopes: ["mcp:read", "offline_access"],
        connectedAt: JUNE,
        lastUsedAt: null,
      },
      {
        clientId: claude,
        clientName: "Claude",
        redirectHost: "claude.ai",
        desktopApp: null,
        scopes: ["mcp:read", "offline_access"],
        connectedAt: MAY,
        lastUsedAt: JUNE,
      },
    ]);
  });

  it("is empty for a user whose apps are all in another organization", async () => {
    const claude = await registered("Claude", "https://claude.ai/cb");
    await storeGrant(annaIn(world.betaId, claude));

    expect(await connectionsOf(anna)).toEqual([]);
    await actIn(anna, world.betaId);
    expect(await connectionsOf(anna)).toMatchObject([{ clientId: claude }]);
  });

  it.each([
    [
      "one host twice",
      ["https://claude.ai/a", "https://claude.ai/b"],
      "claude.ai",
    ],
    ["two hosts", ["https://claude.ai/a", "https://other.example/b"], null],
    ["two ports", ["http://localhost:1111/a", "http://localhost:2222/a"], null],
    [
      "the Cursor app and a host",
      [CURSOR_CALLBACK, "https://other.example/b"],
      null,
    ],
  ])("names the host of an app with %s", async (_label, uris, redirectHost) => {
    const clientId = await registered("Claude", ...uris);
    await storeGrant(annaIn(world.alfaId, clientId));

    expect(await connectionsOf(anna)).toMatchObject([
      { redirectHost, desktopApp: null },
    ]);
  });

  it("names the desktop app that is the only address", async () => {
    const helper = await registered("Helper", CURSOR_CALLBACK);
    await storeGrant(annaIn(world.alfaId, helper));

    expect(await connectionsOf(anna)).toMatchObject([
      { clientName: "Helper", desktopApp: "Cursor" },
    ]);
  });

  it("has no host and no desktop app for an app without a stored address", async () => {
    const claude = await registered("Claude", "https://claude.ai/cb");
    await prisma.oauthClient.update({
      where: { clientId: claude },
      data: { redirectUris: [] },
    });
    await storeGrant(annaIn(world.alfaId, claude));

    expect(await connectionsOf(anna)).toMatchObject([
      { clientId: claude, redirectHost: null, desktopApp: null },
    ]);
  });

  it("is not given to anybody without a session", async () => {
    await expect(connectionsOf(visitorWithoutSession())).rejects.toThrow();
  });
});

describe("the section on the account page", () => {
  it("shows my apps with their hosts, and no app of another user or organization", async () => {
    const claude = await registered("Claude", "https://claude.ai/cb");
    const local = await registered("Tool", "http://localhost:8787/callback");
    const ofBasia = await registered("Of Basia", "https://basia.example/cb");
    const inBeta = await registered("In Beta", "https://beta.example/cb");
    await storeGrant(annaIn(world.alfaId, claude));
    await storeGrant(annaIn(world.alfaId, local));
    await storeGrant({
      ...annaIn(world.alfaId, ofBasia),
      userId: world.basiaId,
    });
    await storeGrant(annaIn(world.betaId, inBeta));

    const { text, buttons } = await openConnections(anna, world.annaId);

    expect(text).toContain("Connected AI apps");
    expect(text).toContain("Claude");
    expect(text).toContain("claude.ai");
    expect(text).toContain("localhost:8787");
    expect(text).not.toMatch(/Of Basia|basia\.example|In Beta|beta\.example/);
    expect(buttons).toHaveLength(2);
  });

  it.each([
    ["en", /password/i],
    ["pl", /hasł/i],
  ] as const)(
    "says in %s that a new password ends these connections",
    async (locale, word) => {
      const claude = await registered("Claude", "https://claude.ai/cb");
      await storeGrant(annaIn(world.alfaId, claude));

      const { text } = await openConnections(anna, world.annaId, locale);

      expect(text).toMatch(word);
    },
  );

  it("belongs to the session, whatever user the page names", async () => {
    const claude = await registered("Claude", "https://claude.ai/cb");
    await storeGrant(annaIn(world.alfaId, claude));
    const basia = await signedIn(BASIA);
    await actIn(basia, world.alfaId);

    const { text } = await openConnections(basia, world.annaId);

    expect(text).toContain("Connected AI apps");
    expect(text).not.toContain("claude.ai");
  });

  it.each([
    ["en", "Cursor on your computer"],
    ["pl", "Cursor na Twoim komputerze"],
  ] as const)(
    "names the desktop app and where it runs in %s",
    async (locale, label) => {
      const helper = await registered("Helper", CURSOR_CALLBACK);
      await storeGrant(annaIn(world.alfaId, helper));

      const { text } = await openConnections(anna, world.annaId, locale);

      expect(text).toContain("Helper");
      expect(text).toContain(label);
      expect(text).not.toContain("anysphere");
    },
  );

  it.each([
    ["en", "several addresses"],
    ["pl", "kilka adresów"],
  ] as const)(
    "says in %s that an app has more than one host, and names none of them",
    async (locale, label) => {
      const claude = await registered(
        "Claude",
        "https://first.example/cb",
        "https://second.example/cb",
      );
      await storeGrant(annaIn(world.alfaId, claude));

      const { text } = await openConnections(anna, world.annaId, locale);

      expect(text.toLowerCase()).toContain(label);
      expect(text).not.toMatch(/first\.example|second\.example/);
    },
  );

  it("never gets or shows the addresses an app claims about itself", async () => {
    const claude = await registered("Claude", "https://claude.ai/cb");
    await prisma.oauthClient.update({
      where: { clientId: claude },
      data: {
        uri: "https://claimed.example/home",
        icon: "https://claimed.example/logo.png",
        tos: "https://claimed.example/terms",
        policy: "https://claimed.example/privacy",
      },
    });
    await storeGrant(annaIn(world.alfaId, claude));

    expect(JSON.stringify(await connectionsOf(anna))).not.toContain(
      "claimed.example",
    );
    const { html } = await openConnections(anna, world.annaId);
    expect(html).toContain("claude.ai");
    expect(html).not.toMatch(/claimed\.example|<img/);
  });
});
