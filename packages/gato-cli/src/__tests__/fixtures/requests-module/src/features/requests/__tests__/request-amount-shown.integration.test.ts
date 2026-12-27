import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).pageIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingForPages,
);

import RequestPage from "@/app/[locale]/(app)/requests/[id]/page";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { pageLocale, type PageLocale } from "./next-fixture";
import { shownPage, within, type Shown } from "./page-fixture";
import {
  createWorld,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

let world: World;
let id: string;

async function openRequest(locale: PageLocale): Promise<Shown> {
  pageLocale.value = locale;
  return shownPage(
    await RequestPage({ params: Promise.resolve({ locale, id }) }),
    locale,
  );
}

function headerOf(page: Shown): Shown {
  return within(page.getByRole("banner"));
}

beforeEach(async () => {
  world = await createWorld();
  id = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/03/2026",
    title: "Server",
    status: "submitted",
    amount: 12_000,
    createdById: world.basia.id,
  });
  await signInAs(world.anna, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the amount in the header of a request", () => {
  it("is next to the status, and is the current one after a change", async () => {
    const before = headerOf(await openRequest("en"));
    expect(before.getByText(/^Submitted/)).toBeDefined();
    expect(before.getByText(/^Amount/).textContent).toBe("Amount: 12,000");

    await withoutTenantScope("test seed", () =>
      prisma.request.update({ where: { id }, data: { amount: 13_000 } }),
    );

    const after = headerOf(await openRequest("en"));
    expect(after.getByText(/^Amount/).textContent).toBe("Amount: 13,000");
  });

  it("has the Polish label and number format on the Polish page", async () => {
    const header = headerOf(await openRequest("pl"));

    expect(header.getByText(/^Złożony/)).toBeDefined();
    expect(header.getByText(/^Kwota/).textContent).toBe("Kwota: 12\u00a0000");
  });
});
