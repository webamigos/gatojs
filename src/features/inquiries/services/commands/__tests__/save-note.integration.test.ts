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
  INVALID_INPUT,
  NOW,
  received,
  RECORD_CHANGED,
  recordEvents,
  seedForm,
  sentEvents,
  signInAs,
  storedInquiries,
  UNKNOWN_ID,
  type World,
} from "../../../__tests__/inquiries-fixture";
import {
  changeStoredInquiry,
  INQUIRY_NOT_FOUND,
  seedInquiry,
  storedHistory,
  storedInquiry,
} from "../../../__tests__/inquiry-work-fixture";
import { saveNoteCommand } from "../save-note-command";

let world: World;
let formId: string;

async function expectNothingSaved(
  input: object,
  answer: object,
): Promise<void> {
  const before = await storedInquiries();
  expect(await saveNoteCommand(input)).toEqual(answer);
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

describe("a note of an inquiry", () => {
  it("is saved trimmed, and nothing else changes", async () => {
    const id = await seedInquiry(ORG_A, formId, { ownerId: world.olga.id });
    const other = await seedInquiry(ORG_A, formId);
    const [before, untouched] = [
      await storedInquiry(id),
      await storedInquiry(other),
    ];

    expect(
      await saveNoteCommand({
        id,
        note: " SECRET-NOTE\n Call on Monday ",
        noteBefore: null,
      }),
    ).toEqual({ success: true });

    expect(await storedInquiry(id)).toEqual({
      ...before,
      note: "SECRET-NOTE\n Call on Monday",
      updatedAt: expect.any(Date),
    });
    expect(await storedInquiry(other)).toEqual(untouched);
    expect(await storedHistory()).toEqual([]);
    expect(sentEvents()).toEqual([
      { name: "inquiries.note-saved", payload: { inquiryId: id } },
    ]);
    expect(received).toMatchObject([
      { organizationId: ORG_A, actorUserId: world.marek.id },
    ]);
    expect(JSON.stringify(received)).not.toContain("SECRET-NOTE");
  });

  it.each(["", " \n ", null])("is null after %j", async (note) => {
    const id = await seedInquiry(ORG_A, formId, { note: "Call on Monday" });

    expect(
      await saveNoteCommand({ id, note, noteBefore: "Call on Monday" }),
    ).toEqual({ success: true });

    expect((await storedInquiry(id)).note).toBeNull();
  });

  it("has at most 5000 characters", async () => {
    const id = await seedInquiry(ORG_A, formId);
    await expectNothingSaved(
      { id, note: "a".repeat(5001), noteBefore: null },
      INVALID_INPUT,
    );

    const note = "a".repeat(5000);
    expect(await saveNoteCommand({ id, note, noteBefore: null })).toEqual({
      success: true,
    });
    expect((await storedInquiry(id)).note).toBe(note);
  });
});

describe("a note that somebody changed in the meantime", () => {
  it.each([
    ["wrote the first one", "Call on Monday", null],
    ["wrote another one", "Call on Monday", "Call on Friday"],
    ["changed one letter", "Call on Monday", "call on Monday"],
    ["cleared it", null, "Call on Monday"],
  ])("is not overwritten: somebody %s", async (_label, saved, noteBefore) => {
    const id = await seedInquiry(ORG_A, formId, { note: saved });

    await expectNothingSaved(
      { id, note: "Send a quote", noteBefore },
      RECORD_CHANGED,
    );
  });

  it("is saved once when two people save at once", async () => {
    const id = await seedInquiry(ORG_A, formId);

    const results = await Promise.all(
      ["First", "Second"].map((note) =>
        saveNoteCommand({ id, note, noteBefore: null }),
      ),
    );

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results).toContainEqual(RECORD_CHANGED);
    expect(received).toHaveLength(1);
  });

  it("is saved when only the status and the person in charge changed", async () => {
    const id = await seedInquiry(ORG_A, formId, { note: "Call on Monday" });
    await changeStoredInquiry(id, {
      status: "in_progress",
      ownerId: world.olga.id,
      updatedAt: NOW,
    });

    expect(
      await saveNoteCommand({
        id,
        note: "Send a quote",
        noteBefore: "Call on Monday",
      }),
    ).toEqual({ success: true });

    expect(await storedInquiry(id)).toMatchObject({
      note: "Send a quote",
      status: "in_progress",
      ownerId: world.olga.id,
    });
  });
});

describe("an inquiry that cannot be found", () => {
  it("gets no note with an unknown id", async () => {
    await seedInquiry(ORG_A, formId);

    await expectNothingSaved(
      { id: UNKNOWN_ID, note: "Call", noteBefore: null },
      INQUIRY_NOT_FOUND,
    );
  });

  it.each([null, "A guess"])(
    "gets no note from another organization that saw the note %j",
    async (noteBefore) => {
      const id = await seedInquiry(ORG_A, formId);
      await signInAs(world.celina, ORG_B);

      await expectNothingSaved(
        { id, note: "Call", noteBefore },
        INQUIRY_NOT_FOUND,
      );
    },
  );
});
