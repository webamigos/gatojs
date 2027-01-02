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

vi.mock("@/gato.config", async () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: (await import("./cost-roles-fixture")).COST_ROLES,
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
import { setCostsCommand } from "../services/commands/set-costs-command";
import {
  audits,
  createWorld,
  DENIED,
  forgetTraces,
  giveRole,
  INVALID_INPUT,
  NOT_FOUND,
  NOW,
  received,
  recordTraces,
  SAVED_AT,
  SAVED_VERSION,
  seedProduct,
  seedSettings,
  signInAs,
  storedCatalog,
  UNKNOWN_ID,
  VARIANT_NOT_FOUND,
  type World,
} from "./catalog-fixture";
import { COST_CURRENCY_NEEDED, seedCosts } from "./costs-fixture";

let world: World;
let product: string;
let first: string;
let second: string;
let archived: string;

function save(fields: object = {}) {
  return setCostsCommand({
    productId: product,
    version: SAVED_VERSION,
    minMarginPercent: "25",
    variants: [{ variantId: first, cost: "81" }],
    ...fields,
  });
}

async function expectRefused(
  attempt: () => Promise<unknown>,
  refusal: object,
): Promise<void> {
  const before = await storedCatalog();
  expect(await attempt()).toEqual(refusal);
  expect(await storedCatalog()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  const cable = await seedProduct(world.orgA, world.inA, "Cable", [
    { code: "A1", name: "10 m" },
    { code: "A2", name: "20 m" },
    { code: "A3", name: "30 m", archivedAt: SAVED_AT },
  ]);
  product = cable.id;
  [first, second, archived] = cable.variantIds as [string, string, string];
  await seedCosts(world.orgA, product, {
    minimum: "20",
    costs: [
      [first, "80"],
      [archived, "55"],
    ],
  });
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("costs without a currency in the settings", () => {
  it("are refused, and the settings of another organization do not help", async () => {
    await seedSettings(world.orgB);

    await expectRefused(() => save(), COST_CURRENCY_NEEDED);
  });
});

describe("costs that are refused", () => {
  beforeEach(() => seedSettings(world.orgA));

  it("are right without the mistakes below", async () => {
    expect(await save()).toEqual({ success: true });
  });

  it.each([
    ["an archived product", "A"],
    ["a product of another organization", "B"],
  ])("are of %s", async (_name, owner) => {
    const other = await seedProduct(
      owner === "A" ? world.orgA : world.orgB,
      owner === "A" ? world.inA : world.inB,
      "Old",
      [{ code: "O1" }],
      owner === "A" ? { archivedAt: SAVED_AT } : {},
    );
    await seedCosts(owner === "A" ? world.orgA : world.orgB, other.id, {
      minimum: "20",
    });

    const [variantId] = other.variantIds;
    for (const version of [SAVED_VERSION, null]) {
      for (const variants of [[], [{ variantId, cost: "1" }]]) {
        await expectRefused(
          () => save({ productId: other.id, version, variants }),
          NOT_FOUND,
        );
      }
    }
  });

  it("are of an unknown product", async () => {
    await expectRefused(
      () => save({ productId: UNKNOWN_ID, version: null, variants: [] }),
      NOT_FOUND,
    );
  });

  it.each([
    ["an archived variant", async () => archived],
    ["an unknown variant", async () => UNKNOWN_ID],
    [
      "a variant of another product",
      async () =>
        (await seedProduct(world.orgA, world.inA, "Tube", [{ code: "T1" }]))
          .variantIds[0],
    ],
    [
      "a variant of another organization",
      async () =>
        (await seedProduct(world.orgB, world.inB, "Tube", [{ code: "T1" }]))
          .variantIds[0],
    ],
  ])("have %s next to a right one", async (_name, variant) => {
    const variantId = await variant();

    for (const cost of ["5", ""]) {
      await expectRefused(
        () =>
          save({
            variants: [
              { variantId: first, cost: "81" },
              { variantId, cost },
            ],
          }),
        VARIANT_NOT_FOUND,
      );
    }
  });

  it.each([
    "-1",
    "-0.0001",
    "1.00001",
    "1000000000000000",
    "1,5",
    "1e3",
    "abc",
    " ",
    5,
    undefined,
  ])("have the wrong cost %j next to a right one", async (cost) => {
    await expectRefused(
      () =>
        save({
          variants: [
            { variantId: first, cost: "81" },
            { variantId: second, cost },
          ],
        }),
      INVALID_INPUT,
    );
  });

  it.each(["100", "-1", "99.991", "abc", 20, undefined])(
    "have the wrong lowest margin %j",
    async (minMarginPercent) => {
      await expectRefused(() => save({ minMarginPercent }), INVALID_INPUT);
    },
  );

  it("have one variant twice, also in another form of its id", async () => {
    for (const again of [first, first.toUpperCase()]) {
      await expectRefused(
        () =>
          save({
            variants: [
              { variantId: first, cost: "81" },
              { variantId: again, cost: "82" },
            ],
          }),
        INVALID_INPUT,
      );
    }
  });

  it.each([
    { version: "yesterday" },
    { version: undefined },
    { productId: "A1" },
  ])("have the wrong field %j", async (fields) => {
    await expectRefused(() => save(fields), INVALID_INPUT);
  });
});

describe("the person who saves costs", () => {
  beforeEach(async () => {
    await seedSettings(world.orgA);
    await signInAs(world.marek, world.orgA);
  });

  it.each([
    ["pricer", "may change prices and not see costs"],
    ["auditor", "may see costs and not change prices"],
  ])("is not the %s, who %s", async (role) => {
    await giveRole(world.marek, world.orgA, role);

    await expectRefused(() => save(), DENIED);
    await expectRefused(
      () => save({ productId: UNKNOWN_ID, version: null }),
      DENIED,
    );
  });

  it("is one with both rights", async () => {
    await giveRole(world.marek, world.orgA, "accountant");

    expect(await save()).toEqual({ success: true });
    expect(audits).toMatchObject([{ actorUserId: world.marek.id }]);
  });
});
