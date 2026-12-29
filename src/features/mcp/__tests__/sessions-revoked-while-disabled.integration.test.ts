import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const config = vi.hoisted(() => ({ modules: { mcp: { enabled: true } } }));

vi.hoisted(() => {
  process.env.MULTI_ORG = "true";
});

vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  return {
    default: {
      auth: { twoFactor: true },
      security: { requestTenantGuard: "error" },
      modules: {
        ...optionalModulesOff("jobs", "webhooks"),
        mcp: config.modules.mcp,
      },
    },
  };
});
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next/headers", () => ({
  headers: async () =>
    (await import("./server-request-fixture")).serverRequest.headers,
}));
vi.mock("next-intl/server", async () => {
  const { serverIntl } = await import("./server-intl-fixture");
  return serverIntl({ locale: "en" });
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("sent to the sign-in page");
  },
}));

import { prisma } from "@/shared/lib/prisma";
import type { World } from "./consent-world-fixture";
import {
  inEveryTable,
  nameIds,
  storedGrants,
  storeGrant,
} from "./grants-fixture";
import { signIn, startApp, type RunningApp } from "./module-switch-fixture";

const ANNA = "anna@example.com";
const ROOT = "root@example.com";
const PASSWORD = "Password-123";
const LEFT_BY_ANNA = ["Basia Claude Alfa"];

let app: RunningApp;
let world: World;

beforeEach(async () => {
  app = await startApp(config, true);
  world = await app.world.seedWorld();
  const claude = await app.oauth.registeredClientId();
  const cursor = await app.oauth.registeredClientId();
  nameIds({
    Anna: world.annaId,
    Basia: world.basiaId,
    Alfa: world.alfaId,
    Beta: world.betaId,
    Claude: claude,
    Cursor: cursor,
  });
  await storeGrant({
    userId: world.annaId,
    clientId: claude,
    organizationId: world.alfaId,
  });
  await storeGrant({
    userId: world.annaId,
    clientId: cursor,
    organizationId: world.betaId,
  });
  await storeGrant({
    userId: world.basiaId,
    clientId: claude,
    organizationId: world.alfaId,
  });
  await app.world.addGlobalUser(ROOT, "admin", [world.alfaId]);
  app = await startApp(config, false);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("while the mcp module is off", () => {
  it("an administrator who ends every session of a person still ends every app of that person", async () => {
    const root = await signIn(app, ROOT, PASSWORD);
    await app.connections.actIn(root, world.alfaId);
    app.request.serverRequest.headers = await root.requestHeaders();
    const { revokeUserSessionsCommand } =
      await import("@/features/users/services/commands/revoke-user-sessions-command");

    expect(await revokeUserSessionsCommand({ userId: world.annaId })).toEqual({
      success: true,
      data: { userId: world.annaId },
    });

    expect(await storedGrants()).toEqual(inEveryTable(LEFT_BY_ANNA));
  });

  it.each(["/revoke-sessions", "/revoke-other-sessions"])(
    "a person who calls %s still ends every own app",
    async (path) => {
      const anna = await signIn(app, ANNA, PASSWORD);

      const response = await anna.browser.post(path, {});

      expect(response.status).toBe(200);
      expect(await storedGrants()).toEqual(inEveryTable(LEFT_BY_ANNA));
    },
  );
});
