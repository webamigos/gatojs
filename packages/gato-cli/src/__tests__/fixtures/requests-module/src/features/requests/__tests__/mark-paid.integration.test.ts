import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { getStatusHistoryQuery } from "@/features/workflows/server";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { requestWorkflow } from "../request-workflow";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import { seedItem } from "./archive-fixture";
import {
  createWorld,
  historyOf,
  seedRequest,
  signInAs,
  statusOf,
  type World,
} from "./requests-fixture";

let world: World;
let approved: string;

function payment(values?: Record<string, unknown>) {
  return {
    recordId: approved,
    transition: "mark-paid",
    from: "approved",
    values,
  };
}

const VALUES = { paidOn: "2027-03-05", method: "transfer", note: "PRIVATE" };

beforeEach(async () => {
  world = await createWorld();
  approved = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/03/2027",
    status: "approved",
    createdById: world.basia.id,
  });
  await signInAs(world.anna, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function expectNothingChanged(): Promise<void> {
  expect(await statusOf(approved)).toBe("approved");
  expect(await historyOf(approved)).toEqual([]);
}

describe("marking a request as paid", () => {
  it("is refused while an item is open, and works after the item is gone", async () => {
    await seedItem({
      organizationId: world.orgA,
      requestId: approved,
      title: "Delivery",
    });

    expect(await transitionRequestCommand(payment(VALUES))).toEqual({
      success: false,
      code: "requests.open-items",
      error: "This request still has open items",
    });
    await expectNothingChanged();

    await withoutTenantScope("test seed", () =>
      prisma.requestItem.deleteMany({
        where: { requestId: approved, archivedAt: null },
      }),
    );
    expect(await transitionRequestCommand(payment(VALUES))).toMatchObject({
      success: true,
      data: { from: "approved", to: "paid" },
    });
    expect(await statusOf(approved)).toBe("paid");
  });

  it("shows the date and the method in the history, but not the note", async () => {
    await transitionRequestCommand(payment(VALUES));

    const { rows } = await getStatusHistoryQuery(requestWorkflow, approved);

    expect(rows.map(({ values }) => values)).toEqual([
      [
        { label: "Payment date", text: "Mar 5, 2027" },
        { label: "Method", text: "Transfer" },
      ],
    ]);
    expect(JSON.stringify(rows)).not.toContain("PRIVATE");
  });

  it.each([
    ["no values", undefined],
    ["an unknown method", { paidOn: "2027-03-05", method: "cash" }],
    ["a date in another form", { paidOn: "05.03.2027", method: "card" }],
  ])("is refused with %s", async (_what, values) => {
    expect(await transitionRequestCommand(payment(values))).toEqual({
      success: false,
      code: "workflows.input-invalid",
      error: "Check the entered data",
    });
    await expectNothingChanged();
  });

  it("is not for a member", async () => {
    await signInAs(world.basia, world.orgA);

    expect(await transitionRequestCommand(payment(VALUES))).toMatchObject({
      success: false,
      code: "core.denied",
    });
    await expectNothingChanged();
  });

  it("does not find the request of another organization", async () => {
    await signInAs(world.celina, world.orgB);

    expect(await transitionRequestCommand(payment(VALUES))).toMatchObject({
      success: false,
      code: "workflows.record-not-found",
    });
    await expectNothingChanged();
  });
});
