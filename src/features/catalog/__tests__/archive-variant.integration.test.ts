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
import { archiveVariantCommand } from "../services/commands/archive-variant-command";
import { restoreVariantCommand } from "../services/commands/restore-variant-command";
import {
  ALREADY_ARCHIVED,
  audits,
  createWorld,
  forgetTraces,
  LAST_VARIANT,
  NOT_ARCHIVED,
  NOT_FOUND,
  NOW,
  received,
  RECORD_CHANGED,
  recordTraces,
  SAVED_AT,
  SAVED_VERSION,
  seedProduct,
  sentEvents,
  signInAs,
  storedCatalog,
  storedProduct,
  storedVariants,
  VARIANT_UNNAMED,
  type SeededVariant,
  type World,
} from "./catalog-fixture";

let world: World;

function seed(variants: SeededVariant[], fields: { archivedAt?: Date } = {}) {
  return seedProduct(world.orgA, world.inA, "Cable", variants, fields);
}

async function activeCodes(product: string): Promise<string[]> {
  return (await storedVariants(product))
    .filter(({ archivedAt }) => archivedAt === null)
    .map(({ code }) => code);
}

function saveForm(id: string, variants: object[]) {
  return updateProductCommand({
    id,
    version: SAVED_VERSION,
    name: "Wire",
    description: "",
    unitId: world.inA.pcs,
    taxRateId: world.inA.standard,
    variants,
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

describe("an archived variant", () => {
  it("leaves the others, and a form opened before is refused", async () => {
    const { id, variantIds } = await seed([
      { code: "A1", name: "10 m" },
      { code: "A2", name: "20 m" },
    ]);
    const [recordId, left] = variantIds;

    expect(await archiveVariantCommand({ recordId })).toEqual({
      success: true,
      data: { recordId },
    });

    expect(await activeCodes(id)).toEqual(["A2"]);
    expect(sentEvents()).toEqual([
      { name: "catalog.variant-archived", payload: { recordId } },
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "record.archived",
        entityType: "catalog.variant",
        entityId: recordId,
        actorUserId: world.olga.id,
      }),
    ]);
    expect(await storedProduct(id)).toMatchObject({ updatedAt: NOW });
    expect(
      await saveForm(id, [{ id: left, code: "A2", name: "20 m" }]),
    ).toEqual(RECORD_CHANGED);
    expect(await archiveVariantCommand({ recordId })).toEqual(ALREADY_ARCHIVED);
  });

  it("is never the last active one", async () => {
    await seedProduct(world.orgA, world.inA, "Other", [{ code: "B1" }]);
    const { variantIds } = await seed([
      { code: "A1", name: "10 m" },
      { code: "A2", name: "20 m", archivedAt: SAVED_AT },
    ]);
    const before = await storedCatalog();

    expect(await archiveVariantCommand({ recordId: variantIds[0] })).toEqual(
      LAST_VARIANT,
    );
    expect(await storedCatalog()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it("is one of two that two people archive at the same time", async () => {
    const { id, variantIds } = await seed([
      { code: "A1", name: "10 m" },
      { code: "A2", name: "20 m" },
    ]);

    const results = await Promise.all(
      variantIds.map((recordId) => archiveVariantCommand({ recordId })),
    );

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([LAST_VARIANT]);
    expect(await activeCodes(id)).toHaveLength(1);
    expect(received).toHaveLength(1);
  });

  it("is not found in an archived product", async () => {
    const { variantIds } = await seed(
      [
        { code: "A1", name: "10 m" },
        { code: "A2", name: "20 m" },
      ],
      { archivedAt: SAVED_AT },
    );
    const before = await storedCatalog();

    expect(await archiveVariantCommand({ recordId: variantIds[0] })).toEqual(
      NOT_FOUND,
    );
    expect(await storedCatalog()).toEqual(before);
    expect(received).toEqual([]);
  });
});

describe("a restored variant", () => {
  it("is active again, and a form opened before is refused", async () => {
    const { id, variantIds } = await seed([
      { code: "A1", name: "10 m" },
      { code: "A2", name: "20 m", archivedAt: SAVED_AT },
    ]);
    const recordId = variantIds[1];

    expect(await restoreVariantCommand({ recordId })).toEqual({
      success: true,
      data: { recordId },
    });

    expect(await activeCodes(id)).toEqual(["A1", "A2"]);
    expect(sentEvents()).toEqual([
      { name: "catalog.variant-restored", payload: { recordId } },
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "record.restored",
        entityType: "catalog.variant",
        entityId: recordId,
      }),
    ]);
    expect(
      await saveForm(id, [{ id: variantIds[0], code: "A1", name: "10 m" }]),
    ).toEqual(RECORD_CHANGED);
    expect(await restoreVariantCommand({ recordId })).toEqual(NOT_ARCHIVED);
  });

  it.each<[string, SeededVariant[]]>([
    [
      "itself",
      [
        { code: "A1", name: "10 m" },
        { code: "A2", archivedAt: SAVED_AT },
      ],
    ],
    [
      "the active one",
      [{ code: "A1" }, { code: "A2", name: "20 m", archivedAt: SAVED_AT }],
    ],
  ])("is refused when %s has no name", async (_name, variants) => {
    const { variantIds } = await seed(variants);
    const before = await storedCatalog();

    expect(await restoreVariantCommand({ recordId: variantIds[1] })).toEqual(
      VARIANT_UNNAMED,
    );
    expect(await storedCatalog()).toEqual(before);
    expect(received).toEqual([]);
  });

  it("is not found in an archived product", async () => {
    const { variantIds } = await seed(
      [
        { code: "A1", name: "10 m" },
        { code: "A2", name: "20 m", archivedAt: SAVED_AT },
      ],
      { archivedAt: SAVED_AT },
    );
    const before = await storedCatalog();

    expect(await restoreVariantCommand({ recordId: variantIds[1] })).toEqual(
      NOT_FOUND,
    );
    expect(await storedCatalog()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it("needs no name when it is the only active one", async () => {
    const { id, variantIds } = await seed([
      { code: "A1", archivedAt: SAVED_AT },
    ]);

    expect(
      await restoreVariantCommand({ recordId: variantIds[0] }),
    ).toMatchObject({ success: true });
    expect(await activeCodes(id)).toEqual(["A1"]);
  });

  it("does not wait for the name of another archived one or of another product", async () => {
    await seedProduct(world.orgA, world.inA, "Other", [{ code: "B1" }]);
    const { variantIds } = await seed([
      { code: "A1", name: "10 m" },
      { code: "A2", name: "20 m", archivedAt: SAVED_AT },
      { code: "A3", archivedAt: SAVED_AT },
    ]);

    expect(
      await restoreVariantCommand({ recordId: variantIds[1] }),
    ).toMatchObject({ success: true });
  });
});
