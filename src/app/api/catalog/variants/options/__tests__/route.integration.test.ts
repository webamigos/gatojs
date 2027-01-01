import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      catalog: { permissions: { "catalog.view": ["owner", "admin"] } },
    },
  },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("@/test/integration/query-scopes")).withSeenQueries(
    await importOriginal(),
  ),
);
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));

import {
  createWorld,
  seedProduct,
  signInAs,
  signOut,
  type World,
} from "@/features/catalog/__tests__/catalog-fixture";
import { prisma } from "@/shared/lib/prisma";
import { scopesOf, seenQueries } from "@/test/integration/query-scopes";
import { GET } from "../route";

let world: World;
let cable: string;
let pipe: string;

function get(search = ""): Promise<Response> {
  return GET(
    new Request(`http://localhost/api/catalog/variants/options${search}`),
  );
}

beforeEach(async () => {
  world = await createWorld();
  const ofCable = await seedProduct(world.orgA, world.inA, "Cable", [
    { code: "A1", name: "10 m" },
  ]);
  const ofPipe = await seedProduct(world.orgA, world.inA, "Pipe", [
    { code: "P1" },
  ]);
  cable = ofCable.variantIds[0] ?? "";
  pipe = ofPipe.variantIds[0] ?? "";
  await seedProduct(world.orgB, world.inB, "Cable B", [{ code: "A1" }]);
  await signInAs(world.olga, world.orgA);
  seenQueries.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("GET /api/catalog/variants/options", () => {
  it("finds variants of the organization and reads in its scope", async () => {
    const response = await get(`?query=cable&organizationId=${world.orgB}`);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      options: [{ value: cable, label: "A1 · Cable, 10 m" }],
      hasMore: false,
    });
    expect(scopesOf("ProductVariant.findMany")).toEqual([world.orgA]);
  });

  it.each(["", "?query=", "?query=%20", "?query=a%00b"])(
    "gives the first variants for the address %j",
    async (search) => {
      const response = await get(search);

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        options: [
          { value: cable, label: "A1 · Cable, 10 m" },
          { value: pipe, label: "P1 · Pipe" },
        ],
        hasMore: false,
      });
    },
  );

  it("gives a superadmin in service mode only the variants of B", async () => {
    await signInAs(world.support, world.orgB);

    expect(await (await get()).json()).toMatchObject({
      options: [{ label: "A1 · Cable B" }],
    });
  });

  it.each([
    ["a visitor without a session", async () => signOut(), 401, "unauthorized"],
    [
      "a member without the right to see the catalog",
      () => signInAs(world.marek, world.orgA),
      403,
      "forbidden",
    ],
    [
      "a person of A whose session names B",
      () => signInAs(world.olga, world.orgB),
      403,
      "forbidden",
    ],
  ])("refuses %s and reads nothing", async (_name, enter, status, error) => {
    await enter();

    const response = await get("?query=cable");

    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error });
    expect(scopesOf("ProductVariant.findMany")).toEqual([]);
  });
});
