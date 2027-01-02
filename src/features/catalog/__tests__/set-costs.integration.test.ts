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
import { setCostsCommand } from "../services/commands/set-costs-command";
import { getCostsQuery } from "../services/queries/get-costs-query";
import {
  audits,
  createWorld,
  forgetTraces,
  NEW_VERSION,
  NOW,
  received,
  RECORD_CHANGED,
  recordTraces,
  SAVED_AT,
  SAVED_VERSION,
  seedProduct,
  seedSettings,
  sentEvents,
  signInAs,
  storedProduct,
  type World,
} from "./catalog-fixture";
import {
  secretsIn,
  seedCosts,
  storedCosts,
  storedMinimum,
  wholeText,
} from "./costs-fixture";

let world: World;
let product: string;
let first: string;
let second: string;
let archived: string;
let foreign: { id: string; variantIds: string[] };

const cost = (variantId: string, amount: string | null) => ({
  variantId,
  cost: amount,
});

function save(variants: object[], fields: object = {}) {
  return setCostsCommand({
    productId: product,
    version: SAVED_VERSION,
    minMarginPercent: "20",
    variants,
    ...fields,
  });
}

const version = async () => (await getCostsQuery(product))?.version;

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  await seedSettings(world.orgA);
  const cable = await seedProduct(world.orgA, world.inA, "Cable", [
    { code: "A1", name: "10 m" },
    { code: "A2", name: "20 m" },
    { code: "A3", name: "30 m", archivedAt: SAVED_AT },
  ]);
  product = cable.id;
  [first, second, archived] = cable.variantIds as [string, string, string];
  foreign = await seedProduct(world.orgB, world.inB, "Cable", [{ code: "A1" }]);
  await seedCosts(world.orgB, foreign.id, {
    minimum: "15",
    costs: [[foreign.variantIds[0] ?? "", "60"]],
  });
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the first save of costs", () => {
  it("has no version before, and gives one", async () => {
    expect(await version()).toBeNull();

    expect(
      await save([cost(first, "80.00"), cost(second, "7331.4242")], {
        version: null,
      }),
    ).toEqual({ success: true });

    expect(await version()).toBe(NEW_VERSION);
    expect(await storedCosts(world.orgA)).toEqual({
      [first]: "80",
      [second]: "7331.4242",
    });
    expect(await storedMinimum(product)).toBe("20");
  });

  it("does not make an open form of the product old", async () => {
    expect(await save([cost(first, "80")], { version: null })).toEqual({
      success: true,
    });

    expect(await storedProduct(product)).toMatchObject({ updatedAt: SAVED_AT });
  });

  it("refuses a version that nobody gave", async () => {
    expect(await save([cost(first, "80")])).toEqual(RECORD_CHANGED);
    expect(await storedCosts(world.orgA)).toEqual({});
    expect(await storedMinimum(product)).toBeNull();
  });

  it("without any value writes nothing and sends nothing", async () => {
    expect(
      await save([cost(first, ""), cost(second, null)], {
        version: null,
        minMarginPercent: "",
      }),
    ).toEqual({ success: true });

    expect(await version()).toBeNull();
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it("of two people at the same time succeeds once", async () => {
    const results = await Promise.all([
      save([cost(first, "80")], { version: null, minMarginPercent: "20" }),
      save([cost(first, "70")], { version: null, minMarginPercent: "30" }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([RECORD_CHANGED]);
    expect([
      await storedCosts(world.orgA),
      await storedMinimum(product),
    ]).toEqual(
      results[0]?.success
        ? [{ [first]: "80" }, "20"]
        : [{ [first]: "70" }, "30"],
    );
    expect(received).toHaveLength(1);
  });
});

describe("saved costs", () => {
  beforeEach(() =>
    seedCosts(world.orgA, product, {
      minimum: "20",
      costs: [
        [first, "80"],
        [second, "90"],
        [archived, "55"],
      ],
    }),
  );

  it("change only for the variants that are named, and another organization keeps its own", async () => {
    expect(await save([cost(first, "81.5")])).toEqual({ success: true });

    expect(await storedCosts(world.orgA)).toEqual({
      [first]: "81.5",
      [second]: "90",
      [archived]: "55",
    });
    expect(await storedCosts(world.orgB)).toEqual({
      [foreign.variantIds[0] ?? ""]: "60",
    });
    expect(await storedMinimum(foreign.id)).toBe("15");
    expect(await version()).toBe(NEW_VERSION);
  });

  it.each(["", null])("are removed with %j", async (empty) => {
    expect(
      await save([cost(first, empty)], { minMarginPercent: empty }),
    ).toEqual({ success: true });

    expect(await storedCosts(world.orgA)).toEqual({
      [second]: "90",
      [archived]: "55",
    });
    expect(await storedMinimum(product)).toBeNull();
    expect(sentEvents()).toEqual([
      { name: "catalog.costs-changed", payload: { productId: product } },
    ]);
    expect(await version()).toBe(NEW_VERSION);
  });

  it("can be 0, which is a cost, and so can the lowest margin", async () => {
    expect(await save([cost(first, "0")], { minMarginPercent: "0" })).toEqual({
      success: true,
    });

    expect(await storedCosts(world.orgA)).toMatchObject({ [first]: "0" });
    expect(await storedMinimum(product)).toBe("0");
    expect(await getCostsQuery(product)).toMatchObject({
      minMarginPercent: "0",
      variants: [{ cost: "0" }, { cost: "90" }],
    });
  });

  it.each([
    ["an equal form of the numbers", "80.0000", "20.00"],
    ["the same text", "80", "20"],
  ])(
    "that are the same, in %s, keep the version and send nothing",
    async (_name, amount, minMarginPercent) => {
      expect(await save([cost(first, amount)], { minMarginPercent })).toEqual({
        success: true,
      });

      expect(await version()).toBe(SAVED_VERSION);
      expect(received).toEqual([]);
      expect(audits).toEqual([]);
    },
  );

  it("with only another lowest margin have a new version and an event", async () => {
    expect(await save([], { minMarginPercent: "37.91" })).toEqual({
      success: true,
    });

    expect(await storedMinimum(product)).toBe("37.91");
    expect(await version()).toBe(NEW_VERSION);
    expect(received).toHaveLength(1);
    expect(audits).toHaveLength(1);
  });

  it("are saved with one event when only one of two sent costs is another", async () => {
    expect(await save([cost(first, "80"), cost(second, "91")])).toEqual({
      success: true,
    });

    expect(await storedCosts(world.orgA)).toEqual({
      [first]: "80",
      [second]: "91",
      [archived]: "55",
    });
    expect(await storedMinimum(product)).toBe("20");
    expect(await version()).toBe(NEW_VERSION);
    expect(sentEvents()).toEqual([
      { name: "catalog.costs-changed", payload: { productId: product } },
    ]);
  });

  it("are told in an event and logged without any amount", async () => {
    await save([cost(first, "7331.4242"), cost(second, "90")], {
      minMarginPercent: "37.91",
    });

    expect(received).toEqual([
      expect.objectContaining({
        name: "catalog.costs-changed",
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        serviceMode: false,
      }),
    ]);
    expect(received[0]?.payload).toStrictEqual({ productId: product });
    expect(audits).toEqual([
      expect.objectContaining({
        action: "catalog.costs-changed",
        entityType: "catalog.product",
        entityId: product,
        organizationId: world.orgA,
        actorUserId: world.olga.id,
      }),
    ]);
    expect(audits[0]).not.toHaveProperty("oldData");
    expect(audits[0]).not.toHaveProperty("newData");
    expect(secretsIn(wholeText([received, audits]))).toEqual([]);
  });

  it.each([null, "2027-03-01T08:59:59.999Z"])(
    "are refused with the old version %j, also without a change",
    async (old) => {
      expect(await save([cost(first, "1")], { version: old })).toEqual(
        RECORD_CHANGED,
      );
      expect(await save([cost(first, "80")], { version: old })).toEqual(
        RECORD_CHANGED,
      );
      expect(await storedCosts(world.orgA)).toMatchObject({ [first]: "80" });
      expect(received).toEqual([]);
    },
  );

  it("are saved one after another with the version that came back", async () => {
    await save([cost(first, "81")]);

    expect(await save([cost(first, "82")])).toEqual(RECORD_CHANGED);
    expect(await save([cost(first, "82")], { version: NEW_VERSION })).toEqual({
      success: true,
    });
    expect(await storedCosts(world.orgA)).toMatchObject({ [first]: "82" });
  });

  it("of two people at the same time are never a mix", async () => {
    const results = await Promise.all([
      save([cost(first, "1")], { minMarginPercent: "11" }),
      save([cost(second, "2")], { minMarginPercent: "12" }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([RECORD_CHANGED]);
    expect([
      await storedCosts(world.orgA),
      await storedMinimum(product),
    ]).toEqual(
      results[0]?.success
        ? [{ [first]: "1", [second]: "90", [archived]: "55" }, "11"]
        : [{ [first]: "80", [second]: "2", [archived]: "55" }, "12"],
    );
    expect(received).toHaveLength(1);
    expect(audits).toHaveLength(1);
  });
});
