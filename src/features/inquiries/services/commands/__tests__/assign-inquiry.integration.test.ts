import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock(
  "next/headers",
  async () => (await import("../../../__tests__/next-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../../__tests__/next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("../../../__tests__/next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("../../../__tests__/next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);

import { prisma } from "@/shared/lib/prisma";
import { ORG_A, ORG_B } from "../../../__tests__/inquiries-data";
import {
  createWorld,
  NOW,
  OWNER_NOT_MEMBER,
  received,
  recordEvents,
  seedForm,
  sentEvents,
  signInAs,
  storedInquiries,
  UNKNOWN_ID,
  type World,
} from "../../../__tests__/inquiries-fixture";
import {
  INQUIRY_NOT_FOUND,
  joinOrganization,
  leaveOrganization,
  seedInquiry,
  storedHistory,
  storedInquiry,
} from "../../../__tests__/inquiry-work-fixture";
import { assignInquiryCommand } from "../assign-inquiry-command";

let world: World;
let formId: string;

async function expectNothingSaved(
  input: object,
  answer: object,
): Promise<void> {
  const before = await storedInquiries();
  expect(await assignInquiryCommand(input)).toEqual(answer);
  expect(await storedInquiries()).toEqual(before);
  expect(received).toEqual([]);
}

beforeAll(recordEvents);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  formId = await seedForm(ORG_A);
  await signInAs(world.marek, ORG_A);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the person in charge of an inquiry", () => {
  it("is another member, and nothing else changes", async () => {
    const id = await seedInquiry(ORG_A, formId, { note: "Call on Monday" });
    const other = await seedInquiry(ORG_A, formId);
    const [before, untouched] = [
      await storedInquiry(id),
      await storedInquiry(other),
    ];

    expect(await assignInquiryCommand({ id, ownerId: world.paula.id })).toEqual(
      { success: true },
    );

    expect(await storedInquiry(id)).toEqual({
      ...before,
      ownerId: world.paula.id,
      updatedAt: expect.any(Date),
    });
    expect(await storedInquiry(other)).toEqual(untouched);
    expect(await storedHistory()).toEqual([]);
    expect(sentEvents()).toEqual([
      {
        name: "inquiries.assigned",
        payload: { inquiryId: id, ownerId: world.paula.id },
      },
    ]);
    expect(received).toMatchObject([
      { organizationId: ORG_A, actorUserId: world.marek.id },
    ]);
  });

  it("is nobody after a choice of null", async () => {
    const id = await seedInquiry(ORG_A, formId, { ownerId: world.olga.id });

    expect(await assignInquiryCommand({ id, ownerId: null })).toEqual({
      success: true,
    });

    expect(await storedInquiry(id)).toMatchObject({ ownerId: null });
    expect(sentEvents()).toEqual([
      { name: "inquiries.assigned", payload: { inquiryId: id, ownerId: null } },
    ]);
  });

  it("stays the same when it is chosen twice", async () => {
    const id = await seedInquiry(ORG_A, formId);
    const choice = { id, ownerId: world.olga.id };

    expect(await assignInquiryCommand(choice)).toEqual({ success: true });
    expect(await assignInquiryCommand(choice)).toEqual({ success: true });

    expect(await storedInquiry(id)).toMatchObject({ ownerId: world.olga.id });
  });
});

describe("a person who cannot be in charge", () => {
  it.each([
    ["belongs only to another organization", () => world.celina.id],
    ["is from support, without a membership", () => world.support.id],
    ["does not exist", () => UNKNOWN_ID],
  ])("%s", async (_label, ownerId) => {
    const id = await seedInquiry(ORG_A, formId, { ownerId: world.olga.id });

    await expectNothingSaved({ id, ownerId: ownerId() }, OWNER_NOT_MEMBER);
  });

  it("has left the organization, also for another one", async () => {
    const id = await seedInquiry(ORG_A, formId);
    await leaveOrganization(world.paula, ORG_A);
    await joinOrganization(world.paula, ORG_B);

    await expectNothingSaved({ id, ownerId: world.paula.id }, OWNER_NOT_MEMBER);
  });
});

describe("an inquiry that cannot be found", () => {
  it.each([
    ["a member", () => world.olga.id],
    ["nobody", () => null],
  ])("gets no person with an unknown id: %s", async (_label, ownerId) => {
    await seedInquiry(ORG_A, formId);

    await expectNothingSaved(
      { id: UNKNOWN_ID, ownerId: ownerId() },
      INQUIRY_NOT_FOUND,
    );
  });

  it.each([
    ["a member of theirs", () => world.celina.id],
    ["nobody", () => null],
  ])(
    "gets no person from another organization: %s",
    async (_label, ownerId) => {
      const id = await seedInquiry(ORG_A, formId, { ownerId: world.olga.id });
      await signInAs(world.celina, ORG_B);

      await expectNothingSaved({ id, ownerId: ownerId() }, INQUIRY_NOT_FOUND);
    },
  );
});
