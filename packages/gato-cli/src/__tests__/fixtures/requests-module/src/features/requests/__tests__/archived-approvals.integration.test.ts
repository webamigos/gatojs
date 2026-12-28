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

import RequestPage from "@/app/[locale]/(app)/requests/[id]/page";
import RequestsPage from "@/app/[locale]/(app)/requests/page";
import { restartWaiting } from "@/features/workflows/api";
import type { TransitionInput } from "@/features/workflows/contracts/transition.schemas";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { requestWorkflow } from "../request-workflow";
import { archiveRequestCommand } from "../services/commands/archive-request-command";
import { restoreRequestCommand } from "../services/commands/restore-request-command";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import { storedArchive } from "./archive-fixture";
import { shownPage, within, type Shown } from "./page-fixture";
import {
  approvalOf,
  createWorld,
  historyOf,
  seedRequest,
  signInAs,
  type Person,
  type World,
} from "./requests-fixture";

const NOT_FOUND = {
  success: false,
  code: "workflows.record-not-found",
  error: "The record was not found",
};
const SUBMITTED_ON = new Date("2027-01-05T08:00:00.000Z");

let world: World;
let head: Person;
let finance: Person;
let server: string;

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

async function approvalBy(person: Person): Promise<TransitionInput> {
  await signInAs(person, world.orgA);
  return approvalOf(server);
}

async function sendAs(person: Person, input: TransitionInput) {
  await signInAs(person, world.orgA);
  return transitionRequestCommand(input);
}

async function archiveAsAnna(): Promise<void> {
  await signInAs(world.anna, world.orgA);
  expect(await archiveRequestCommand({ recordId: server })).toMatchObject({
    success: true,
  });
}

async function restoreAsAnna(): Promise<void> {
  await signInAs(world.anna, world.orgA);
  expect(await restoreRequestCommand({ recordId: server })).toMatchObject({
    success: true,
  });
}

async function openList(input: Record<string, string> = {}): Promise<Shown> {
  return shownPage(
    await RequestsPage({
      params: Promise.resolve({ locale: "en" }),
      searchParams: Promise.resolve(input),
    }),
  );
}

async function openServer(): Promise<Shown> {
  return shownPage(
    await RequestPage({
      params: Promise.resolve({ locale: "en", id: server }),
    }),
  );
}

async function statusSinceOf(id: string): Promise<Date | undefined> {
  const row = await withoutTenantScope("test assertion", () =>
    prisma.request.findFirst({
      where: { id, archivedAt: anyArchiveState },
      select: { statusSince: true },
    }),
  );
  return row?.statusSince;
}

beforeEach(async () => {
  world = await createWorld();
  head = await addApprover("hanna", "head");
  finance = await addApprover("filip", "finance");
  server = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/01/2027",
    title: "Server",
    status: "submitted",
    amount: 12_000,
    createdById: world.basia.id,
  });
  await withoutTenantScope("test seed", () =>
    prisma.request.update({
      where: { id: server },
      data: { statusSince: SUBMITTED_ON },
    }),
  );
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("an approval of a request that was archived after its page was opened", () => {
  it("is refused when it is the first one, and leaves no history", async () => {
    const seen = await approvalBy(head);
    await archiveAsAnna();

    expect(await sendAs(head, seen)).toEqual(NOT_FOUND);

    expect(await historyOf(server)).toEqual([]);
    expect((await storedArchive(server))?.status).toBe("submitted");
  });

  it("is refused when it is the last one, and the request is not approved", async () => {
    expect(await sendAs(head, await approvalBy(head))).toMatchObject({
      success: true,
    });
    const seen = await approvalBy(finance);
    await archiveAsAnna();

    expect(await sendAs(finance, seen)).toEqual(NOT_FOUND);

    expect(await historyOf(server)).toMatchObject([
      { transition: "approve", actorUserId: head.id },
    ]);
    expect((await storedArchive(server))?.status).toBe("submitted");
  });
});

describe("restartWaiting of an archived request", () => {
  it("is refused, and leaves the date and the history as they were", async () => {
    await archiveAsAnna();
    const context = await getOrgContext();

    await expect(
      runInRequestOrganization(context, () =>
        prisma.$transaction((tx) =>
          restartWaiting(tx, requestWorkflow, context, {
            recordId: server,
            from: "submitted",
          }),
        ),
      ),
    ).rejects.toMatchObject({
      name: "DomainError",
      code: "workflows.record-not-found",
    });

    expect(await statusSinceOf(server)).toEqual(SUBMITTED_ON);
    expect(await historyOf(server)).toEqual([]);
  });
});

describe("the approvals of a request that comes back from the archive", () => {
  it("still count, so the second person finishes them", async () => {
    await sendAs(head, await approvalBy(head));
    await archiveAsAnna();
    await restoreAsAnna();

    const row = within((await openList()).getByRole("row", { name: /Server/ }));
    expect(row.getByText("Submitted · 1 of 2")).toBeDefined();
    expect(await sendAs(finance, await approvalBy(finance))).toMatchObject({
      success: true,
      data: { from: "submitted", to: "approved" },
    });

    expect((await storedArchive(server))?.status).toBe("approved");
    expect(await historyOf(server)).toMatchObject([
      { toStatus: "submitted", actorUserId: head.id },
      { toStatus: "approved", actorUserId: finance.id },
    ]);
  });
});

describe("an archived request that waits for its second approval", () => {
  beforeEach(async () => {
    await sendAs(head, await approvalBy(head));
    await archiveAsAnna();
  });

  it("shows the progress and the amount in the archived view, without the status menu", async () => {
    await signInAs(finance, world.orgA);

    const list = await openList({ archived: "true" });

    const row = within(list.getByRole("row", { name: /Server/ }));
    expect(row.getByText("Submitted · 1 of 2")).toBeDefined();
    expect(row.getByRole("cell", { name: "12,000" })).toBeDefined();
    expect(list.queryByRole("button", { name: /^Change status/ })).toBeNull();
  });

  it("shows the progress and the amount on its page, without the status menu", async () => {
    await signInAs(finance, world.orgA);

    const page = await openServer();

    expect(page.getByText("Submitted · 1 of 2")).toBeDefined();
    expect(page.getByText("Amount: 12,000")).toBeDefined();
    expect(page.queryByRole("button", { name: /^Change status/ })).toBeNull();
  });
});
