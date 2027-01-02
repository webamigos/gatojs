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

import type { OrganizationAuditEvent } from "@/shared/lib/audit";
import { prisma } from "@/shared/lib/prisma";
import { setPricesCommand } from "../services/commands/set-prices-command";
import {
  audits,
  createWorld,
  DUPLICATE_STEP,
  forgetTraces,
  INVALID_INPUT,
  INVALID_QUANTITY,
  NEW_VERSION,
  NOT_FOUND,
  NOW,
  received,
  RECORD_CHANGED,
  recordTraces,
  SAVED_AT,
  SAVED_VERSION,
  seedPriceList,
  seedProduct,
  sentEvents,
  signInAs,
  storedCatalog,
  storedPriceList,
  storedPrices,
  UNKNOWN_ID,
  VARIANT_NOT_FOUND,
  type SeededPrice,
  type World,
} from "./catalog-fixture";

let world: World;
let list: string;
let otherList: string;
let first: string;
let second: string;
let archivedVariant: string;
let work: string;

type Step = [minQuantity: string, unitPrice: string];

function row(variantId: string, ...steps: Step[]) {
  return {
    variantId,
    steps: steps.map(([minQuantity, unitPrice]) => ({
      minQuantity,
      unitPrice,
    })),
  };
}

function setPrices(variants: object[], fields: object = {}) {
  return setPricesCommand({
    priceListId: list,
    version: SAVED_VERSION,
    variants,
    ...fields,
  });
}

async function pricesOf(
  variantId: string,
  priceListId = list,
): Promise<Step[]> {
  return (await storedPrices(priceListId))
    .filter(([id]) => id === variantId)
    .map(([, minQuantity, unitPrice]: SeededPrice) => [minQuantity, unitPrice]);
}

function changesIn(value: unknown): unknown[] {
  if (typeof value !== "object" || value === null) {
    return [];
  }
  return "before" in value ? [value] : Object.values(value).flatMap(changesIn);
}

function auditedChanges(): unknown[] {
  return (audits as OrganizationAuditEvent[]).flatMap(({ oldData, newData }) =>
    changesIn([oldData, newData]),
  );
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
  [first, second, archivedVariant] = cable.variantIds as [
    string,
    string,
    string,
  ];
  const service = await seedProduct(
    world.orgA,
    world.inA,
    "Work",
    [{ code: "W1" }],
    { unitId: world.inA.hour },
  );
  work = service.variantIds[0] ?? "";
  list = await seedPriceList(world.orgA, "Standard", {
    prices: [
      [first, "0", "20"],
      [first, "10", "15"],
      [second, "0", "30"],
    ],
  });
  otherList = await seedPriceList(world.orgA, "Spring", {
    prices: [[first, "0", "99"]],
  });
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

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

describe("the saved prices", () => {
  it("replace every step of the variant and leave the others", async () => {
    expect(
      await setPrices([
        row(first, ["0", "21.00"], ["10", "15"], ["100", "13.5"]),
      ]),
    ).toEqual({ success: true });

    expect(await pricesOf(first)).toEqual([
      ["0", "21"],
      ["10", "15"],
      ["100", "13.5"],
    ]);
    expect(await pricesOf(second)).toEqual([["0", "30"]]);
    expect(await pricesOf(first, otherList)).toEqual([["0", "99"]]);
    expect((await storedCatalog(world.orgA)).prices).toHaveLength(5);
    expect(await storedPriceList(list)).toMatchObject({
      name: "Standard",
      updatedAt: NOW,
    });
    expect(await storedPriceList(otherList)).toMatchObject({
      updatedAt: SAVED_AT,
    });
  });

  it("are told in an event without amounts and logged with each change", async () => {
    await setPrices([row(first, ["0", "21"], ["10", "15"], ["100", "13.5"])]);

    expect(received).toEqual([
      expect.objectContaining({
        name: "catalog.prices-changed",
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        payload: { priceListId: list, changedPrices: 2 },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "catalog.prices-changed",
        entityType: "catalog.price-list",
        entityId: list,
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        serviceMode: false,
      }),
    ]);
    const changes = auditedChanges();
    expect(changes).toHaveLength(2);
    expect(changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          variantId: first,
          minQuantity: "0",
          before: "20",
          after: "21",
        }),
        expect.objectContaining({
          variantId: first,
          minQuantity: "100",
          before: null,
          after: "13.5",
        }),
      ]),
    );
  });

  it("are logged as changed in service mode", async () => {
    await signInAs(world.support, world.orgA);

    await setPricesCommand(
      {
        priceListId: list,
        version: SAVED_VERSION,
        variants: [row(first, ["0", "21"], ["10", "15"])],
      },
      { serviceModeConfirmed: true, organizationId: world.orgA },
    );

    expect(audits).toMatchObject([
      { actorUserId: world.support.id, serviceMode: true },
    ]);
  });

  it("without steps are removed", async () => {
    expect(await setPrices([row(first)])).toEqual({ success: true });

    expect(await storedPrices(list)).toEqual([[second, "0", "30"]]);
    expect(sentEvents()).toEqual([
      {
        name: "catalog.prices-changed",
        payload: { priceListId: list, changedPrices: 2 },
      },
    ]);
    expect(auditedChanges()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          variantId: first,
          minQuantity: "0",
          before: "20",
          after: null,
        }),
        expect.objectContaining({
          variantId: first,
          minQuantity: "10",
          before: "15",
          after: null,
        }),
      ]),
    );
  });

  it("can be of several variants, each with its own unit, and can be zero", async () => {
    expect(
      await setPrices([
        row(second, ["1.5", "0"]),
        row(work, ["0", "100"], ["1.25", "0.0001"]),
      ]),
    ).toEqual({ success: true });

    expect(await pricesOf(second)).toEqual([["1.5", "0"]]);
    expect(await pricesOf(work)).toEqual([
      ["0", "100"],
      ["1.25", "0.0001"],
    ]);
    expect(await pricesOf(first)).toEqual([
      ["0", "20"],
      ["10", "15"],
    ]);
    expect(sentEvents()).toMatchObject([{ payload: { changedPrices: 4 } }]);
  });

  it("that are the same as before send nothing", async () => {
    const before = await storedPrices(list);

    expect(
      await setPrices([row(first, ["10.0", "15.00"], ["0", "20.0000"])]),
    ).toEqual({ success: true });

    expect(await storedPrices(list)).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it("can be 500 at once, and one wrong price saves none of them", async () => {
    const steps = (lastPrice: string): Step[] =>
      Array.from({ length: 500 }, (_, index) => [
        String(index),
        index === 499 ? lastPrice : "1",
      ]);

    await expectRefused(
      () => setPrices([row(first, ...steps("-1"))]),
      INVALID_INPUT,
    );

    expect(await setPrices([row(first, ...steps("2"))])).toEqual({
      success: true,
    });
    expect(await pricesOf(first)).toHaveLength(500);
    expect(sentEvents()).toMatchObject([{ payload: { changedPrices: 500 } }]);
  });
});

describe("the prices that are refused", () => {
  it.each<[string, Step[]]>([
    [
      "the same text",
      [
        ["1", "20"],
        ["1", "19"],
      ],
    ],
    [
      "the same number in another form",
      [
        ["1", "20"],
        ["1.0", "20"],
      ],
    ],
    [
      "zero twice",
      [
        ["0", "20"],
        ["5", "19"],
        ["0.000", "18"],
      ],
    ],
  ])("have one step twice: %s", async (_name, steps) => {
    await expectRefused(
      () => setPrices([row(second, ["0", "31"]), row(first, ...steps)]),
      DUPLICATE_STEP,
    );
  });

  it("do not have the same step of two variants", async () => {
    expect(
      await setPrices([row(first, ["5", "20"]), row(second, ["5", "20"])]),
    ).toEqual({ success: true });
  });

  it.each([
    ["an archived variant", () => archivedVariant],
    ["an unknown variant", () => UNKNOWN_ID],
    [
      "a variant of another organization",
      async () =>
        (await seedProduct(world.orgB, world.inB, "Cable", [{ code: "A1" }]))
          .variantIds[0] ?? "",
    ],
    [
      "a variant of an archived product",
      async () =>
        (
          await seedProduct(world.orgA, world.inA, "Old", [{ code: "O1" }], {
            archivedAt: SAVED_AT,
          })
        ).variantIds[0] ?? "",
    ],
  ])("have %s next to a right one", async (_name, variant) => {
    const id = await variant();

    await expectRefused(
      () => setPrices([row(first, ["0", "21"]), row(id, ["0", "5"])]),
      VARIANT_NOT_FOUND,
    );
    await expectRefused(
      () => setPrices([row(first, ["0", "21"]), row(id)]),
      VARIANT_NOT_FOUND,
    );
  });

  it("have a quantity that does not fit the unit of its variant", async () => {
    await expectRefused(
      () =>
        setPrices([
          row(work, ["1.25", "100"]),
          row(first, ["0", "21"], ["1.25", "20"]),
        ]),
      INVALID_QUANTITY,
    );
    await expectRefused(
      () => setPrices([row(work, ["1.001", "100"])]),
      INVALID_QUANTITY,
    );
  });

  it("are for a list that is archived or unknown", async () => {
    const archived = await seedPriceList(world.orgA, "Former", {
      archivedAt: SAVED_AT,
      prices: [[first, "0", "5"]],
    });

    for (const priceListId of [archived, UNKNOWN_ID]) {
      await expectRefused(
        () => setPrices([row(first, ["0", "21"])], { priceListId }),
        NOT_FOUND,
      );
    }
  });
});

describe("two people with the same list", () => {
  it("save one after another, and the second one is refused", async () => {
    expect(await setPrices([row(first, ["0", "21"])])).toEqual({
      success: true,
    });
    expect(await setPrices([row(second, ["0", "31"])])).toEqual(RECORD_CHANGED);
    expect(await pricesOf(second)).toEqual([["0", "30"]]);
    expect(received).toHaveLength(1);

    expect(
      await setPrices([row(second, ["0", "31"])], { version: NEW_VERSION }),
    ).toEqual({ success: true });
    expect(await pricesOf(second)).toEqual([["0", "31"]]);
  });

  it("save at the same time, and the list is never a mix", async () => {
    const results = await Promise.all([
      setPrices([row(first, ["0", "21"])]),
      setPrices([row(first, ["0", "22"], ["5", "19"])]),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([RECORD_CHANGED]);
    expect(await pricesOf(first)).toEqual(
      results[0].success
        ? [["0", "21"]]
        : [
            ["0", "22"],
            ["5", "19"],
          ],
    );
    expect(received).toHaveLength(1);
    expect(audits).toHaveLength(1);
  });
});
