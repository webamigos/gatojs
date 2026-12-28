import { Client } from "pg";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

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
import type { TransitionInput } from "@/features/workflows/contracts/transition.schemas";
import { moduleSubscribers } from "@/server-registry.generated";
import { recordVersion } from "@/shared/lib/commands/record-version";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import { createRequestCommand } from "../services/commands/create-request-command";
import { deleteRequestCommand } from "../services/commands/delete-request-command";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import { updateRequestCommand } from "../services/commands/update-request-command";
import { getRequestQuery } from "../services/queries/get-request-query";
import { shownPage, within, type Shown } from "./page-fixture";
import {
  approvalOf,
  createWorld,
  historyOf,
  signInAs,
  statusOf,
  type Person,
  type World,
} from "./requests-fixture";

const RECORD_CHANGED = {
  success: false,
  code: "workflows.record-changed",
  error: "The record has changed in the meantime. Check it and try again",
};

const announced: unknown[] = [];

const recorder = {
  module: "requests",
  value: {
    "requests.request-transitioned": {
      id: "requests.record-transitioned",
      run: async ({ payload }: AnyDomainEvent) => {
        announced.push(payload);
      },
    },
  },
};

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

async function submittedByBasia(
  amount: number,
  title = "Server",
): Promise<string> {
  await signInAs(world.basia, world.orgA);
  const created = await createRequestCommand({ title, amount });
  const recordId = created.data?.id ?? "";
  const submitted = await transitionRequestCommand({
    recordId,
    transition: "submit",
    from: "draft",
  });
  expect(submitted).toMatchObject({ success: true });
  return recordId;
}

async function approvalBy(
  person: Person,
  id: string,
): Promise<TransitionInput> {
  await signInAs(person, world.orgA);
  return approvalOf(id);
}

async function approvedBy(person: Person, id: string) {
  return transitionRequestCommand(await approvalBy(person, id));
}

async function changedByBasia(
  id: string,
  change: { title?: string; amount?: number },
): Promise<void> {
  await signInAs(world.basia, world.orgA);
  const request = await getRequestQuery(id);
  if (request === null) {
    throw new Error("the request was not loaded");
  }
  const result = await updateRequestCommand({
    id,
    title: request.title,
    version: recordVersion(request.updatedAt),
    ...change,
  });
  expect(result).toMatchObject({ success: true });
}

async function listFor(person: Person): Promise<Shown> {
  await signInAs(person, world.orgA);
  return shownPage(
    await RequestsPage({
      params: Promise.resolve({ locale: "en" }),
      searchParams: Promise.resolve({}),
    }),
  );
}

async function pageFor(person: Person, id: string): Promise<Shown> {
  await signInAs(person, world.orgA);
  return shownPage(
    await RequestPage({ params: Promise.resolve({ locale: "en", id }) }),
  );
}

function statusIn(list: Shown, title: string): string | undefined {
  const row = within(list.getByRole("row", { name: new RegExp(title) }));
  return row.getByText(/^(Draft|Submitted|Approved|Cancelled)/).textContent;
}

async function queriesOfHistory(work: () => Promise<unknown>): Promise<number> {
  const query = vi.spyOn(Client.prototype, "query");
  try {
    await work();
    return query.mock.calls.filter(([statement]) =>
      JSON.stringify(statement).includes("status_changes"),
    ).length;
  } finally {
    query.mockRestore();
  }
}

beforeAll(() => {
  (moduleSubscribers as unknown as object[]).push(recorder);
});

beforeEach(async () => {
  world = await createWorld();
  head = await addApprover("hanna", "head");
  finance = await addApprover("filip", "finance");
  announced.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a request for 12,000", () => {
  it("is approved by the head and then by finance, and the history names both", async () => {
    const id = await submittedByBasia(12_000);
    announced.length = 0;
    expect(statusIn(await listFor(world.basia), "Server")).toBe(
      "Submitted · 0 of 2",
    );

    expect(await approvedBy(head, id)).toMatchObject({
      success: true,
      data: { from: "submitted", to: "submitted" },
    });

    expect(await statusOf(id)).toBe("submitted");
    expect(announced).toEqual([]);
    expect(statusIn(await listFor(world.basia), "Server")).toBe(
      "Submitted · 1 of 2",
    );
    const halfway = await pageFor(world.basia, id);
    expect(halfway.getByText("Submitted · 1 of 2")).toBeDefined();

    expect(await approvedBy(finance, id)).toMatchObject({
      success: true,
      data: { from: "submitted", to: "approved" },
    });

    expect(await statusOf(id)).toBe("approved");
    expect(announced).toEqual([
      expect.objectContaining({ from: "submitted", to: "approved" }),
    ]);
    expect(statusIn(await listFor(world.basia), "Server")).toBe("Approved");
    const history = (await pageFor(world.basia, id)).getAllByRole("listitem");
    expect(history).toHaveLength(4);
    expect(history[0]?.textContent).toContain("Approved");
    expect(history[0]?.textContent).toContain("filip");
    expect(history[1]?.textContent).toContain("Approval given: Approve");
    expect(history[1]?.textContent).toContain("hanna");
  });

  it("needs somebody else after one owner, who holds both permissions", async () => {
    const id = await submittedByBasia(12_000);

    expect(await approvedBy(world.anna, id)).toMatchObject({
      data: { to: "submitted" },
    });
    expect(await approvedBy(head, id)).toMatchObject({
      data: { to: "approved" },
    });
  });

  it("does not take two approvals from the head", async () => {
    const id = await submittedByBasia(12_000);
    const input = await approvalBy(head, id);

    expect(await transitionRequestCommand(input)).toMatchObject({
      success: true,
    });
    expect(await transitionRequestCommand(input)).toEqual({
      success: false,
      code: "workflows.already-approved",
      error: "You have already approved this",
    });
    expect(await statusOf(id)).toBe("submitted");
  });
});

describe("the number of people for an amount", () => {
  it.each([
    [500, "Submitted"],
    [10_000, "Submitted"],
    [10_001, "Submitted · 0 of 2"],
  ])("for %i is shown as %s", async (amount, status) => {
    await submittedByBasia(amount);

    expect(statusIn(await listFor(world.basia), "Server")).toBe(status);
  });

  it("is one for 500, and that person is the head", async () => {
    const id = await submittedByBasia(500);

    const input = await approvalBy(head, id);
    await signInAs(finance, world.orgA);

    expect(await transitionRequestCommand(input)).toEqual({
      success: false,
      code: "workflows.approval-not-needed",
      error: "Your approval is not needed here",
    });
    expect(await approvedBy(head, id)).toMatchObject({
      data: { from: "submitted", to: "approved" },
    });
    expect(await statusOf(id)).toBe("approved");
  });
});

describe("a change after the first approval", () => {
  it("of the amount starts the approvals again", async () => {
    const id = await submittedByBasia(12_000);
    await approvedBy(head, id);

    await changedByBasia(id, { amount: 13_000 });

    expect(statusIn(await listFor(world.basia), "Server")).toBe(
      "Submitted · 0 of 2",
    );
    const page = await pageFor(world.basia, id);
    expect(page.getByText("Submitted · 0 of 2")).toBeDefined();
    expect(await approvedBy(finance, id)).toMatchObject({
      data: { to: "submitted" },
    });
    expect(await approvedBy(head, id)).toMatchObject({
      data: { to: "approved" },
    });
  });

  it("of the title keeps the approval", async () => {
    const id = await submittedByBasia(12_000);
    await approvedBy(head, id);

    await changedByBasia(id, { title: "Server room" });

    expect(statusIn(await listFor(world.basia), "Server room")).toBe(
      "Submitted · 1 of 2",
    );
  });

  it("of the amount refuses finance, who still has the page with 12,000", async () => {
    const id = await submittedByBasia(12_000);
    await approvedBy(head, id);
    const seen = await approvalBy(finance, id);
    await changedByBasia(id, { amount: 13_000 });
    await signInAs(finance, world.orgA);

    expect(await transitionRequestCommand(seen)).toEqual(RECORD_CHANGED);

    expect(await statusOf(id)).toBe("submitted");
    expect(await historyOf(id)).toHaveLength(3);
  });

  it("refuses an approval that does not say what the person saw", async () => {
    const id = await submittedByBasia(12_000);
    await signInAs(head, world.orgA);

    expect(
      await transitionRequestCommand({
        recordId: id,
        transition: "approve",
        from: "submitted",
      }),
    ).toEqual(RECORD_CHANGED);
    expect(await historyOf(id)).toHaveLength(2);
  });
});

describe("the list of requests with approvals", () => {
  it("reads the approvals of all rows in one query", async () => {
    const approved = await submittedByBasia(12_000, "First");
    await submittedByBasia(12_000, "Second");
    await submittedByBasia(20_000, "Third");
    await submittedByBasia(500, "Fourth");
    await approvedBy(head, approved);

    let list: Shown | undefined;
    const queries = await queriesOfHistory(async () => {
      list = await listFor(finance);
    });

    expect(queries).toBe(1);
    expect(
      ["First", "Second", "Third", "Fourth"].map((title) =>
        statusIn(list!, title),
      ),
    ).toEqual([
      "Submitted · 1 of 2",
      "Submitted · 0 of 2",
      "Submitted · 0 of 2",
      "Submitted",
    ]);
  });

  it("shows the amount next to the menu that approves it", async () => {
    await submittedByBasia(12_000);

    const row = within(
      (await listFor(head)).getByRole("row", { name: /Server/ }),
    );

    expect(row.getByRole("cell", { name: "12,000" })).toBeDefined();
  });
});

describe("requests.delete after one approval", () => {
  it("leaves no history of the request and keeps the one of its neighbour", async () => {
    const id = await submittedByBasia(12_000);
    const neighbour = await submittedByBasia(12_000, "Printer");
    await approvedBy(head, id);
    await approvedBy(head, neighbour);
    expect(await historyOf(id)).toHaveLength(3);
    await signInAs(world.anna, world.orgA);

    expect(await deleteRequestCommand({ id })).toMatchObject({ success: true });

    expect(await statusOf(id)).toBeNull();
    expect(await historyOf(id)).toEqual([]);
    expect(await historyOf(neighbour)).toHaveLength(3);
  });
});
