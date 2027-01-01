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
  SAVED_AT,
  seedCustomer,
  seedGroup,
  seedPriceList,
  seedProduct,
  signInAs,
  signOut,
  UNKNOWN_ID,
  type World,
} from "@/features/catalog/__tests__/catalog-fixture";
import { prisma } from "@/shared/lib/prisma";
import { seenQueries } from "@/test/integration/query-scopes";
import { GET } from "../route";

let world: World;
let variant: string;
let list: string;

function get(fields: Record<string, string> = {}): Promise<Response> {
  const search = new URLSearchParams({
    currency: "PLN",
    day: "2027-03-15",
    variantId: variant,
    quantity: "5",
    ...fields,
  });
  return GET(new Request(`http://localhost/api/catalog/price?${search}`));
}

function catalogScopes(): (string | null)[] {
  return seenQueries
    .filter(({ query }) => /^(Price|Product|Company)/.test(query))
    .map(({ organizationId }) => organizationId);
}

async function expectRefusal(
  response: Response,
  status: number,
  error: string,
): Promise<void> {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ error });
}

beforeEach(async () => {
  world = await createWorld();
  const { variantIds } = await seedProduct(world.orgA, world.inA, "Cable", [
    { code: "A1" },
  ]);
  variant = variantIds[0] ?? "";
  list = await seedPriceList(world.orgA, "Standard", {
    prices: [[variant, "0", "20.00"]],
  });
  await signInAs(world.olga, world.orgA);
  seenQueries.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("GET /api/catalog/price", () => {
  it("gives the price for everyone and reads in the scope of the organization", async () => {
    const response = await get();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      status: "priced",
      unitPrice: "20",
      priceListId: list,
      priceListName: "Standard",
    });
    expect(new Set(catalogScopes())).toEqual(new Set([world.orgA]));
  });

  it("gives the price of the group of the customer", async () => {
    const group = await seedGroup(world.orgA, "Wholesale", "wholesale");
    const companyId = await seedCustomer(world.orgA, "Northwind", {
      groupId: group,
    });
    await seedPriceList(world.orgA, "Wholesale", {
      forEveryone: false,
      groupIds: [group],
      prices: [[variant, "0", "15"]],
    });

    expect(await (await get({ companyId })).json()).toMatchObject({
      unitPrice: "15",
    });
    expect(await (await get()).json()).toMatchObject({ unitPrice: "20" });
  });

  it("answers 200 also without a price or a product", async () => {
    const unpriced = await get({ currency: "EUR" });
    const unknown = await get({ variantId: UNKNOWN_ID });

    expect(unpriced.status).toBe(200);
    expect(await unpriced.json()).toEqual({ status: "no-price" });
    expect(unknown.status).toBe(200);
    expect(await unknown.json()).toEqual({ status: "not-found" });
  });

  it("answers 422 with the code of the refusal", async () => {
    const foreign = await seedCustomer(world.orgB, "Foreign");

    await expectRefusal(
      await get({ quantity: "1.25" }),
      422,
      "catalog.invalid-quantity",
    );
    await expectRefusal(
      await get({ companyId: foreign }),
      422,
      "contacts.company-not-found",
    );
    await expectRefusal(
      await get({ day: "15.03.2027" }),
      422,
      "core.invalid-input",
    );
    await expectRefusal(
      await get({ companyId: "" }),
      422,
      "core.invalid-input",
    );
  });

  it("does not take the organization from the address", async () => {
    const { variantIds } = await seedProduct(world.orgB, world.inB, "Pipe", [
      { code: "P1" },
    ]);
    await seedPriceList(world.orgB, "Foreign", {
      prices: [[variantIds[0] ?? "", "0", "1"]],
    });

    const response = await get({
      organizationId: world.orgB,
      variantId: variantIds[0] ?? "",
    });

    expect(await response.json()).toEqual({ status: "not-found" });
  });

  it("does not hide a failure of the database as a refusal", async () => {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE catalog_price_lists RENAME TO catalog_price_lists_away",
    );
    try {
      await expect(get()).rejects.toMatchObject({ code: "P2021" });
    } finally {
      await prisma.$executeRawUnsafe(
        "ALTER TABLE catalog_price_lists_away RENAME TO catalog_price_lists",
      );
    }
  });

  it("answers 401 without a session and reads nothing", async () => {
    signOut();

    await expectRefusal(await get(), 401, "unauthorized");
    expect(catalogScopes()).toEqual([]);
  });

  it("answers 403 to a member without the right to see the catalog", async () => {
    await signInAs(world.marek, world.orgA);

    await expectRefusal(await get(), 403, "forbidden");
    expect(catalogScopes()).toEqual([]);
  });

  it("answers 403 to a person of A whose session names B", async () => {
    await signInAs(world.olga, world.orgB);

    await expectRefusal(await get(), 403, "forbidden");
    expect(catalogScopes()).toEqual([]);
  });

  it("does not use a list from the archive", async () => {
    await seedPriceList(world.orgA, "Former", {
      validFrom: "2027-03-01",
      archivedAt: SAVED_AT,
      prices: [[variant, "0", "1"]],
    });

    expect(await (await get()).json()).toMatchObject({ unitPrice: "20" });
  });
});
