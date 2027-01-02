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
import { archivePersonCommand } from "../services/commands/archive-person-command";
import { createPersonCommand } from "../services/commands/create-person-command";
import { deleteGroupCommand } from "../services/commands/delete-group-command";
import { erasePersonCommand } from "../services/commands/erase-person-command";
import { linkPersonCommand } from "../services/commands/link-person-command";
import { restorePersonCommand } from "../services/commands/restore-person-command";
import { saveGroupCommand } from "../services/commands/save-group-command";
import { setPrimaryPersonCommand } from "../services/commands/set-primary-person-command";
import { unlinkPersonCommand } from "../services/commands/unlink-person-command";
import { updatePersonCommand } from "../services/commands/update-person-command";
import {
  audits,
  CONFIRMATION_REQUIRED,
  createWorld,
  DENIED,
  forgetTraces,
  NOT_FOUND,
  NOW,
  received,
  recordTraces,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  signOut,
  type World,
} from "./contacts-fixture";
import {
  ANNA,
  contactsTables,
  linkPerson,
  seedGroup,
  seedPerson,
} from "./people-fixture";

interface Records {
  company: string;
  person: string;
  archived: string;
  group: string;
}

type Call = (records: Records, confirmation?: unknown) => Promise<unknown>;

const SOME_NOT_FOUND = expect.objectContaining({
  success: false,
  code: expect.stringMatching(
    /^(core\.record-not-found|contacts\.(company|person)-not-(found|linked))$/,
  ),
});

const edits: [string, Call][] = [
  [
    "changing a person",
    ({ person: id }, confirmation) =>
      updatePersonCommand(
        { id, version: SAVED_VERSION, ...ANNA, phone: "200" },
        confirmation,
      ),
  ],
  [
    "linking a person",
    ({ company: companyId, person: personId }, confirmation) =>
      linkPersonCommand(
        { companyId, personId, jobTitle: "Director" },
        confirmation,
      ),
  ],
  [
    "unlinking a person",
    ({ company: companyId, person: personId }, confirmation) =>
      unlinkPersonCommand({ companyId, personId }, confirmation),
  ],
  [
    "choosing the main person",
    ({ company: companyId, person: personId }, confirmation) =>
      setPrimaryPersonCommand({ companyId, personId }, confirmation),
  ],
];

const archives: [string, Call][] = [
  [
    "archiving a person",
    ({ person: recordId }, confirmation) =>
      archivePersonCommand({ recordId }, confirmation),
  ],
  [
    "restoring a person",
    ({ archived: recordId }, confirmation) =>
      restorePersonCommand({ recordId }, confirmation),
  ],
  [
    "removing the data of a person",
    ({ person: id }, confirmation) =>
      erasePersonCommand({ id, typedName: "Nowak" }, confirmation),
  ],
];

const others: [string, Call][] = [
  [
    "adding a person",
    (_records, confirmation) => createPersonCommand(ANNA, confirmation),
  ],
  [
    "saving a group",
    (_records, confirmation) =>
      saveGroupCommand({ name: "Retail" }, confirmation),
  ],
  [
    "deleting a group",
    ({ group: id }, confirmation) => deleteGroupCommand({ id }, confirmation),
  ],
];

let world: World;
let own: Records;
let foreign: Records;
let before: Record<string, unknown>;

async function seedRecords(organizationId: string): Promise<Records> {
  const person = await seedPerson(organizationId, ANNA);
  const company = await seedCompany(organizationId, "Northwind");
  await linkPerson(organizationId, company, person, "Accountant");
  return {
    company,
    person,
    archived: await seedPerson(organizationId, {
      ...ANNA,
      archivedAt: SAVED_AT,
    }),
    group: await seedGroup(organizationId, "Wholesale"),
  };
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
  await signInAs(world.olga, world.orgA);
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe.each([...edits, ...archives])(
  "%s of another organization",
  (_name, call) => {
    it("does not find the records and leaves them as they were", async () => {
      expect(await call(foreign)).toEqual(SOME_NOT_FOUND);
      await expectNothingHappened();
    });
  },
);

describe.each(edits.slice(1))("%s across two organizations", (_name, call) => {
  it("does not join a person and a company of different ones", async () => {
    expect(await call({ ...own, person: foreign.person })).toEqual(
      SOME_NOT_FOUND,
    );
    expect(await call({ ...own, company: foreign.company })).toEqual(
      SOME_NOT_FOUND,
    );
    await expectNothingHappened();
  });
});

describe("a change and the archive of a foreign person", () => {
  it("answer as for a company", async () => {
    for (const [, call] of [edits[0], archives[0], archives[1]] as [
      string,
      Call,
    ][]) {
      expect(await call(foreign)).toEqual(NOT_FOUND);
    }
  });
});

describe("a member", () => {
  beforeEach(() => signInAs(world.marek, world.orgA));

  it.each([...edits, ...others.slice(0, 1)])(
    "has the right to: %s",
    async (_name, call) => {
      expect(await call(own)).toMatchObject({ success: true });
    },
  );

  it.each([...archives, ...others.slice(1)])(
    "is denied: %s",
    async (_name, call) => {
      expect(await call(own)).toEqual(DENIED);
      expect(await call(foreign)).toEqual(DENIED);
      await expectNothingHappened();
    },
  );
});

describe.each([...edits, ...archives, ...others])("%s", (_name, call) => {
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
