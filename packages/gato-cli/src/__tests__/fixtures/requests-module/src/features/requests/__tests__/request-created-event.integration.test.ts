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

import { moduleSubscribers } from "@/server-registry.generated";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import { createRequestCommand } from "../services/commands/create-request-command";
import {
  createWorld,
  savedNumbers,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

const received: { event: AnyDomainEvent; savedRequests: number }[] = [];

const recorder = {
  module: "requests",
  value: {
    "requests.created": {
      id: "requests.record-created",
      run: async (event: AnyDomainEvent) => {
        const numbers = await savedNumbers(String(event.organizationId));
        received.push({ event, savedRequests: numbers.length });
      },
    },
  },
};

let world: World;

beforeAll(() => {
  (moduleSubscribers as unknown as object[]).push(recorder);
});

beforeEach(async () => {
  received.length = 0;
  world = await createWorld();
  await signInAs(world.anna, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the event requests.created", () => {
  it("names the saved request once, after it is saved", async () => {
    const result = await createRequestCommand({ title: "Desk" });

    expect(result.success).toBe(true);
    expect(received).toEqual([
      {
        savedRequests: 1,
        event: expect.objectContaining({
          name: "requests.created",
          organizationId: world.orgA,
          actorUserId: world.anna.id,
          payload: { requestId: result.data?.id },
        }),
      },
    ]);
  });

  it("is not sent when the number is taken", async () => {
    await seedRequest({
      organizationId: world.orgA,
      number: "REQ/50/01/2027",
    });

    const result = await createRequestCommand({
      title: "Desk",
      number: "REQ/50/01/2027",
    });

    expect(result.success).toBe(false);
    expect(received).toEqual([]);
  });
});
