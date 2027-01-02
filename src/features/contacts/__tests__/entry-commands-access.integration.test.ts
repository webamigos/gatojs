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

import { prisma } from "@/shared/lib/prisma";
import { addEntryCommand } from "../services/commands/add-entry-command";
import { deleteEntryCommand } from "../services/commands/delete-entry-command";
import { updateEntryCommand } from "../services/commands/update-entry-command";
import {
  audits,
  COMPANY_NOT_FOUND,
  CONFIRMATION_REQUIRED,
  createWorld,
  forgetTraces,
  NOT_FOUND,
  NOW,
  PERSON_NOT_FOUND,
  received,
  recordTraces,
  REDIRECT_TO_SIGN_IN,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  signOut,
  type World,
} from "./contacts-fixture";
import { seedEntry, storedEntries } from "./entries-fixture";
import { ANNA, contactsTables, seedPerson } from "./people-fixture";

interface Records {
  company: string;
  person: string;
  entry: string;
}

type Call = (records: Records, confirmation?: unknown) => Promise<unknown>;

const FIELDS = { kind: "call", text: "Signed" };

const add: Call = ({ company: companyId, person: personId }, confirmation) =>
  addEntryCommand({ ...FIELDS, companyId, personId }, confirmation);
const change: Call = (
  { entry: id, company: companyId, person: personId },
  confirmation,
) =>
  updateEntryCommand(
    { ...FIELDS, id, version: SAVED_VERSION, companyId, personId },
    confirmation,
  );
const remove: Call = ({ entry: id }, confirmation) =>
  deleteEntryCommand({ id, version: SAVED_VERSION }, confirmation);

const CALLS: [string, Call][] = [
  ["adding an entry", add],
  ["changing an entry", change],
  ["deleting an entry", remove],
];

let world: World;
let own: Records;
let foreign: Records;
let before: Record<string, unknown>;

async function seedRecords(organizationId: string): Promise<Records> {
  const company = await seedCompany(organizationId, "Northwind");
  const person = await seedPerson(organizationId, ANNA);
  const entry = await seedEntry(organizationId, {
    companyId: company,
    authorId: world.marek.id,
  });
  return { company, person, entry };
}

async function expectNothingHappened(): Promise<void> {
  expect(await contactsTables()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  own = await seedRecords(world.orgA);
  foreign = await seedRecords(world.orgB);
  before = await contactsTables();
  await signInAs(world.marek, world.orgA);
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the history of another organization", () => {
  it.each(["marek", "olga"] as const)(
    "is not found by %s and stays as it was",
    async (name) => {
      await signInAs(world[name], world.orgA);

      expect(await add(foreign)).toEqual(COMPANY_NOT_FOUND);
      expect(await change(foreign)).toEqual(NOT_FOUND);
      expect(await remove(foreign)).toEqual(NOT_FOUND);
      await expectNothingHappened();
    },
  );

  it("does not mix with the own one in one entry", async () => {
    for (const call of [add, change]) {
      expect(await call({ ...own, company: foreign.company })).toEqual(
        COMPANY_NOT_FOUND,
      );
      expect(await call({ ...own, person: foreign.person })).toEqual(
        PERSON_NOT_FOUND,
      );
    }
    await expectNothingHappened();
  });
});

describe.each(CALLS)("%s", (_name, call) => {
  it("is open to a member", async () => {
    expect(await call(own)).toMatchObject({ success: true });
    expect(received).toHaveLength(1);
  });

  it("in service mode asks for the confirmation of this organization", async () => {
    await signInAs(world.support, world.orgA);

    expect(await call(own)).toEqual(CONFIRMATION_REQUIRED);
    expect(
      await call(own, {
        serviceModeConfirmed: true,
        organizationId: world.orgB,
      }),
    ).toEqual(CONFIRMATION_REQUIRED);
    await expectNothingHappened();
  });

  it("in service mode works with the confirmation", async () => {
    await signInAs(world.support, world.orgA);

    expect(
      await call(own, {
        serviceModeConfirmed: true,
        organizationId: world.orgA,
      }),
    ).toMatchObject({ success: true });
    expect(received).toEqual([
      expect.objectContaining({
        organizationId: world.orgA,
        actorUserId: world.support.id,
        serviceMode: true,
      }),
    ]);
  });

  it("without a session leads to the sign-in page", async () => {
    signOut();

    await expect(call(own)).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
    await expectNothingHappened();
  });
});

describe("an entry added in service mode", () => {
  it("has the name of the person who wrote it", async () => {
    await signInAs(world.support, world.orgA);

    await add(own, { serviceModeConfirmed: true, organizationId: world.orgA });

    expect(await storedEntries(world.orgA)).toMatchObject([
      { authorName: "marek" },
      { authorId: world.support.id, authorName: "support" },
    ]);
  });
});
