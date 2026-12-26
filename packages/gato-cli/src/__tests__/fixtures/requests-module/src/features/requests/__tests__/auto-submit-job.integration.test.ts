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
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { getStatusHistoryQuery } from "@/features/workflows/server";
import { moduleSubscribers } from "@/server-registry.generated";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import { requestWorkflow } from "../request-workflow";
import { jobsInstalled, runAutoSubmit } from "./auto-submit-fixture";
import {
  createWorld,
  historyOf,
  seedRequest,
  signInAs,
  statusOf,
  type World,
} from "./requests-fixture";

const received: AnyDomainEvent[] = [];

const recorder = {
  module: "requests",
  value: {
    "requests.request-transitioned": {
      id: "requests.record-transitioned",
      run: async (event: AnyDomainEvent) => {
        received.push(event);
      },
    },
  },
};

let world: World;
let draft: string;
let foreign: string;

beforeAll(() => {
  (moduleSubscribers as unknown as object[]).push(recorder);
});

beforeEach(async () => {
  received.length = 0;
  world = await createWorld();
  draft = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/01/2027",
    createdById: world.basia.id,
  });
  foreign = await seedRequest({
    organizationId: world.orgB,
    number: "REQ/1/01/2027",
    createdById: world.celina.id,
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe.skipIf(!jobsInstalled)("the job requests.auto-submit", () => {
  it("submits a draft, and the history shows the system", async () => {
    expect(await runAutoSubmit(world.orgA, draft)).toMatchObject([
      { job: "requests.auto-submit", status: "completed" },
    ]);

    expect(await statusOf(draft)).toBe("submitted");
    await signInAs(world.anna, world.orgA);
    expect(await getStatusHistoryQuery(requestWorkflow, draft)).toMatchObject({
      rows: [
        {
          transition: "submit",
          fromStatus: "draft",
          toStatus: "submitted",
          actor: { kind: "system" },
          support: false,
        },
      ],
    });
  });

  it("keeps the person who started it and still counts as the system", async () => {
    await runAutoSubmit(world.orgA, draft, world.basia.id);

    expect(await historyOf(draft)).toMatchObject([
      { source: "system", actorUserId: world.basia.id },
    ]);
  });

  it("sends the event requests.request-transitioned once", async () => {
    await runAutoSubmit(world.orgA, draft, world.basia.id);

    expect(received).toMatchObject([
      {
        name: "requests.request-transitioned",
        organizationId: world.orgA,
        actorUserId: world.basia.id,
        payload: {
          recordId: draft,
          transition: "submit",
          from: "draft",
          to: "submitted",
        },
      },
    ]);
  });

  it("does not touch a request of another organization", async () => {
    await runAutoSubmit(world.orgA, foreign);

    expect(await statusOf(foreign)).toBe("draft");
    expect(await historyOf(foreign)).toEqual([]);
    expect(received).toEqual([]);
  });

  it("leaves a request that is no longer a draft as it is", async () => {
    const approved = await seedRequest({
      organizationId: world.orgA,
      number: "REQ/2/01/2027",
      status: "approved",
    });

    await runAutoSubmit(world.orgA, approved);

    expect(await statusOf(approved)).toBe("approved");
    expect(await historyOf(approved)).toEqual([]);
    expect(received).toEqual([]);
  });
});
