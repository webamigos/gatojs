import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingForPages,
);
vi.mock("@/gato.config", async () => ({
  default: (await import("./approver-roles-fixture")).configWithApprovers,
}));

import WaitingPage from "@/app/[locale]/(app)/waiting/page";
import { waitingRecords } from "@/features/workflows/services/waiting-records";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import { shownPage, type Shown } from "./page-fixture";
import {
  approvalOf,
  createWorld,
  seedRequest,
  signInAs,
  type Person,
  type World,
} from "./requests-fixture";

let world: World;
let head: Person;
let finance: Person;

async function addApprover(
  name: string,
  role: "head" | "finance",
): Promise<Person> {
  const { id } = await prisma.user.create({
    data: { email: `${name}@example.com`, name, emailVerified: true },
    select: { id: true },
  });
  await prisma.member.create({
    data: { organizationId: world.orgA, userId: id, role },
  });
  return { id, role: "user" };
}

async function waitingPageOf(person: Person): Promise<Shown> {
  await signInAs(person, world.orgA);
  return shownPage(
    await WaitingPage({ params: Promise.resolve({ locale: "en" }) }),
  );
}

async function namesFor(person: Person): Promise<(string | null)[]> {
  return (await waitingPageOf(person))
    .queryAllByRole("link")
    .map((link: HTMLElement) => link.textContent);
}

async function submittedRequest(
  number: string,
  amount: number,
): Promise<string> {
  const id = await seedRequest({
    organizationId: world.orgA,
    number,
    amount,
    createdById: world.basia.id,
  });
  await signInAs(world.basia, world.orgA);
  expect(
    await transitionRequestCommand({
      recordId: id,
      transition: "submit",
      from: "draft",
    }),
  ).toMatchObject({ success: true });
  return id;
}

beforeEach(async () => {
  world = await createWorld();
  head = await addApprover("head", "head");
  finance = await addApprover("finance", "finance");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the requests that wait for a person", () => {
  it("leave the list of each person after the own approval", async () => {
    const big = await submittedRequest("REQ/1/03/2027", 12_000);
    await submittedRequest("REQ/2/03/2027", 500);
    expect(await namesFor(head)).toEqual(["REQ/1/03/2027", "REQ/2/03/2027"]);
    expect(await namesFor(finance)).toEqual(["REQ/1/03/2027"]);
    expect(await namesFor(world.basia)).toEqual([]);

    await signInAs(head, world.orgA);
    expect(await transitionRequestCommand(await approvalOf(big))).toMatchObject(
      { success: true },
    );

    expect(await namesFor(head)).toEqual(["REQ/2/03/2027"]);
    const ofFinance = await waitingPageOf(finance);
    expect(ofFinance.getByText("Submitted · 1 of 2")).toBeDefined();
    expect(ofFinance.getByText("Request")).toBeDefined();
    expect(
      ofFinance
        .getByRole("link", { name: "REQ/1/03/2027" })
        .getAttribute("href"),
    ).toBe(`/requests/${big}`);
  });

  it("are not those of another organization", async () => {
    await seedRequest({
      organizationId: world.orgB,
      number: "REQ/9/03/2027",
      status: "submitted",
      createdById: world.celina.id,
    });

    expect(await namesFor(head)).toEqual([]);
  });

  // WHY: Postgres keeps microseconds and JavaScript milliseconds, so a next block that starts at
  // the date of the last record read would skip or repeat a record.
  it("are complete when a block ends between two records of one millisecond", async () => {
    const SHOWN = [99, 100, 101];
    await prisma.request.createMany({
      data: Array.from({ length: 150 }, (_, index) => ({
        organizationId: world.orgA,
        number: `REQ/${String(index + 1).padStart(3, "0")}`,
        title: "Seeded",
        status: "submitted",
        createdById: SHOWN.includes(index + 1) ? world.basia.id : head.id,
      })),
    });
    await prisma.$executeRaw`
      UPDATE requests
         SET status_since = '2027-03-01T10:00:00.123000Z'::timestamptz
             + right(number, 3)::int * interval '1 microsecond'`;
    await signInAs(head, world.orgA);
    const context = await getOrgContext();

    const { rows, limited } = await runInRequestOrganization(context, () =>
      waitingRecords(context, { limit: 50 }),
    );

    expect(rows.map(({ label }) => label).sort()).toEqual([
      "REQ/099",
      "REQ/100",
      "REQ/101",
    ]);
    expect(limited).toBe(false);
  });
});
