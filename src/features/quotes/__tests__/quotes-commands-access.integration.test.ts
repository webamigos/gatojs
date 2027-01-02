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
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingWithLinks,
);

import { prisma } from "@/shared/lib/prisma";
import { archiveQuoteCommand } from "../services/commands/archive-quote-command";
import { changeStatusCommand } from "../services/commands/change-status-command";
import { closeLinksCommand } from "../services/commands/close-links-command";
import { createLinkCommand } from "../services/commands/create-link-command";
import { createQuoteCommand } from "../services/commands/create-quote-command";
import { createVersionCommand } from "../services/commands/create-version-command";
import { recordAnswerCommand } from "../services/commands/record-answer-command";
import { restoreQuoteCommand } from "../services/commands/restore-quote-command";
import { sendQuoteCommand } from "../services/commands/send-quote-command";
import { updateDraftCommand } from "../services/commands/update-draft-command";
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import { ANSWER_NOT_SAVED } from "./answer-fixture";
import {
  allowQuoteWrites,
  audits,
  confirmationOf,
  CONFIRMATION_REQUIRED,
  createQuotesWorld,
  DENIED,
  forgetQuoteTraces,
  INVALID_INPUT,
  NOT_FOUND,
  NOW,
  quoteInput,
  received,
  recordQuoteTraces,
  REDIRECT_TO_SIGN_IN,
  refuseQuoteWrites,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  seedQuote,
  signInAs,
  signOut,
  storedQuotes,
  type QuotesWorld,
  type Records,
} from "./quotes-fixture";
import { seedLinkTo } from "./send-fixture";

let world: QuotesWorld;
let own: Quotes;
let foreign: Quotes;

interface Quotes {
  draft: { id: string; versionId: string };
  archived: string;
  submittable: string;
  approved: string;
  sent: string;
}

async function seedQuotes(
  organizationId: string,
  records: Records,
): Promise<Quotes> {
  const sent = await seedQuote(organizationId, records, "Q/5/2026", {
    version: { status: "sent", sentAt: SAVED_AT },
  });
  await seedLinkTo(organizationId, sent.versionId);
  return {
    sent: sent.versionId,
    approved: (
      await seedQuote(organizationId, records, "Q/4/2026", {
        version: { status: "approved" },
      })
    ).versionId,
    draft: await seedQuote(organizationId, records, "Q/1/2026"),
    archived: (
      await seedQuote(organizationId, records, "Q/2/2026", {
        quote: { archivedAt: SAVED_AT },
      })
    ).id,
    submittable: (
      await seedQuote(organizationId, records, "Q/3/2026", {
        version: { net: "70", tax: "0", gross: "70" },
        items: [{ taxRateName: "Exempt", taxPercent: "0" }],
      })
    ).versionId,
  };
}

type Command = (input: unknown, confirmation?: unknown) => Promise<unknown>;

interface Traces {
  events?: number;
  failure?: object;
  entries?: number;
}

const NO_NAMES = { firstName: null, lastName: null, comment: null };

const commands: [string, Command, () => object, Traces?][] = [
  ["createQuote", createQuoteCommand, () => quoteInput(world.own)],
  [
    "updateDraft",
    updateDraftCommand,
    () => ({
      ...quoteInput(world.own),
      versionId: own.draft.versionId,
      version: SAVED_VERSION,
    }),
  ],
  [
    "changeStatus",
    changeStatusCommand,
    () => ({
      recordId: own.submittable,
      transition: "submit",
      from: "draft",
      version: SAVED_VERSION,
    }),
  ],
  [
    "sendQuote",
    sendQuoteCommand,
    () => ({ versionId: own.approved, version: SAVED_VERSION }),
    { events: 3, entries: 2 },
  ],
  ["createVersion", createVersionCommand, () => ({ versionId: own.sent })],
  ["createLink", createLinkCommand, () => ({ versionId: own.sent })],
  ["closeLinks", closeLinksCommand, () => ({ versionId: own.sent })],
  [
    "recordAnswer",
    recordAnswerCommand,
    () => ({
      ...NO_NAMES,
      versionId: own.sent,
      answer: "rejected",
      day: "2027-03-01",
    }),
    { events: 2, failure: ANSWER_NOT_SAVED },
  ],
  ["archiveQuote", archiveQuoteCommand, () => ({ recordId: own.draft.id })],
  ["restoreQuote", restoreQuoteCommand, () => ({ recordId: own.archived })],
  [
    "updateSettings",
    updateSettingsCommand,
    () => ({
      version: null,
      approvalsOn: false,
      maxDiscountPercent: "10",
      validForDays: 30,
      linkDaysAfterEnd: 90,
      consentText: {},
    }),
  ],
];

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createQuotesWorld();
  await signInAs(world.olga, world.orgA);
  own = await seedQuotes(world.orgA, world.own);
  foreign = await seedQuotes(world.orgB, world.foreign);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function expectNothingHappens(
  attempt: () => Promise<void>,
): Promise<void> {
  const before = await storedQuotes();
  await attempt();
  expect(await storedQuotes()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

describe.each(commands)("%s", (_name, command, input, traces) => {
  const { events = 1, entries = 1, failure = SAVE_FAILED } = traces ?? {};

  it("in service mode asks for the confirmation of this organization", async () => {
    await signInAs(world.support, world.orgA);

    await expectNothingHappens(async () => {
      expect(await command(input())).toEqual(CONFIRMATION_REQUIRED);
      expect(await command(input(), confirmationOf(world.orgB))).toEqual(
        CONFIRMATION_REQUIRED,
      );
    });
  });

  it("in service mode works with the confirmation", async () => {
    await signInAs(world.support, world.orgA);

    expect(await command(input(), confirmationOf(world.orgA))).toMatchObject({
      success: true,
    });
    const inServiceMode = expect.objectContaining({
      organizationId: world.orgA,
      actorUserId: world.support.id,
      serviceMode: true,
    });
    expect(received).toEqual(new Array(events).fill(inServiceMode));
    expect(audits).toEqual(new Array(entries).fill(inServiceMode));
  });

  it("is not for a visitor without a session", async () => {
    signOut();

    await expectNothingHappens(async () => {
      await expect(command(input())).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
    });
  });

  it("refuses a stale tab with the confirmation of another organization", async () => {
    await expectNothingHappens(async () => {
      expect(await command(input(), confirmationOf(world.orgB))).toEqual(
        CONFIRMATION_REQUIRED,
      );
    });
  });

  it("refuses an input that is not one", async () => {
    await expectNothingHappens(async () => {
      for (const wrong of [undefined, null, {}, { recordId: "1", id: "1" }]) {
        expect(await command(wrong)).toEqual(INVALID_INPUT);
      }
    });
  });

  it("says that it failed when the database refuses the write", async () => {
    await refuseQuoteWrites();
    try {
      await expectNothingHappens(async () => {
        expect(await command(input())).toEqual(failure);
      });
    } finally {
      await allowQuoteWrites();
    }
  });
});

describe("a member", () => {
  it("writes quotes and does not change the settings", async () => {
    await signInAs(world.marek, world.orgA);

    await expectNothingHappens(async () => {
      expect(
        await updateSettingsCommand({
          version: null,
          approvalsOn: false,
          maxDiscountPercent: "100",
          validForDays: 30,
          linkDaysAfterEnd: 90,
          consentText: {},
        }),
      ).toEqual(DENIED);
    });
    expect(await createQuoteCommand(quoteInput(world.own))).toMatchObject({
      success: true,
    });
  });
});

describe("a quote of another organization", () => {
  it.each<[string, () => Promise<unknown>]>([
    [
      "updateDraft",
      () =>
        updateDraftCommand({
          ...quoteInput(world.own),
          versionId: foreign.draft.versionId,
          version: SAVED_VERSION,
        }),
    ],
    [
      "changeStatus",
      () =>
        changeStatusCommand({
          recordId: foreign.submittable,
          transition: "submit",
          from: "draft",
          version: SAVED_VERSION,
        }),
    ],
    [
      "sendQuote",
      () =>
        sendQuoteCommand({
          versionId: foreign.approved,
          version: SAVED_VERSION,
        }),
    ],
    ["createVersion", () => createVersionCommand({ versionId: foreign.sent })],
    ["createLink", () => createLinkCommand({ versionId: foreign.sent })],
    ["closeLinks", () => closeLinksCommand({ versionId: foreign.sent })],
    [
      "recordAnswer",
      () =>
        recordAnswerCommand({
          ...NO_NAMES,
          versionId: foreign.sent,
          answer: "rejected",
          day: "2027-03-01",
        }),
    ],
    ["archiveQuote", () => archiveQuoteCommand({ recordId: foreign.draft.id })],
    ["restoreQuote", () => restoreQuoteCommand({ recordId: foreign.archived })],
  ])("is not found by %s", async (_name, attempt) => {
    await expectNothingHappens(async () => {
      expect(await attempt()).toEqual(NOT_FOUND);
    });
  });
});
