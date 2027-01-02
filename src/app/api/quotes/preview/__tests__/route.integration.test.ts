import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      quotes: { permissions: { "quotes.view": ["owner", "admin"] } },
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
  createQuotesWorld,
  signInAs,
  signOut,
  typedItem,
  type QuotesWorld,
} from "@/features/quotes/__tests__/quotes-fixture";
import { prisma } from "@/shared/lib/prisma";
import { seenQueries } from "@/test/integration/query-scopes";
import { POST } from "../route";

let world: QuotesWorld;

function send(body: string): Promise<Response> {
  return POST(
    new Request("http://localhost/api/quotes/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    }),
  );
}

function post(fields: object = {}): Promise<Response> {
  return send(
    JSON.stringify({
      companyId: world.own.northwind,
      currency: "PLN",
      items: [
        { variantId: world.own.cable, quantity: "2", discountPercent: "10" },
      ],
      ...fields,
    }),
  );
}

function businessScopes(): (string | null)[] {
  return seenQueries
    .filter(({ query }) => /^(Price|Product|Company|TaxRate|Quote)/.test(query))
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
  world = await createQuotesWorld();
  await signInAs(world.olga, world.orgA);
  seenQueries.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("POST /api/quotes/preview", () => {
  it("gives the amounts and reads in the scope of the organization", async () => {
    const response = await post();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({
      items: [{ unitPrice: "100", net: "180" }],
      totals: { net: "180", tax: "41.4", gross: "221.4" },
    });
    expect(new Set(businessScopes())).toEqual(new Set([world.orgA]));
  });

  it("answers 422 with the code of the refusal", async () => {
    await expectRefusal(
      await post({ companyId: world.foreign.northwind }),
      422,
      "contacts.company-not-found",
    );
    await expectRefusal(
      await post({
        items: [
          {
            variantId: world.own.cable,
            quantity: "1.25",
            discountPercent: "0",
          },
        ],
      }),
      422,
      "catalog.invalid-quantity",
    );
    await expectRefusal(
      await post({
        items: [typedItem(world.own.exempt, { unitPrice: "1000000000000" })],
      }),
      422,
      "quotes.amount-too-large",
    );
  });

  it.each(["", "{", "null", "[]", "{}", '"text"'])(
    "answers 422 to the body %j",
    async (body) => {
      await expectRefusal(await send(body), 422, "core.invalid-input");
    },
  );

  it("does not take the organization from the body", async () => {
    await expectRefusal(
      await post({ organizationId: world.orgB }),
      422,
      "core.invalid-input",
    );
  });

  it("does not hide a failure of the database as a refusal", async () => {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE catalog_price_lists RENAME TO catalog_price_lists_away",
    );
    try {
      await expect(post()).rejects.toMatchObject({ code: "P2021" });
    } finally {
      await prisma.$executeRawUnsafe(
        "ALTER TABLE catalog_price_lists_away RENAME TO catalog_price_lists",
      );
    }
  });

  it("answers 401 without a session and reads nothing", async () => {
    signOut();

    await expectRefusal(await post(), 401, "unauthorized");
    expect(businessScopes()).toEqual([]);
  });

  it("answers 403 to a member without the right to see quotes", async () => {
    await signInAs(world.marek, world.orgA);

    await expectRefusal(await post(), 403, "forbidden");
    expect(businessScopes()).toEqual([]);
  });

  it("answers 403 to a person of A whose session names B", async () => {
    await signInAs(world.olga, world.orgB);

    await expectRefusal(await post(), 403, "forbidden");
    expect(businessScopes()).toEqual([]);
  });
});
