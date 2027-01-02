import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: { catalog: { access: { roles: ["owner"] } } },
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { prisma } from "@/shared/lib/prisma";
import {
  COMMANDS,
  seedRecords,
  type Records,
} from "./catalog-commands-fixture";
import {
  createWorld,
  DENIED,
  giveRole,
  signInAs,
  storedCatalog,
  type World,
} from "./catalog-fixture";

let world: World;
let own: Records;

beforeEach(async () => {
  world = await createWorld();
  own = await seedRecords(world.orgA, world.inA);
  await giveRole(world.marek, world.orgA, "admin");
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a catalog that the project opened only to owners", () => {
  it.each(COMMANDS)(
    "refuses %s to an admin, who has the permission itself",
    async (_name, command, input) => {
      const before = await storedCatalog();

      expect(await command(input(world, own))).toEqual(DENIED);
      expect(await storedCatalog()).toEqual(before);

      await signInAs(world.olga, world.orgA);
      expect(await command(input(world, own))).toMatchObject({ success: true });
    },
  );
});
