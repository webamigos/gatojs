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
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { updateRequestCommand } from "../services/commands/update-request-command";
import {
  createWorld,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

const VERSION = "2026-03-01T10:00:00.123Z";
const OLD_VERSION = "2026-03-01T09:00:00.000Z";
const UNKNOWN_ID = "0190a000-0000-7000-8000-00000000ffff";

const received: { event: AnyDomainEvent; title: string | undefined }[] = [];

const recorder = {
  module: "requests",
  value: {
    "requests.updated": {
      id: "requests.record-updated",
      run: async (event: AnyDomainEvent) => {
        const { requestId } = event.payload as { requestId: string };
        const row = await withoutTenantScope("test assertion", () =>
          prisma.request.findUnique({ where: { id: requestId } }),
        );
        received.push({ event, title: row?.title });
      },
    },
  },
};

let world: World;
let request: string;

beforeAll(() => {
  (moduleSubscribers as unknown as object[]).push(recorder);
});

beforeEach(async () => {
  received.length = 0;
  world = await createWorld();
  request = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/03/2026",
  });
  await withoutTenantScope(
    "test seed",
    () =>
      prisma.$executeRaw`UPDATE requests SET updated_at = ${VERSION}::timestamptz WHERE id = ${request}::uuid`,
  );
  await signInAs(world.basia, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the event requests.updated", () => {
  it("is sent once, after the title is saved", async () => {
    expect(
      await updateRequestCommand({
        id: request,
        title: "First",
        version: VERSION,
      }),
    ).toMatchObject({ success: true });

    expect(received).toEqual([
      {
        title: "First",
        event: expect.objectContaining({
          name: "requests.updated",
          organizationId: world.orgA,
          actorUserId: world.basia.id,
          payload: { requestId: request },
        }),
      },
    ]);
  });

  it("is not sent when somebody changed the request first", async () => {
    expect(
      await updateRequestCommand({
        id: request,
        title: "Second",
        version: OLD_VERSION,
      }),
    ).toMatchObject({ success: false, code: "core.record-changed" });
    expect(received).toEqual([]);
  });

  it("is not sent when the request does not exist", async () => {
    expect(
      await updateRequestCommand({
        id: UNKNOWN_ID,
        title: "Second",
        version: VERSION,
      }),
    ).toMatchObject({ success: false, code: "core.record-not-found" });
    expect(received).toEqual([]);
  });
});
