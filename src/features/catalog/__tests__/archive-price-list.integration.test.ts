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
import { archivePriceListCommand } from "../services/commands/archive-price-list-command";
import { restorePriceListCommand } from "../services/commands/restore-price-list-command";
import { previewPriceQuery } from "../services/queries/preview-price-query";
import {
  ALREADY_ARCHIVED,
  audits,
  createWorld,
  forgetTraces,
  NOT_ARCHIVED,
  NOT_FOUND,
  NOW,
  recordTraces,
  seedGroup,
  seedPriceList,
  seedProduct,
  sentEvents,
  signInAs,
  storedGroupIds,
  storedPriceList,
  storedPrices,
  UNKNOWN_ID,
  type World,
} from "./catalog-fixture";

let world: World;
let variant: string;
let group: string;
let list: string;

function price() {
  return previewPriceQuery({
    companyId: null,
    currency: "PLN",
    day: "2027-03-15",
    variantId: variant,
    quantity: "1",
  });
}

function entryOf(action: string) {
  return expect.objectContaining({
    action,
    entityType: "catalog.price-list",
    entityId: list,
    organizationId: world.orgA,
    actorUserId: world.olga.id,
  });
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  const { variantIds } = await seedProduct(world.orgA, world.inA, "Cable", [
    { code: "A1" },
  ]);
  variant = variantIds[0] ?? "";
  group = await seedGroup(world.orgA, "Wholesale", "wholesale");
  await seedPriceList(world.orgA, "Standard", {
    prices: [[variant, "0", "20"]],
  });
  list = await seedPriceList(world.orgA, "Spring", {
    groupIds: [group],
    validFrom: "2027-03-01",
    prices: [[variant, "0", "18"]],
  });
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a price list in the archive", () => {
  it("is archived once, keeps its prices and gives none of them", async () => {
    expect(await price()).toMatchObject({ unitPrice: "18" });

    expect(await archivePriceListCommand({ recordId: list })).toEqual({
      success: true,
      data: { recordId: list },
    });
    expect(await archivePriceListCommand({ recordId: list })).toEqual(
      ALREADY_ARCHIVED,
    );

    expect(await storedPriceList(list)).toMatchObject({
      name: "Spring",
      archivedAt: NOW,
      archivedById: world.olga.id,
    });
    expect(await storedPrices(list)).toEqual([[variant, "0", "18"]]);
    expect(await storedGroupIds(list)).toEqual([group]);
    expect(await price()).toMatchObject({ unitPrice: "20" });
    expect(sentEvents()).toEqual([
      { name: "catalog.price-list-archived", payload: { recordId: list } },
    ]);
    expect(audits).toEqual([entryOf("record.archived")]);
  });

  it("comes back once and gives its prices again", async () => {
    await archivePriceListCommand({ recordId: list });
    forgetTraces();

    expect(await restorePriceListCommand({ recordId: list })).toEqual({
      success: true,
      data: { recordId: list },
    });
    expect(await restorePriceListCommand({ recordId: list })).toEqual(
      NOT_ARCHIVED,
    );

    expect(await storedPriceList(list)).toMatchObject({
      archivedAt: null,
      archivedById: null,
    });
    expect(await price()).toMatchObject({ unitPrice: "18" });
    expect(sentEvents()).toEqual([
      { name: "catalog.price-list-restored", payload: { recordId: list } },
    ]);
    expect(audits).toEqual([entryOf("record.restored")]);
  });

  it("is not found when it is unknown", async () => {
    expect(await archivePriceListCommand({ recordId: UNKNOWN_ID })).toEqual(
      NOT_FOUND,
    );
    expect(await restorePriceListCommand({ recordId: UNKNOWN_ID })).toEqual(
      NOT_FOUND,
    );
    expect(audits).toEqual([]);
  });
});
