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

import { prisma } from "@/shared/lib/prisma";
import {
  allowWrites,
  NOW,
  received,
  recordEvents,
  refuseCommits,
  SAVE_FAILED,
} from "./inquiries-fixture";
import { seedFormsToWrite, storedEverything, WRITES } from "./inquiries-writes";

beforeAll(recordEvents);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await seedFormsToWrite();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

it.each(WRITES)(
  "%s sends its event only after the commit",
  async (_name, event, write) => {
    const before = await storedEverything();
    await refuseCommits();

    expect(await write()).toEqual(SAVE_FAILED);

    expect(await storedEverything()).toEqual(before);
    expect(received).toEqual([]);

    await allowWrites();
    expect(await write()).toMatchObject({ success: true });
    expect(received.map(({ name }) => name)).toEqual([event]);
  },
);
