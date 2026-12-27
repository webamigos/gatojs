import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { prisma } from "@/shared/lib/prisma";
import { setupWorkflow } from "../../__tests__/setup-workflow-fixture";
import {
  contextOf,
  createWorld,
  endOpenTransactions,
  historyOf,
  holdTransaction,
  inJobOf,
  inRequestOf,
  jobContextOf,
  type World,
} from "../../__tests__/transition-world-fixture";
import { applyTransition, restartWaiting } from "../../api";

const LONG_AGO = new Date("2027-01-05T08:00:00.000Z");
const NOW = new Date("2027-03-01T10:00:00.000Z");

let world: World;
let ours: string;
let neighbour: string;
let foreign: string;

async function createSetup(
  organizationId: string,
  moduleKey: string,
  moduleVersion: string,
): Promise<string> {
  const { id } = await prisma.organizationModuleSetup.create({
    data: { organizationId, moduleKey, moduleVersion, finishedAt: LONG_AGO },
    select: { id: true },
  });
  return id;
}

function setupsOf(organizationId: string) {
  return prisma.organizationModuleSetup.findMany({
    where: { organizationId },
    select: { id: true, moduleVersion: true, finishedAt: true },
    orderBy: { moduleKey: "asc" },
  });
}

beforeEach(async () => {
  world = await createWorld();
  ours = await createSetup(world.orgA, "a", "submitted");
  neighbour = await createSetup(world.orgA, "b", "submitted");
  foreign = await createSetup(world.orgB, "a", "submitted");
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterEach(async () => {
  await endOpenTransactions();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function restart(recordId: string, from = "submitted") {
  const anna = contextOf(world.anna, world.orgA);
  return inRequestOf(anna, () =>
    prisma.$transaction(async (tx) =>
      restartWaiting(tx, setupWorkflow, anna, { recordId, from }),
    ),
  );
}

describe("restartWaiting", () => {
  it("sets the date of one record to now, without a new status or a history row", async () => {
    await restart(ours);

    expect(await setupsOf(world.orgA)).toEqual([
      { id: ours, moduleVersion: "submitted", finishedAt: NOW },
      { id: neighbour, moduleVersion: "submitted", finishedAt: LONG_AGO },
    ]);
    expect(await historyOf(world.orgA)).toEqual([]);
  });

  it("does not find a record of another organization and changes nothing", async () => {
    await expect(restart(foreign)).rejects.toMatchObject({
      name: "DomainError",
      code: "workflows.record-not-found",
    });

    expect(await setupsOf(world.orgB)).toEqual([
      { id: foreign, moduleVersion: "submitted", finishedAt: LONG_AGO },
    ]);
    expect(await setupsOf(world.orgA)).toEqual([
      { id: ours, moduleVersion: "submitted", finishedAt: LONG_AGO },
      { id: neighbour, moduleVersion: "submitted", finishedAt: LONG_AGO },
    ]);
  });

  it("does not find a record that does not exist", async () => {
    await expect(
      restart("01a27925-0900-7000-8000-00000000dead"),
    ).rejects.toMatchObject({
      name: "DomainError",
      code: "workflows.record-not-found",
    });
  });

  it.each([
    ["another status of the workflow", "draft"],
    ["a status that the workflow does not have", "approved"],
    ["no status", undefined as unknown as string],
  ])("changes nothing when the caller read %s", async (_what, from) => {
    const anna = contextOf(world.anna, world.orgA);

    const refused = await inRequestOf(anna, () =>
      prisma.$transaction((tx) =>
        restartWaiting(tx, setupWorkflow, anna, { recordId: ours, from }).then(
          () => "not refused",
          (error: unknown) => error,
        ),
      ),
    );

    expect(await setupsOf(world.orgA)).toEqual([
      { id: ours, moduleVersion: "submitted", finishedAt: LONG_AGO },
      { id: neighbour, moduleVersion: "submitted", finishedAt: LONG_AGO },
    ]);
    expect(refused).toMatchObject({
      name: "DomainError",
      code: "workflows.status-changed",
    });
  });

  it("does not tell the status of a record of another organization", async () => {
    await expect(restart(foreign, "draft")).rejects.toMatchObject({
      name: "DomainError",
      code: "workflows.record-not-found",
    });
  });

  it("works in a job, only for the organization of the job", async () => {
    const ctx = jobContextOf(world.orgA);
    const restartInJob = (recordId: string) =>
      inJobOf(ctx, () =>
        prisma.$transaction(async (tx) =>
          restartWaiting(tx, setupWorkflow, ctx, {
            recordId,
            from: "submitted",
          }),
        ),
      );

    await restartInJob(ours);
    await expect(restartInJob(foreign)).rejects.toMatchObject({
      code: "workflows.record-not-found",
    });

    expect(await setupsOf(world.orgA)).toMatchObject([
      { id: ours, finishedAt: NOW },
      { id: neighbour, finishedAt: LONG_AGO },
    ]);
    expect(await setupsOf(world.orgB)).toMatchObject([
      { id: foreign, finishedAt: LONG_AGO },
    ]);
  });

  it("is undone together with the transaction of the project", async () => {
    const anna = contextOf(world.anna, world.orgA);

    await expect(
      inRequestOf(anna, () =>
        prisma.$transaction(async (tx) => {
          await restartWaiting(tx, setupWorkflow, anna, {
            recordId: ours,
            from: "submitted",
          });
          throw new Error("the lines could not be saved");
        }),
      ),
    ).rejects.toThrow("the lines could not be saved");

    expect(await setupsOf(world.orgA)).toMatchObject([
      { id: ours, finishedAt: LONG_AGO },
      { id: neighbour, finishedAt: LONG_AGO },
    ]);
  });
});

describe("a transition of a workflow with since", () => {
  function submit(recordId: string) {
    const anna = contextOf(world.anna, world.orgA);
    return inRequestOf(anna, () =>
      prisma.$transaction((tx) =>
        applyTransition(tx, setupWorkflow, anna, {
          recordId,
          transition: "submit",
          from: "draft",
        }),
      ),
    );
  }

  it("stores the moment of the new status", async () => {
    const draft = await createSetup(world.orgA, "c", "draft");

    await submit(draft);

    expect(await setupsOf(world.orgA)).toEqual([
      { id: ours, moduleVersion: "submitted", finishedAt: LONG_AGO },
      { id: neighbour, moduleVersion: "submitted", finishedAt: LONG_AGO },
      { id: draft, moduleVersion: "submitted", finishedAt: NOW },
    ]);
  });

  it("asks refuse about the old date and keeps it after a refusal", async () => {
    const draft = await createSetup(world.orgA, "c", "draft");
    const seen: Date[] = [];
    const anna = contextOf(world.anna, world.orgA);
    const { transitions } = setupWorkflow;
    const refusing: typeof setupWorkflow = {
      ...setupWorkflow,
      transitions: {
        submit: {
          ...transitions.submit,
          refuse: ({ finishedAt }) => {
            seen.push(finishedAt);
            return "requests.too-old";
          },
        },
      },
    };

    await expect(
      inRequestOf(anna, () =>
        prisma.$transaction((tx) =>
          applyTransition(tx, refusing, anna, {
            recordId: draft,
            transition: "submit",
            from: "draft",
          }),
        ),
      ),
    ).rejects.toMatchObject({ code: "requests.too-old" });

    expect(seen).toEqual([LONG_AGO]);
    expect(await setupsOf(world.orgA)).toEqual([
      { id: ours, moduleVersion: "submitted", finishedAt: LONG_AGO },
      { id: neighbour, moduleVersion: "submitted", finishedAt: LONG_AGO },
      { id: draft, moduleVersion: "draft", finishedAt: LONG_AGO },
    ]);
  });

  it("does not touch the date when the status has already changed", async () => {
    await expect(submit(ours)).rejects.toMatchObject({
      code: "workflows.status-changed",
    });

    expect(await setupsOf(world.orgA)).toMatchObject([
      { id: ours, finishedAt: LONG_AGO },
      { id: neighbour, finishedAt: LONG_AGO },
    ]);
  });

  it("does not touch a record of another organization", async () => {
    const draft = await createSetup(world.orgB, "c", "draft");

    await expect(submit(draft)).rejects.toMatchObject({
      code: "workflows.record-not-found",
    });

    expect(await setupsOf(world.orgB)).toEqual([
      { id: foreign, moduleVersion: "submitted", finishedAt: LONG_AGO },
      { id: draft, moduleVersion: "draft", finishedAt: LONG_AGO },
    ]);
  });
});

describe("a transition that waits for restartWaiting of another person", () => {
  const refuse = vi.fn<() => string | null>();
  let draft: string;

  beforeEach(async () => {
    refuse.mockReturnValue(null);
    draft = await createSetup(world.orgA, "c", "draft");
  });

  function startSubmit(workflow: typeof setupWorkflow) {
    const anna = contextOf(world.anna, world.orgA);
    return inRequestOf(anna, () =>
      prisma.$transaction((tx) =>
        applyTransition(tx, workflow, anna, {
          recordId: draft,
          transition: "submit",
          from: "draft",
        }),
      ),
    );
  }

  function holdRestart() {
    const basia = contextOf(world.basia, world.orgA);
    return holdTransaction((tx) =>
      restartWaiting(tx, setupWorkflow, basia, {
        recordId: draft,
        from: "draft",
      }),
    );
  }

  const checked: typeof setupWorkflow = {
    ...setupWorkflow,
    transitions: {
      submit: { ...setupWorkflow.transitions.submit, refuse },
    },
  };

  it.each([
    ["without refuse", setupWorkflow],
    ["with refuse, which is not asked about an old date", checked],
  ])("is refused %s, and changes nothing", async (_what, workflow) => {
    const held = await holdRestart();
    const started = startSubmit(workflow);
    await held.untilItWaits(started);

    await held.commit();

    await expect(started).rejects.toMatchObject({
      name: "DomainError",
      code: "workflows.status-changed",
    });
    expect(refuse).not.toHaveBeenCalled();
    expect(await setupsOf(world.orgA)).toEqual([
      { id: ours, moduleVersion: "submitted", finishedAt: LONG_AGO },
      { id: neighbour, moduleVersion: "submitted", finishedAt: LONG_AGO },
      { id: draft, moduleVersion: "draft", finishedAt: NOW },
    ]);
    expect(await historyOf(world.orgA)).toEqual([]);
  });

  it("goes on when the other person's transaction rolls back", async () => {
    const held = await holdRestart();
    const started = startSubmit(checked);
    await held.untilItWaits(started);

    await held.rollBack();

    await expect(started).resolves.toMatchObject({
      from: "draft",
      to: "submitted",
    });
    expect(refuse).toHaveBeenCalledTimes(1);
    expect(await historyOf(world.orgA)).toMatchObject([
      { recordId: draft, toStatus: "submitted" },
    ]);
  });
});
