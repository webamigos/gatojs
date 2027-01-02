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
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      contacts: { permissions: { "contacts.view": ["owner", "admin"] } },
      quotes: {
        permissions: {
          "quotes.view": ["owner", "admin"],
          "quotes.edit": ["owner", "admin"],
        },
      },
    },
    organizationRoles: {
      reader: {
        base: "member",
        label: { en: "Reader", pl: "Czytelnik" },
        permissions: ["quotes.view"],
      },
    },
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { prisma } from "@/shared/lib/prisma";
import { changeStatusCommand } from "../services/commands/change-status-command";
import { createQuoteCommand } from "../services/commands/create-quote-command";
import { createVersionCommand } from "../services/commands/create-version-command";
import { updateDraftCommand } from "../services/commands/update-draft-command";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import { listQuotesQuery } from "../services/queries/list-quotes-query";
import {
  ANNA_BUYER,
  expectNothingWritten,
  seedPrivate,
} from "./private-fixture";
import {
  allowQuoteWrites,
  confirmationOf,
  CONFIRMATION_REQUIRED,
  createQuotesWorld,
  DENIED,
  forgetQuoteTraces,
  giveRole,
  NOT_FOUND,
  NOW,
  quoteInput,
  recordQuoteTraces,
  REDIRECT_TO_SIGN_IN,
  refuseQuoteWrites,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  signInAs,
  signOut,
  storedQuotes,
  type QuotesWorld,
} from "./quotes-fixture";

interface Seeded {
  id: string;
  versionId: string;
}

let world: QuotesWorld;
let draft: Seeded;
let lost: Seeded;
let sent: Seeded;

const privateInput = () =>
  quoteInput(world.own, { companyId: null, personId: world.own.anna });

const createPrivate = (confirmation?: unknown) =>
  createQuoteCommand(privateInput(), confirmation);

const updatePrivate = (confirmation?: unknown) =>
  updateDraftCommand(
    {
      ...privateInput(),
      versionId: draft.versionId,
      version: SAVED_VERSION,
    },
    confirmation,
  );

const submit = ({ versionId }: Seeded, confirmation?: unknown) =>
  changeStatusCommand(
    {
      recordId: versionId,
      transition: "submit",
      from: "draft",
      version: SAVED_VERSION,
    },
    confirmation,
  );

const makeNext = (confirmation?: unknown) =>
  createVersionCommand({ versionId: sent.versionId }, confirmation);

type Attempt = (confirmation?: unknown) => Promise<unknown>;

const onRecords: [string, Attempt][] = [
  ["updateDraft", updatePrivate],
  ["submit", (confirmation) => submit(draft, confirmation)],
  ["submit without a customer", (confirmation) => submit(lost, confirmation)],
  ["createVersion", makeNext],
];

const attempts: [string, Attempt][] = [
  ["createQuote", createPrivate],
  ...onRecords,
];

const writes: [string, Attempt][] = [
  ["createQuote", createPrivate],
  ["updateDraft", updatePrivate],
  ["submit", (confirmation) => submit(draft, confirmation)],
  ["createVersion", makeNext],
];

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createQuotesWorld();
  const untaxed = {
    version: { net: "70", tax: "0", gross: "70" },
    items: [{ taxRateName: "Exempt", taxPercent: "0" }],
  };
  draft = await seedPrivate(world.orgA, world.own, "Q/1/2026", untaxed);
  lost = await seedPrivate(world.orgA, world.own, "Q/2/2026", {
    ...untaxed,
    quote: { personId: null },
  });
  sent = await seedPrivate(world.orgA, world.own, "Q/3/2026", {
    version: { status: "sent", sentAt: SAVED_AT, buyer: ANNA_BUYER },
  });
  await signInAs(world.olga, world.orgA);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe.each(attempts)("%s for a private person", (_name, attempt) => {
  it("in service mode asks for the confirmation of this organization", async () => {
    await signInAs(world.support, world.orgA);

    for (const confirmation of [undefined, confirmationOf(world.orgB)]) {
      await expectNothingWritten(
        () => attempt(confirmation),
        CONFIRMATION_REQUIRED,
      );
    }
  });

  it("is not for a visitor without a session", async () => {
    const before = await storedQuotes();
    signOut();

    await expect(attempt()).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
    expect(await storedQuotes()).toEqual(before);
  });

  it("is denied to a role that may only see quotes", async () => {
    await giveRole(world.marek, world.orgA, "reader");
    await signInAs(world.marek, world.orgA);

    await expectNothingWritten(() => attempt(), DENIED);
  });
});

describe.each(writes)("%s for a private person", (_name, attempt) => {
  it("in service mode works with the confirmation", async () => {
    await signInAs(world.support, world.orgA);

    expect(await attempt(confirmationOf(world.orgA))).toMatchObject({
      success: true,
    });
  });

  it("says that it failed when the database refuses the write", async () => {
    await refuseQuoteWrites();
    try {
      await expectNothingWritten(() => attempt(), SAVE_FAILED);
    } finally {
      await allowQuoteWrites();
    }
  });
});

describe.each(onRecords)("%s of another organization", (_name, attempt) => {
  it("is not found", async () => {
    await signInAs(world.celina, world.orgB);

    const before = await storedQuotes();
    expect(await attempt()).toEqual(NOT_FOUND);
    expect(await storedQuotes()).toEqual(before);
  });
});

describe("a role that may see quotes and not contacts", () => {
  it("sees the private customer", async () => {
    await giveRole(world.marek, world.orgA, "reader");
    await signInAs(world.marek, world.orgA);

    expect(await listQuotesQuery({ search: "nowak" })).toMatchObject({
      totalItems: 2,
      items: [
        { customer: { kind: "person", name: "Anna Nowak" } },
        { customer: { kind: "person", name: "Anna Nowak" } },
      ],
    });
    expect(await getQuoteQuery(draft.id)).toMatchObject({
      company: null,
      person: { name: "Anna Nowak" },
    });
  });
});
