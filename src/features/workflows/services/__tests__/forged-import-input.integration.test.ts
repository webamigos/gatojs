import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../__tests__/requests-module-fixture");
  return requestsRegistry();
});
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const { modules } =
    await importOriginal<typeof import("@/modules.data.generated")>();
  const { requestsModule } =
    await import("../../__tests__/requests-module-fixture");
  const others = modules.filter(({ key }) => key !== requestsModule.key);
  return { modules: [...others, requestsModule] };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/shared/lib/auth", async () => {
  const { probe } = await import("../../__tests__/requests-module-fixture");
  return { auth: { api: { getSession: async () => probe.session } } };
});

import { prisma } from "@/shared/lib/prisma";
import { changesIn } from "../../__tests__/imported-history-fixture";
import {
  signIn,
  transitionRequestCommand,
} from "../../__tests__/requests-command-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  createRequest,
  createWorld,
  type World,
} from "../../__tests__/transition-world-fixture";

let world: World;

beforeEach(async () => {
  probe.reset();
  world = await createWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a command that gets the fields of an imported change", () => {
  it("writes an ordinary row of the signed-in person with the current time", async () => {
    const { id } = await createRequest(world.orgA, world.basia, "draft");
    signIn(world.anna, world);
    const oldDate = "2020-01-02T00:00:00.000Z";

    const result = await transitionRequestCommand({
      recordId: id,
      transition: "submit",
      from: "draft",
      source: "import",
      createdAt: oldDate,
      at: oldDate,
      author: "J. Smith",
      importedAuthor: "J. Smith",
    });

    expect(result.success).toBe(true);
    const rows = await changesIn(world.orgA);
    expect(rows).toMatchObject([
      { source: "user", actorUserId: world.anna, importedAuthor: null },
    ]);
    const age = Date.now() - rows[0]!.createdAt.getTime();
    expect(Math.abs(age)).toBeLessThan(60_000);
  });
});
