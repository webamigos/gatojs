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
import { archiveProductCommand } from "../services/commands/archive-product-command";
import { restoreProductCommand } from "../services/commands/restore-product-command";
import {
  ALREADY_ARCHIVED,
  audits,
  createWorld,
  forgetTraces,
  NOT_ARCHIVED,
  NOW,
  recordTraces,
  SAVED_AT,
  seedProduct,
  sentEvents,
  signInAs,
  storedProduct,
  storedVariants,
  type World,
} from "./catalog-fixture";

let world: World;
let product: string;

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  product = (
    await seedProduct(world.orgA, world.inA, "Cable", [
      { code: "A1", name: "10 m" },
      { code: "A2", name: "20 m", archivedAt: SAVED_AT },
    ])
  ).id;
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function entryOf(action: string) {
  return expect.objectContaining({
    action,
    entityType: "catalog.product",
    entityId: product,
    organizationId: world.orgA,
    actorUserId: world.olga.id,
  });
}

describe("a product in the archive", () => {
  it("is archived once and keeps its variants as they were", async () => {
    expect(await archiveProductCommand({ recordId: product })).toEqual({
      success: true,
      data: { recordId: product },
    });
    expect(await archiveProductCommand({ recordId: product })).toEqual(
      ALREADY_ARCHIVED,
    );

    expect(await storedProduct(product)).toMatchObject({
      name: "Cable",
      archivedAt: NOW,
      archivedById: world.olga.id,
    });
    expect(
      (await storedVariants(product)).map(({ archivedAt }) => archivedAt),
    ).toEqual([null, SAVED_AT]);
    expect(sentEvents()).toEqual([
      { name: "catalog.product-archived", payload: { recordId: product } },
    ]);
    expect(audits).toEqual([entryOf("record.archived")]);
  });

  it("comes back once with the same variants", async () => {
    await archiveProductCommand({ recordId: product });
    forgetTraces();

    expect(await restoreProductCommand({ recordId: product })).toEqual({
      success: true,
      data: { recordId: product },
    });
    expect(await restoreProductCommand({ recordId: product })).toEqual(
      NOT_ARCHIVED,
    );

    expect(await storedProduct(product)).toMatchObject({
      archivedAt: null,
      archivedById: null,
    });
    expect(
      (await storedVariants(product)).map(({ archivedAt }) => archivedAt),
    ).toEqual([null, SAVED_AT]);
    expect(sentEvents()).toEqual([
      { name: "catalog.product-restored", payload: { recordId: product } },
    ]);
    expect(audits).toEqual([entryOf("record.restored")]);
  });
});
