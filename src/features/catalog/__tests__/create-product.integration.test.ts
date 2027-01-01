import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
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
import { createProductCommand } from "../services/commands/create-product-command";
import {
  audits,
  CODE_TAKEN,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  NOW,
  received,
  recordTraces,
  SAVED_AT,
  seedProduct,
  seedTaxRate,
  sentEvents,
  signInAs,
  storedCatalog,
  storedCodes,
  storedProduct,
  storedVariants,
  TAX_RATE_NOT_FOUND,
  UNIT_NOT_FOUND,
  UNKNOWN_ID,
  type World,
} from "./catalog-fixture";

let world: World;

function create(fields: object = {}) {
  return createProductCommand({
    name: " Cable ",
    description: " Copper ",
    unitId: world.inA.pcs,
    taxRateId: world.inA.standard,
    variants: [{ code: " ab-1 ", name: "" }],
    ...fields,
  });
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a new product", () => {
  it("is saved with one variant without a name", async () => {
    const result = await create();

    expect(result).toEqual({ success: true, data: { id: expect.any(String) } });
    const id = result.data?.id ?? "";
    expect(await storedProduct(id)).toMatchObject({
      organizationId: world.orgA,
      name: "Cable",
      description: "Copper",
      unitId: world.inA.pcs,
      taxRateId: world.inA.standard,
      archivedAt: null,
    });
    expect(await storedVariants(id)).toEqual([
      expect.objectContaining({
        organizationId: world.orgA,
        code: "ab-1",
        codeKey: "AB-1",
        name: null,
        archivedAt: null,
      }),
    ]);
  });

  it("sends an event with only the id and writes one entry of the log", async () => {
    const id = (await create()).data?.id;

    expect(sentEvents()).toEqual([
      { name: "catalog.product-created", payload: { productId: id } },
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "catalog.product-created",
        entityType: "catalog.product",
        entityId: id,
        organizationId: world.orgA,
        actorUserId: world.olga.id,
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toMatch(/cable|copper/i);
  });

  it("keeps the order of its variants and no empty description", async () => {
    const result = await create({
      description: "",
      variants: [
        { code: "C", name: "30 m" },
        { code: "A", name: "10 m" },
        { code: "B", name: "20 m" },
      ],
    });

    expect(result).toMatchObject({ success: true });
    const id = result.data?.id ?? "";
    expect(await storedCodes(id)).toEqual(["C", "A", "B"]);
    expect(await storedProduct(id)).toMatchObject({ description: null });
  });
});

describe("a new product with null for an empty text", () => {
  it("is saved without a description and a name of the variant", async () => {
    const result = await create({
      description: null,
      variants: [{ code: "A1", name: null }],
    });

    expect(result).toEqual({ success: true, data: { id: expect.any(String) } });
    const id = result.data?.id ?? "";
    expect(await storedProduct(id)).toMatchObject({ description: null });
    expect(await storedVariants(id)).toMatchObject([
      { code: "A1", name: null },
    ]);
  });
});

describe("the code of a new product", () => {
  async function expectTaken(variants: object[]): Promise<void> {
    const before = await storedCatalog();
    expect(await create({ variants })).toEqual(CODE_TAKEN);
    expect(await storedCatalog()).toEqual(before);
    expect(received).toEqual([]);
  }

  it("must not belong to another product, a variant of the archive or an archived product", async () => {
    await seedProduct(world.orgA, world.inA, "Other", [
      { code: "AB-1" },
      { code: "AB-2", archivedAt: SAVED_AT },
    ]);
    await seedProduct(world.orgA, world.inA, "Old", [{ code: "AB-3" }], {
      archivedAt: SAVED_AT,
    });

    await expectTaken([{ code: "ab-1", name: "" }]);
    await expectTaken([{ code: " Ab-2", name: "" }]);
    await expectTaken([
      { code: "NEW", name: "10 m" },
      { code: "ab-3", name: "20 m" },
    ]);
  });

  it("must not be twice in one form", async () => {
    await expectTaken([
      { code: "A1", name: "10 m" },
      { code: "a1 ", name: "20 m" },
    ]);
  });

  it("can be the one of a product of another organization", async () => {
    await seedProduct(world.orgB, world.inB, "Foreign", [{ code: "AB-1" }]);

    expect(await create()).toMatchObject({ success: true });
  });

  it("taken by two people at the same time goes to one of them", async () => {
    const results = await Promise.all([create(), create()]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([CODE_TAKEN]);
    expect(received).toHaveLength(1);
  });
});

describe("a new product that is refused", () => {
  it.each([
    ["a unit of B", "unitId", () => world.inB.pcs, UNIT_NOT_FOUND],
    ["an unknown unit", "unitId", () => UNKNOWN_ID, UNIT_NOT_FOUND],
    ["a rate of B", "taxRateId", () => world.inB.standard, TAX_RATE_NOT_FOUND],
    ["an unknown rate", "taxRateId", () => UNKNOWN_ID, TAX_RATE_NOT_FOUND],
    [
      "an archived rate",
      "taxRateId",
      () => seedTaxRate(world.orgA, "Old", "22", { archivedAt: SAVED_AT }),
      TAX_RATE_NOT_FOUND,
    ],
  ])("has %s", async (_name, field, id, refusal) => {
    expect(await create({ [field]: await id() })).toEqual(refusal);
    expect(await storedCatalog(world.orgA)).toMatchObject({
      products: [],
      variants: [],
    });
    expect(received).toEqual([]);
  });

  it("has a variant without a name next to another one", async () => {
    expect(
      await create({
        variants: [
          { code: "A", name: "10 m" },
          { code: "B", name: " " },
        ],
      }),
    ).toEqual(INVALID_INPUT);
    expect(await storedCatalog(world.orgA)).toMatchObject({ products: [] });
  });
});
