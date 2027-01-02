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
import { captureLogs } from "@/test/logs";
import { ORG_A, ORG_B } from "../../../__tests__/inquiries-data";
import {
  allowWrites,
  confirmationOf,
  CONFIRMATION_REQUIRED,
  createWorld,
  INVALID_INPUT,
  received,
  recordEvents,
  REDIRECT_TO_SIGN_IN,
  refuseWrites,
  SAVE_FAILED,
  seedForm,
  signInAs,
  signOut,
  storedInquiries,
  type World,
} from "../../../__tests__/inquiries-fixture";
import {
  contactInput,
  contactsTables,
  seedPerson,
} from "../../../__tests__/inquiry-contact-fixture";
import {
  seedInquiry,
  storedHistory,
} from "../../../__tests__/inquiry-work-fixture";
import { assignInquiryCommand } from "../assign-inquiry-command";
import { changeStatusCommand } from "../change-status-command";
import { createContactCommand } from "../create-contact-command";
import { linkContactCommand } from "../link-contact-command";
import { saveNoteCommand } from "../save-note-command";

type Command = (input: unknown, confirmation?: unknown) => Promise<unknown>;

let world: World;
let id: string;
let personId: string;

const commands: [string, Command, () => object][] = [
  [
    "changeStatus",
    changeStatusCommand,
    () => ({ recordId: id, transition: "start", from: "new" }),
  ],
  [
    "assignInquiry",
    assignInquiryCommand,
    () => ({ id, ownerId: world.olga.id }),
  ],
  [
    "saveNote",
    saveNoteCommand,
    () => ({ id, note: "SECRET-NOTE", noteBefore: null }),
  ],
  [
    "linkContact",
    linkContactCommand,
    () => ({ id, personId, companyId: null }),
  ],
  [
    "createContact",
    createContactCommand,
    () =>
      contactInput(id, { company: { kind: "new", name: "SECRET-COMPANY" } }),
  ],
];

async function expectNothingHappens(
  attempt: () => Promise<void>,
): Promise<void> {
  const before = await storedInquiries();
  const contacts = await contactsTables();
  await attempt();
  expect(await storedInquiries()).toEqual(before);
  expect(await contactsTables()).toEqual(contacts);
  expect(await storedHistory()).toEqual([]);
  expect(received).toEqual([]);
}

beforeAll(recordEvents);

beforeEach(async () => {
  world = await createWorld();
  id = await seedInquiry(ORG_A, await seedForm(ORG_A));
  personId = await seedPerson(ORG_A, { lastName: "Nowak" });
  await signInAs(world.marek, ORG_A);
});

afterEach(allowWrites);

afterAll(async () => {
  await prisma.$disconnect();
});

describe.each(commands)("%s", (_name, command, input) => {
  it.each(["marek", "paula", "olga"] as const)(
    "is allowed to every member: %s",
    async (name) => {
      await signInAs(world[name], ORG_A);

      expect(await command(input())).toMatchObject({ success: true });
      expect(received).toHaveLength(1);
    },
  );

  it("is not for a visitor without a session", async () => {
    signOut();

    await expectNothingHappens(async () => {
      await expect(command(input())).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
    });
  });

  it("in service mode asks for the confirmation of this organization", async () => {
    await signInAs(world.support, ORG_A);

    await expectNothingHappens(async () => {
      expect(await command(input())).toEqual(CONFIRMATION_REQUIRED);
      expect(await command(input(), confirmationOf(ORG_B))).toEqual(
        CONFIRMATION_REQUIRED,
      );
    });
  });

  it("in service mode works with the confirmation", async () => {
    await signInAs(world.support, ORG_A);

    expect(await command(input(), confirmationOf(ORG_A))).toMatchObject({
      success: true,
    });
    expect(received).toEqual([
      expect.objectContaining({
        organizationId: ORG_A,
        actorUserId: world.support.id,
        serviceMode: true,
      }),
    ]);
  });

  it("refuses a stale tab with the confirmation of another organization", async () => {
    await expectNothingHappens(async () => {
      expect(await command(input(), confirmationOf(ORG_B))).toEqual(
        CONFIRMATION_REQUIRED,
      );
    });
  });

  it("refuses an input that is not one", async () => {
    await expectNothingHappens(async () => {
      for (const wrong of [undefined, null, "inquiry", {}, { id: "1" }]) {
        expect(await command(wrong)).toEqual(INVALID_INPUT);
      }
    });
  });

  it("says that it failed when the database refuses the write, without typed data in the log", async () => {
    await refuseWrites();
    const logs = captureLogs();

    try {
      await expectNothingHappens(async () => {
        expect(await command(input())).toEqual(SAVE_FAILED);
      });
      expect(JSON.stringify(logs.records)).not.toMatch(/SECRET-|nowak|anna@/i);
    } finally {
      logs.restore();
    }
  });
});
