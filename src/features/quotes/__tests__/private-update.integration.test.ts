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
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { erasePersonCommand } from "@/features/contacts/services/commands/erase-person-command";
import { prisma } from "@/shared/lib/prisma";
import { updateDraftCommand } from "../services/commands/update-draft-command";
import {
  ANNA_BUYER,
  ANY_NAME,
  archivePerson,
  expectNothingWritten,
  PERSON_ERASED,
  removePersonalData,
  seedPrivate,
} from "./private-fixture";
import {
  audits,
  createQuotesWorld,
  forgetQuoteTraces,
  INVALID_INPUT,
  linkPerson,
  NOW,
  PERSON_NOT_FOUND,
  PERSON_NOT_LINKED,
  quoteInput,
  received,
  RECORD_CHANGED,
  recordQuoteTraces,
  SAVED_AT,
  SAVED_VERSION,
  seedQuote,
  seedVersion,
  signInAs,
  storedQuote,
  storedSums,
  UNKNOWN_ID,
  type QuotesWorld,
} from "./quotes-fixture";

interface Draft {
  id: string;
  versionId: string;
}

let world: QuotesWorld;

function save({ versionId }: Draft, fields: object = {}) {
  return updateDraftCommand({
    ...quoteInput(world.own, { companyId: null, personId: world.own.anna }),
    versionId,
    version: SAVED_VERSION,
    ...fields,
  });
}

function seedCompanyDraft(): Promise<Draft> {
  return seedQuote(world.orgA, world.own, "Q/8/2027", {
    quote: { personId: world.own.anna },
  });
}

async function afterSending({ id }: Draft): Promise<Draft> {
  return {
    id,
    versionId: await seedVersion(world.orgA, id, world.own.exempt, {
      versionNumber: 2,
    }),
  };
}

const SENT = { status: "rejected", sentAt: SAVED_AT, buyer: ANNA_BUYER };

async function seedPrivateAfterSending(): Promise<Draft> {
  return afterSending(
    await seedPrivate(world.orgA, world.own, "Q/7/2027", { version: SENT }),
  );
}

async function seedCompanyAfterSending(): Promise<Draft> {
  return afterSending(
    await seedQuote(world.orgA, world.own, "Q/8/2027", {
      quote: { personId: world.own.anna },
      version: SENT,
    }),
  );
}

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createQuotesWorld();
  await signInAs(world.marek, world.orgA);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a draft that was not sent", () => {
  it("moves from a company to a private person, and the company is gone", async () => {
    const draft = await seedCompanyDraft();

    expect(await save(draft)).toEqual({ success: true });

    expect(await storedQuote(draft.id)).toMatchObject({
      companyId: null,
      personId: world.own.anna,
    });
    expect(await storedSums(draft.id)).toEqual([
      { net: "180", tax: "41.4", gross: "221.4" },
    ]);
    expect(received).toHaveLength(1);
    expect(audits).toHaveLength(1);
    expect(JSON.stringify([received, audits])).not.toMatch(ANY_NAME);
  });

  it("moves from a private person to a company, without a recipient and with one", async () => {
    const first = await seedPrivate(world.orgA, world.own, "Q/1/2027");
    const second = await seedPrivate(world.orgA, world.own, "Q/2/2027");

    expect(
      await save(first, { companyId: world.own.contoso, personId: null }),
    ).toEqual({ success: true });
    expect(await save(second, { companyId: world.own.northwind })).toEqual({
      success: true,
    });

    expect(await storedQuote(first.id)).toMatchObject({
      companyId: world.own.contoso,
      personId: null,
    });
    expect(await storedQuote(second.id)).toMatchObject({
      companyId: world.own.northwind,
      personId: world.own.anna,
    });
  });

  it("moves to another private person", async () => {
    const draft = await seedPrivate(world.orgA, world.own, "Q/7/2027");

    expect(await save(draft, { personId: world.own.ewa })).toEqual({
      success: true,
    });
    expect(await storedQuote(draft.id)).toMatchObject({
      companyId: null,
      personId: world.own.ewa,
    });
  });

  it("is saved with the same private person who went to the archive", async () => {
    const draft = await seedPrivate(world.orgA, world.own, "Q/7/2027");
    await archivePerson(world.own.anna);

    expect(await save(draft)).toEqual({ success: true });
    expect(await storedQuote(draft.id)).toMatchObject({
      companyId: null,
      personId: world.own.anna,
    });
    expect(await storedSums(draft.id)).toEqual([
      { net: "180", tax: "41.4", gross: "221.4" },
    ]);
  });

  it("that lost its customer is saved with a new one", async () => {
    const draft = await seedPrivate(world.orgA, world.own, "Q/7/2027", {
      quote: { personId: null },
    });

    expect(await save(draft, { personId: world.own.ewa })).toEqual({
      success: true,
    });
    expect(await storedQuote(draft.id)).toMatchObject({
      companyId: null,
      personId: world.own.ewa,
    });
  });

  it("is not saved twice from the same page", async () => {
    const draft = await seedPrivate(world.orgA, world.own, "Q/7/2027");
    expect(await save(draft)).toEqual({ success: true });
    forgetQuoteTraces();

    await expectNothingWritten(
      () => save(draft, { personId: world.own.ewa }),
      RECORD_CHANGED,
    );
  });
});

describe("a refused change of the customer", () => {
  it.each<[string, () => Promise<object>, object]>([
    ["nobody", async () => ({ personId: null }), INVALID_INPUT],
    [
      "a person of B",
      async () => ({ personId: world.foreign.anna }),
      PERSON_NOT_FOUND,
    ],
    [
      "an unknown person",
      async () => ({ personId: UNKNOWN_ID }),
      PERSON_NOT_FOUND,
    ],
    [
      "another person in the archive",
      async () => {
        await archivePerson(world.own.ewa);
        return { personId: world.own.ewa };
      },
      PERSON_NOT_FOUND,
    ],
    [
      "another person with removed data",
      async () => {
        await removePersonalData(world.own.ewa);
        return { personId: world.own.ewa };
      },
      PERSON_ERASED,
    ],
    [
      "a company and the private person who is not linked to it",
      async () => ({ companyId: world.own.contoso }),
      PERSON_NOT_LINKED,
    ],
  ])("to %s leaves the draft as it was", async (_name, prepare, refusal) => {
    const draft = await seedPrivate(world.orgA, world.own, "Q/7/2027");
    const fields = await prepare();

    await expectNothingWritten(() => save(draft, fields), refusal);
  });

  it("checks the recipient at a company who becomes the private customer", async () => {
    const draft = await seedCompanyDraft();
    await archivePerson(world.own.anna);

    await expectNothingWritten(() => save(draft), PERSON_NOT_FOUND);
  });

  it("does not bring back a person whose data was removed while the form was open", async () => {
    const draft = await seedPrivate(world.orgA, world.own, "Q/7/2027");
    await signInAs(world.olga, world.orgA);
    expect(
      await erasePersonCommand({ id: world.own.anna, typedName: "Nowak" }),
    ).toEqual({ success: true });
    expect(await storedQuote(draft.id)).toMatchObject({ personId: null });
    await signInAs(world.marek, world.orgA);
    forgetQuoteTraces();

    await expectNothingWritten(() => save(draft), PERSON_ERASED);
  });
});

describe("a draft after an earlier version was sent to a private person", () => {
  it.each<[string, () => object]>([
    ["another private person", () => ({ personId: world.own.ewa })],
    [
      "a company without a recipient",
      () => ({ companyId: world.own.northwind, personId: null }),
    ],
    [
      "the company of the same person",
      () => ({ companyId: world.own.northwind }),
    ],
  ])("does not move to %s", async (_name, fields) => {
    const draft = await seedPrivateAfterSending();

    await expectNothingWritten(() => save(draft, fields()), INVALID_INPUT);
  });

  it("is saved with the same person, also from the archive", async () => {
    const draft = await seedPrivateAfterSending();
    await archivePerson(world.own.anna);

    expect(await save(draft, { ownerId: world.olga.id })).toEqual({
      success: true,
    });
    expect(await storedQuote(draft.id)).toMatchObject({
      companyId: null,
      personId: world.own.anna,
      ownerId: world.olga.id,
    });
  });
});

describe("a draft after an earlier version was sent to a company", () => {
  it.each<[string, () => object]>([
    ["its recipient as a private person", () => ({})],
    ["another private person", () => ({ personId: world.own.ewa })],
  ])("does not move to %s", async (_name, fields) => {
    const draft = await seedCompanyAfterSending();

    await expectNothingWritten(() => save(draft, fields()), INVALID_INPUT);
  });

  it("can have another recipient", async () => {
    await linkPerson(world.orgA, world.own.northwind, world.own.ewa);
    const draft = await seedCompanyAfterSending();

    expect(
      await save(draft, {
        companyId: world.own.northwind,
        personId: world.own.ewa,
      }),
    ).toEqual({ success: true });
    expect(await storedQuote(draft.id)).toMatchObject({
      companyId: world.own.northwind,
      personId: world.own.ewa,
    });
  });
});
