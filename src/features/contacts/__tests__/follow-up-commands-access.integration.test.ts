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
import { addFollowUpCommand } from "../services/commands/add-follow-up-command";
import { addFollowUpReasonsCommand } from "../services/commands/add-follow-up-reasons-command";
import { closeFollowUpCommand } from "../services/commands/close-follow-up-command";
import { deleteFollowUpReasonCommand } from "../services/commands/delete-follow-up-reason-command";
import { saveFollowUpReasonCommand } from "../services/commands/save-follow-up-reason-command";
import { updateFollowUpCommand } from "../services/commands/update-follow-up-command";
import {
  audits,
  COMPANY_NOT_FOUND,
  CONFIRMATION_REQUIRED,
  createWorld,
  forgetTraces,
  leaveOrganization,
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
import {
  ASSIGNEE_NOT_MEMBER,
  REASON_NOT_FOUND,
  seedFollowUp,
  seedReason,
  storedFollowUps,
} from "./follow-ups-fixture";
import { ANNA, contactsTables, seedPerson } from "./people-fixture";

interface Records {
  company: string;
  person: string;
  reason: string;
  followUp: string;
  assignee: string | undefined;
}

type Call = (records: Records, confirmation?: unknown) => Promise<unknown>;

const add: Call = ({ company, person, reason, assignee }, confirmation) =>
  addFollowUpCommand(
    {
      dueOn: "2027-03-10",
      reasonId: reason,
      note: null,
      assigneeId: assignee,
      companyId: company,
      personId: person,
    },
    confirmation,
  );
const addWithEntry: Call = (
  { company, person, reason, assignee },
  confirmation,
) =>
  addEntryCommand(
    {
      kind: "call",
      text: "Signed",
      companyId: company,
      personId: person,
      followUp: {
        dueOn: "2027-03-10",
        reasonId: reason,
        note: null,
        assigneeId: assignee,
      },
    },
    confirmation,
  );
const change: Call = ({ followUp: id, reason, assignee }, confirmation) =>
  updateFollowUpCommand(
    {
      id,
      version: SAVED_VERSION,
      dueOn: "2027-03-10",
      reasonId: reason,
      note: "Changed",
      assigneeId: assignee,
    },
    confirmation,
  );
const close: Call = ({ followUp: id }, confirmation) =>
  closeFollowUpCommand(
    { id, version: SAVED_VERSION, outcome: "done" },
    confirmation,
  );
const rename: Call = ({ reason: id }, confirmation) =>
  saveFollowUpReasonCommand({ id, name: "Renamed" }, confirmation);
const addReasons: Call = (_records, confirmation) =>
  addFollowUpReasonsCommand({ names: ["Late"] }, confirmation);
const removeReason: Call = ({ reason: id }, confirmation) =>
  deleteFollowUpReasonCommand({ id }, confirmation);

const CALLS: [string, Call, number][] = [
  ["adding a follow-up", add, 1],
  ["adding an entry with a follow-up", addWithEntry, 2],
  ["changing a follow-up", change, 1],
  ["closing a follow-up", close, 1],
  ["saving a reason", rename, 1],
  ["adding the usual reasons", addReasons, 1],
  ["deleting a reason", removeReason, 1],
];

let world: World;
let own: Records;
let foreign: Records;
let before: Record<string, unknown>;

async function seedRecords(
  organizationId: string,
  assignee: string,
): Promise<Records> {
  const company = await seedCompany(organizationId, "Northwind");
  const person = await seedPerson(organizationId, ANNA);
  const reason = await seedReason(organizationId, "No answer");
  const followUp = await seedFollowUp(organizationId, "2027-03-05", {
    companyId: company,
    assigneeId: assignee,
  });
  return { company, person, reason, followUp, assignee };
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
  own = await seedRecords(world.orgA, world.marek.id);
  foreign = await seedRecords(world.orgB, world.celina.id);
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

describe("the follow-ups and the reasons of another organization", () => {
  it("are not found and stay as they were", async () => {
    expect(await add(foreign)).toEqual(COMPANY_NOT_FOUND);
    expect(await addWithEntry(foreign)).toEqual(COMPANY_NOT_FOUND);
    expect(await change(foreign)).toEqual(NOT_FOUND);
    expect(await close(foreign)).toEqual(NOT_FOUND);
    expect(await rename(foreign)).toEqual(REASON_NOT_FOUND);
    expect(await removeReason(foreign)).toEqual(REASON_NOT_FOUND);
    await expectNothingHappened();
  });

  it("do not mix with the own ones in one follow-up", async () => {
    for (const call of [add, addWithEntry]) {
      expect(await call({ ...own, company: foreign.company })).toEqual(
        COMPANY_NOT_FOUND,
      );
      expect(await call({ ...own, person: foreign.person })).toEqual(
        PERSON_NOT_FOUND,
      );
    }
    for (const call of [add, addWithEntry, change]) {
      expect(await call({ ...own, reason: foreign.reason })).toEqual(
        REASON_NOT_FOUND,
      );
      expect(await call({ ...own, assignee: foreign.assignee })).toEqual(
        ASSIGNEE_NOT_MEMBER,
      );
    }
    await expectNothingHappened();
  });
});

describe.each(CALLS)("%s", (_name, call, events) => {
  it("works for an owner of the organization", async () => {
    expect(await call(own)).toMatchObject({ success: true });
    expect(received).toHaveLength(events);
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
    expect(received).toHaveLength(events);
    expect(received[0]).toMatchObject({
      organizationId: world.orgA,
      actorUserId: world.support.id,
      serviceMode: true,
    });
  });

  it("without a session leads to the sign-in page", async () => {
    signOut();

    await expect(call(own)).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
    await expectNothingHappened();
  });
});

describe("the assignee of a follow-up saved by support in service mode", () => {
  const confirmed = () => ({
    serviceModeConfirmed: true,
    organizationId: world.orgA,
  });

  beforeEach(() => signInAs(world.support, world.orgA));

  it.each([
    ["a new follow-up", add],
    ["an entry with a follow-up", addWithEntry],
  ])("is nobody in %s that names none", async (_name, call) => {
    const unnamed = { ...own, assignee: undefined };

    expect(await call(unnamed, confirmed())).toMatchObject({ success: true });

    expect(await storedFollowUps(world.orgA)).toMatchObject([
      { id: own.followUp, assigneeId: world.marek.id },
      { assigneeId: null, createdById: world.support.id, closedAt: null },
    ]);
  });

  it.each([
    ["a new follow-up", add],
    ["an entry with a follow-up", addWithEntry],
  ])("may not be support itself in %s", async (_name, call) => {
    expect(
      await call({ ...own, assignee: world.support.id }, confirmed()),
    ).toEqual(ASSIGNEE_NOT_MEMBER);
    await expectNothingHappened();
  });

  it.each([
    ["nobody when the saved one left the organization", true],
    ["the saved one who is still a member", false],
  ])("is in the next follow-up %s", async (_name, hasLeft) => {
    if (hasLeft) {
      await leaveOrganization(world.marek, world.orgA);
    }

    expect(
      await closeFollowUpCommand(
        {
          id: own.followUp,
          version: SAVED_VERSION,
          outcome: "done",
          next: { dueOn: "2027-03-20", note: null },
        },
        confirmed(),
      ),
    ).toEqual({ success: true });

    expect(await storedFollowUps(world.orgA)).toMatchObject([
      {
        id: own.followUp,
        assigneeId: world.marek.id,
        closedById: world.support.id,
      },
      {
        assigneeId: hasLeft ? null : world.marek.id,
        createdById: world.support.id,
        closedAt: null,
      },
    ]);
  });
});
