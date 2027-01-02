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
import { createCompanyCommand } from "../services/commands/create-company-command";
import { deleteGroupCommand } from "../services/commands/delete-group-command";
import { erasePersonCommand } from "../services/commands/erase-person-command";
import { linkPersonCommand } from "../services/commands/link-person-command";
import { restorePersonCommand } from "../services/commands/restore-person-command";
import { updateCompanyCommand } from "../services/commands/update-company-command";
import { updatePersonCommand } from "../services/commands/update-person-command";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  received,
  recordTraces,
  refuseCommitsOf,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { ANNA, contactsTables, seedGroup, seedPerson } from "./people-fixture";
import {
  jobsInstalled,
  queue,
  queuedJobs,
  queueJobOfEvents,
  refusedJobs,
  refuseJobs,
} from "./queue-fixture";

let world: World;
let companyId: string;
let anna: string;
let archived: string;
let groupId: string;

interface Write {
  event: string;
  table: Parameters<typeof refuseCommitsOf>[0];
  write: () => Promise<unknown>;
}

const WRITES: Write[] = [
  {
    event: "contacts.person-archived",
    table: "contact_people",
    write: () => archivePersonCommand({ recordId: anna }),
  },
  {
    event: "contacts.person-restored",
    table: "contact_people",
    write: () => restorePersonCommand({ recordId: archived }),
  },
  {
    event: "contacts.person-updated",
    table: "contact_people",
    write: () =>
      updatePersonCommand({
        ...ANNA,
        id: anna,
        version: SAVED_VERSION,
        phone: "200",
      }),
  },
  {
    event: "contacts.person-linked",
    table: "contact_company_people",
    write: () =>
      linkPersonCommand({ companyId, personId: anna, jobTitle: null }),
  },
  {
    event: "contacts.person-erased",
    table: "contact_people",
    write: () => erasePersonCommand({ id: anna, typedName: "Nowak" }),
  },
  {
    event: "contacts.company-created",
    table: "contact_companies",
    write: () => createCompanyCommand({ name: "Contoso" }),
  },
  {
    event: "contacts.company-updated",
    table: "contact_companies",
    write: () =>
      updateCompanyCommand({
        id: companyId,
        version: SAVED_VERSION,
        city: "Sopot",
      }),
  },
  {
    event: "contacts.group-deleted",
    table: "contact_company_groups",
    write: () => deleteGroupCommand({ id: groupId }),
  },
];

beforeAll(() => {
  recordTraces();
  queueJobOfEvents(WRITES.map(({ event }) => event));
});

beforeEach(async () => {
  world = await createWorld();
  companyId = await seedCompany(world.orgA, "Northwind");
  anna = await seedPerson(world.orgA, ANNA);
  archived = await seedPerson(world.orgA, { ...ANNA, archivedAt: SAVED_AT });
  groupId = await seedGroup(world.orgA, "Wholesale");
  await signInAs(world.olga, world.orgA);
  forgetTraces();
  refuseJobs();
});

afterEach(allowWrites);

afterAll(async () => {
  await prisma.$disconnect();
});

describe.each(WRITES)("the change that sends $event", (change) => {
  const { event, table, write } = change;

  it("saves nothing when the job of its event cannot be queued", async () => {
    const before = await contactsTables();

    expect(await write()).toEqual(SAVE_FAILED);

    expect(refusedJobs).toEqual([event]);
    expect(await contactsTables()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it.skipIf(!jobsInstalled)(
    "leaves no job and no event when the commit fails after the event",
    async () => {
      queue.refuses = false;
      const before = await contactsTables();
      await refuseCommitsOf(table);

      expect(await write()).toEqual(SAVE_FAILED);

      expect(await queuedJobs()).toEqual([]);
      expect(await contactsTables()).toEqual(before);
      expect(received).toEqual([]);
      expect(audits).toEqual([]);

      await allowWrites();
      expect(await write()).toMatchObject({ success: true });
      expect(await queuedJobs()).toEqual([{ job: "probe.contacts-changed" }]);
      expect(received.map(({ name }) => name)).toEqual([event]);
    },
  );
});
