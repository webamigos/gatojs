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
  async () => (await import("./next-fixture")).routingWithLinks,
);
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));

import { prisma } from "@/shared/lib/prisma";
import { setCostsCommand } from "../services/commands/set-costs-command";
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import {
  audits,
  createWorld,
  forgetTraces,
  giveRole,
  NOW,
  received,
  recordTraces,
  SAVED_VERSION,
  seedPriceList,
  seedProduct,
  seedSettings,
  sentEvents,
  signInAs,
  type World,
} from "./catalog-fixture";
import { SECRETS, secretsIn, seedCosts, wholeText } from "./costs-fixture";
import {
  API,
  apiFunctions,
  PAGE_CALLS,
  pageFiles,
  QUERIES,
  queryFiles,
  ROUTE_CALLS,
  routeFiles,
  type Case,
  type Records,
} from "./costs-leak-fixture";

let world: World;
let records: Records;

interface Answer {
  isRefused: boolean;
  text: string;
}

async function answerOf(ask: Case): Promise<Answer> {
  try {
    return { isRefused: false, text: wholeText(await ask(records)) };
  } catch (error) {
    return { isRefused: true, text: wholeText(error) };
  }
}

async function answersOf(
  cases: Record<string, Case>,
): Promise<[string, Answer][]> {
  const answers: [string, Answer][] = [];
  for (const [name, ask] of Object.entries(cases)) {
    answers.push([name, await answerOf(ask)]);
  }
  return answers;
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  const { id, variantIds } = await seedProduct(world.orgA, world.inA, "Cable", [
    { code: "A1", name: "10 m" },
  ]);
  const [variant = ""] = variantIds;
  await seedCosts(world.orgA, id, {
    minimum: SECRETS.minimum,
    costs: [[variant, SECRETS.cost]],
  });
  await seedSettings(world.orgA, {
    defaultMinMarginPercent: SECRETS.defaultMinimum,
  });
  records = {
    product: id,
    variant,
    taxRate: world.inA.standard,
    priceList: await seedPriceList(world.orgA, "Standard", {
      prices: [[variant, "0", "20"]],
    }),
  };
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the search for a cost in an answer", () => {
  it.each([
    [new Map([["id", "7331.4242"]]), "7331.42"],
    [{ lines: [{ deep: [{ deeper: { cost: "7331,4242" } }] }] }, "7331,42"],
    ["<p>PLN\u00a07,331.4242</p>", "7,331.42"],
    ["<p>7\u00a0331,42</p>", "7\u00a0331,42"],
    [new Error("the cost is 7331.4242"), "7331.42"],
    [{ props: { margin: 37.91 } }, "37.91"],
    ["41,73%", "41,73"],
  ])("finds it in %o", (value, found) => {
    expect(secretsIn(wholeText(value))).toEqual([found]);
  });

  it("finds all of it in the answers to a person who may see costs", async () => {
    await signInAs(world.olga, world.orgA);

    const costs = await answerOf(QUERIES["get-costs-query.ts"] as Case);
    const page = await answerOf(PAGE_CALLS["products/[id]/page.tsx"] as Case);

    expect(costs.isRefused).toBe(false);
    expect(secretsIn(costs.text)).toEqual(["7331.42", "37.91", "41.73"]);
    expect(page.isRefused).toBe(false);
    expect(page.text).toContain("Cost and margin");
    expect(secretsIn(page.text)).toEqual(
      expect.arrayContaining(["7331.42", "37.91"]),
    );
  });
});

describe("the list of answers that are searched", () => {
  it("has every query, route, page and function for other modules", () => {
    expect(Object.keys(QUERIES).toSorted()).toEqual(queryFiles());
    expect(Object.keys(ROUTE_CALLS).toSorted()).toEqual(routeFiles());
    expect(Object.keys(PAGE_CALLS).toSorted()).toEqual(pageFiles());
    expect(Object.keys(API).toSorted()).toEqual(apiFunctions());
  });
});

describe.each([
  {
    role: "member",
    refusedQueries: ["get-costs-query.ts", "list-customer-groups-query.ts"],
    refusedPages: [
      "price-lists/[id]/edit/page.tsx",
      "price-lists/new/page.tsx",
      "products/new/page.tsx",
    ],
  },
  {
    role: "pricer",
    refusedQueries: ["get-costs-query.ts"],
    refusedPages: [],
  },
])(
  "a person with the role $role, who may not see costs",
  ({ role, refusedQueries, refusedPages }) => {
    beforeEach(async () => {
      await giveRole(world.marek, world.orgA, role);
      await signInAs(world.marek, world.orgA);
    });

    it.each([
      ["query", QUERIES, refusedQueries],
      ["route", ROUTE_CALLS, []],
      ["page", PAGE_CALLS, refusedPages],
      ["function for other modules", API, ["marginFacts", "readCosts"]],
    ] as [string, Record<string, Case>, string[]][])(
      "finds no cost and no lowest margin in any %s",
      async (_name, cases, refused) => {
        const answers = await answersOf(cases);

        expect(
          answers
            .filter(([, { isRefused }]) => isRefused)
            .map(([name]) => name),
        ).toEqual(refused);
        expect(
          answers
            .map(([name, { text }]) => [name, secretsIn(text)])
            .filter(([, found]) => (found ?? []).length > 0),
        ).toEqual([]);
      },
    );

    it("has no card about costs on the page of the product", async () => {
      const { text } = await answerOf(
        PAGE_CALLS["products/[id]/page.tsx"] as Case,
      );

      expect(text).toContain("Cable");
      expect(text).not.toContain("Cost and margin");
      expect(text).not.toContain("minMarginPercent");
    });
  },
);

describe("what other modules and the log hear about costs", () => {
  it("has no amount, before or after a change", async () => {
    await signInAs(world.olga, world.orgA);

    expect(
      await setCostsCommand({
        productId: records.product,
        version: SAVED_VERSION,
        minMarginPercent: "",
        variants: [{ variantId: records.variant, cost: "" }],
      }),
    ).toEqual({ success: true });
    vi.setSystemTime(new Date("2027-03-01T10:00:01.000Z"));
    expect(
      await setCostsCommand({
        productId: records.product,
        version: "2027-03-01T10:00:00.000Z",
        minMarginPercent: SECRETS.minimum,
        variants: [{ variantId: records.variant, cost: SECRETS.cost }],
      }),
    ).toEqual({ success: true });
    expect(
      await updateSettingsCommand({
        version: SAVED_VERSION,
        currency: "PLN",
        defaultTaxRateId: null,
        defaultUnitId: null,
        defaultMinMarginPercent: "",
      }),
    ).toEqual({ success: true });

    expect(sentEvents()).toEqual([
      {
        name: "catalog.costs-changed",
        payload: { productId: records.product },
      },
      {
        name: "catalog.costs-changed",
        payload: { productId: records.product },
      },
      {
        name: "catalog.settings-changed",
        payload: { changedFields: ["defaultMinMarginPercent"] },
      },
    ]);
    expect(audits).toHaveLength(3);
    expect(secretsIn(wholeText([received, audits]))).toEqual([]);
  });
});
