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
import { updateProductCommand } from "../services/commands/update-product-command";
import {
  audits,
  CODE_TAKEN,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  NEW_VERSION,
  NOT_FOUND,
  NOW,
  received,
  RECORD_CHANGED,
  recordTraces,
  SAVED_AT,
  SAVED_VERSION,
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
let product: string;
let first: string;
let second: string;
let old: string;

const SAVED_CODES = ["A1", "A2", "A3"];

function rows(): { id?: string; code: string; name: string }[] {
  return [
    { id: first, code: "A1", name: "10 m" },
    { id: second, code: "A2", name: "20 m" },
  ];
}

function update(fields: object = {}) {
  return updateProductCommand({
    id: product,
    version: SAVED_VERSION,
    name: "Cable",
    description: "Copper",
    unitId: world.inA.pcs,
    taxRateId: world.inA.standard,
    variants: rows(),
    ...fields,
  });
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  const seeded = await seedProduct(
    world.orgA,
    world.inA,
    "Cable",
    [
      { code: "A1", name: "10 m" },
      { code: "A2", name: "20 m" },
      { code: "A3", name: "30 m", archivedAt: SAVED_AT },
    ],
    { description: "Copper" },
  );
  product = seeded.id;
  [first, second, old] = seeded.variantIds as [string, string, string];
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function expectNothingSaved(): Promise<void> {
  expect(await storedProduct(product)).toMatchObject({
    name: "Cable",
    unitId: world.inA.pcs,
    taxRateId: world.inA.standard,
    updatedAt: SAVED_AT,
  });
  expect(await storedCodes(product)).toEqual(SAVED_CODES);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

async function activeRows() {
  return (await storedVariants(product))
    .filter(({ archivedAt }) => archivedAt === null)
    .map(({ id, code, name }) => ({ id, code, name }));
}

describe("a changed product", () => {
  it("is saved whole, with a new variant", async () => {
    expect(
      await update({
        name: " Wire ",
        description: "",
        unitId: world.inA.hour,
        taxRateId: world.inA.reduced,
        variants: [...rows(), { code: "a4", name: "40 m" }],
      }),
    ).toEqual({ success: true });

    expect(await storedProduct(product)).toMatchObject({
      name: "Wire",
      description: null,
      unitId: world.inA.hour,
      taxRateId: world.inA.reduced,
      updatedAt: NOW,
    });
    expect(await activeRows()).toEqual([
      { id: first, code: "A1", name: "10 m" },
      { id: second, code: "A2", name: "20 m" },
      { id: expect.any(String), code: "a4", name: "40 m" },
    ]);
    expect(await storedVariants(product)).toContainEqual(
      expect.objectContaining({ id: old, code: "A3", archivedAt: SAVED_AT }),
    );
    expect(sentEvents()).toEqual([
      {
        name: "catalog.product-updated",
        payload: {
          productId: product,
          changedFields: [
            "name",
            "description",
            "unitId",
            "taxRateId",
            "variants",
          ],
        },
      },
    ]);
    expect(audits).toHaveLength(1);
    expect(JSON.stringify([received, audits])).not.toMatch(/wire|copper|40 m/i);
  });

  it("without a change keeps its version and sends nothing", async () => {
    expect(await update({ name: " Cable " })).toEqual({ success: true });
    await expectNothingSaved();
  });

  it("keeps the order of the form, also when only the order changed", async () => {
    expect(
      await update({
        variants: [{ code: "A0", name: "5 m" }, ...rows().toReversed()],
      }),
    ).toEqual({ success: true });
    expect((await activeRows()).map(({ code }) => code)).toEqual([
      "A0",
      "A2",
      "A1",
    ]);

    const [added] = await activeRows();
    await update({
      version: NEW_VERSION,
      variants: [...rows(), { id: added?.id, code: "A0", name: "5 m" }],
    });
    expect((await activeRows()).map(({ code }) => code)).toEqual([
      "A1",
      "A2",
      "A0",
    ]);
    expect(received.map(({ payload }) => payload)).toEqual([
      { productId: product, changedFields: ["variants"] },
      { productId: product, changedFields: ["variants"] },
    ]);
  });

  it("can keep a rate that was archived later, and cannot take one", async () => {
    const archived = await seedTaxRate(world.orgA, "Old", "22", {
      archivedAt: SAVED_AT,
    });
    expect(await update({ taxRateId: archived })).toEqual(TAX_RATE_NOT_FOUND);
    await expectNothingSaved();

    const { id, variantIds } = await seedProduct(
      world.orgA,
      world.inA,
      "Pipe",
      [{ code: "P1" }],
      { taxRateId: archived },
    );
    expect(
      await update({
        id,
        name: "Tube",
        taxRateId: archived,
        variants: [{ id: variantIds[0], code: "P1", name: "" }],
      }),
    ).toEqual({ success: true });
    expect(await storedProduct(id)).toMatchObject({
      name: "Tube",
      taxRateId: archived,
    });
  });
});

describe("the codes of a changed product", () => {
  it("can be swapped, changed in case and given on to a new variant", async () => {
    expect(
      await update({
        variants: [
          { id: first, code: "A2", name: "10 m" },
          { id: second, code: "a1", name: "20 m" },
        ],
      }),
    ).toEqual({ success: true });
    expect(await activeRows()).toEqual([
      { id: first, code: "A2", name: "10 m" },
      { id: second, code: "a1", name: "20 m" },
    ]);

    expect(
      await update({
        version: NEW_VERSION,
        variants: [
          { id: first, code: "A9", name: "10 m" },
          { id: second, code: "A1", name: "20 m" },
          { code: "A2", name: "30 m" },
        ],
      }),
    ).toEqual({ success: true });
    expect((await activeRows()).map(({ code }) => code)).toEqual([
      "A9",
      "A1",
      "A2",
    ]);
  });

  it.each(["a1 ", "a3", "b1"])("cannot become the taken %j", async (code) => {
    await seedProduct(world.orgA, world.inA, "Other", [{ code: "B1" }]);

    expect(
      await update({
        name: "Wire",
        variants: [
          { id: first, code: "A1", name: "10 m" },
          { id: second, code, name: "20 m" },
        ],
      }),
    ).toEqual(CODE_TAKEN);
    await expectNothingSaved();
  });
});

describe("a form that does not fit the saved product", () => {
  it("was opened before another person saved it", async () => {
    expect(await update({ name: "Wire" })).toEqual({ success: true });
    expect(await update({ name: "Tube" })).toEqual(RECORD_CHANGED);

    expect(await storedProduct(product)).toMatchObject({ name: "Wire" });
    expect(received).toHaveLength(1);
  });

  it("saved by two people at the same time is saved once", async () => {
    const results = await Promise.all([
      update({ name: "Wire" }),
      update({ name: "Tube" }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([RECORD_CHANGED]);
    expect(received).toHaveLength(1);
  });

  it.each([
    ["lacks a variant", () => rows().slice(1)],
    [
      "has an archived variant",
      () => [...rows(), { id: old, code: "A3", name: "30 m" }],
    ],
    [
      "has an archived variant in the place of an active one",
      () => [rows()[0], { id: old, code: "A3", name: "30 m" }],
    ],
    [
      "has an unknown variant",
      () => [...rows(), { id: UNKNOWN_ID, code: "A5", name: "50 m" }],
    ],
    [
      "has one variant twice",
      () => [rows()[0], { id: first, code: "A5", name: "50 m" }],
    ],
    [
      "has one variant twice next to all the others",
      () => [...rows(), { id: first, code: "A5", name: "50 m" }],
    ],
  ])("%s", async (_name, variants) => {
    expect(await update({ name: "Wire", variants: variants() })).toEqual(
      RECORD_CHANGED,
    );
    await expectNothingSaved();
  });

  it("has a variant of another product or organization", async () => {
    const other = await seedProduct(world.orgA, world.inA, "Other", [
      { code: "B1", name: "10 m" },
    ]);
    const foreign = await seedProduct(world.orgB, world.inB, "Foreign", [
      { code: "C1", name: "10 m" },
    ]);
    const before = await storedCatalog();

    for (const id of [other.variantIds[0], foreign.variantIds[0]]) {
      expect(
        await update({ variants: [...rows(), { id, code: "A5", name: "5" }] }),
      ).toEqual(RECORD_CHANGED);
    }
    expect(await storedCatalog()).toEqual(before);
    await expectNothingSaved();
  });
});

describe("a changed product that is refused", () => {
  it.each([
    ["a unit of B", "unitId", () => world.inB.pcs, UNIT_NOT_FOUND],
    ["a rate of B", "taxRateId", () => world.inB.standard, TAX_RATE_NOT_FOUND],
  ])("has %s", async (_name, field, id, refusal) => {
    expect(await update({ name: "Wire", [field]: id() })).toEqual(refusal);
    await expectNothingSaved();
  });

  it("is archived or unknown", async () => {
    const archived = await seedProduct(
      world.orgA,
      world.inA,
      "Old",
      [{ code: "O1" }],
      { archivedAt: SAVED_AT },
    );
    const before = await storedCatalog();

    for (const id of [archived.id, UNKNOWN_ID]) {
      expect(
        await update({
          id,
          variants: [{ id: archived.variantIds[0], code: "O2", name: "" }],
        }),
      ).toEqual(NOT_FOUND);
    }
    expect(await storedCatalog()).toEqual(before);
  });

  it("has a variant without a name next to another one", async () => {
    expect(
      await update({
        variants: [rows()[0], { id: second, code: "A2", name: "" }],
      }),
    ).toEqual(INVALID_INPUT);
    await expectNothingSaved();
  });
});
