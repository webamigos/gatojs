import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

// WHY: a member holds every permission here, so only the roles of the module can refuse.
vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      inquiries: {
        access: { roles: ["owner", "admin"] },
        permissions: {
          "inquiries.edit": ["owner", "admin", "member"],
          "inquiries.manage": ["owner", "admin", "member"],
        },
      },
    },
  },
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

import { prisma } from "@/shared/lib/prisma";
import { ORG_A } from "./inquiries-data";
import { DENIED, received, recordEvents, signInAs } from "./inquiries-fixture";
import { seedFormsToWrite, storedEverything, WRITES } from "./inquiries-writes";

const COMMANDS = WRITES.filter(([name]) => name !== "submitInquiry");

async function signInByEmail(email: string): Promise<void> {
  const { id } = await prisma.user.findFirstOrThrow({
    where: { email },
    select: { id: true },
  });
  await signInAs({ id, role: "user" }, ORG_A);
}

beforeAll(recordEvents);

beforeEach(seedFormsToWrite);

afterAll(async () => {
  await prisma.$disconnect();
});

it("every command for people who are signed in is here", () => {
  expect(COMMANDS.map(([name]) => name)).toEqual([
    "createForm",
    "updateForm",
    "changeFormAddress",
    "closeForm",
    "openForm",
    "changeStatus",
    "assignInquiry",
    "saveNote",
    "linkContact",
    "createContact",
    "updateSettings",
  ]);
});

it.each(COMMANDS)(
  "%s is denied to a role that the project keeps out of inquiries",
  async (_name, _event, write) => {
    await signInByEmail("marek@example.com");
    const before = await storedEverything();

    expect(await write()).toEqual(DENIED);

    expect(await storedEverything()).toEqual(before);
    expect(received).toEqual([]);
  },
);

it.each(COMMANDS)(
  "%s with the same input is allowed to a role that is let in",
  async (_name, event, write) => {
    await signInByEmail("paula@example.com");

    expect(await write()).toMatchObject({ success: true });

    expect(received.map(({ name }) => name)).toEqual([event]);
  },
);
