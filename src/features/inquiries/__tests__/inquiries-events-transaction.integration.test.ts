import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", async () => (await import("./next-mocks")).nextHeaders);
vi.mock(
  "next-intl/server",
  async () => (await import("./next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("./next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);
vi.mock("../inquiry-check", () => ({
  checkInquiry: async () => "accept",
}));

import { moduleSubscribers } from "@/server-registry.generated";
import { prisma } from "@/shared/lib/prisma";
import { NOW, received, recordEvents, SAVE_FAILED } from "./inquiries-fixture";
import { seedFormsToWrite, storedEverything, WRITES } from "./inquiries-writes";

const refusedJobs: string[] = [];

// WHY: a job of an event is queued in the transaction of the write, so a queue that refuses it
// takes the write back. It needs no module with jobs.
function probeOfQueue(event: string) {
  return {
    id: `probe.queue-${event}`,
    queued: {
      job: "probe.inquiries-changed",
      payload: () => {
        refusedJobs.push(event);
        throw new Error("the queue refuses the job");
      },
    },
  };
}

beforeAll(() => {
  recordEvents();
  (moduleSubscribers as unknown as object[]).push({
    module: "probe",
    value: {
      "inquiries.form-changed": probeOfQueue("inquiries.form-changed"),
      "inquiries.received": probeOfQueue("inquiries.received"),
      "inquiries.status-changed": probeOfQueue("inquiries.status-changed"),
      "inquiries.assigned": probeOfQueue("inquiries.assigned"),
      "inquiries.note-saved": probeOfQueue("inquiries.note-saved"),
      "inquiries.contact-linked": probeOfQueue("inquiries.contact-linked"),
      "inquiries.settings-changed": probeOfQueue("inquiries.settings-changed"),
    },
  });
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await seedFormsToWrite();
  refusedJobs.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

it.each(WRITES)(
  "%s saves nothing when the job of its event cannot be queued",
  async (_name, event, write) => {
    const before = await storedEverything();

    expect(await write()).toEqual(SAVE_FAILED);

    expect(refusedJobs).toEqual([event]);
    expect(await storedEverything()).toEqual(before);
    expect(received).toEqual([]);
  },
);
