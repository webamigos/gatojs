import {
  afterAll,
  afterEach,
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
      contacts: {
        permissions: {
          "contacts.view": ["owner", "admin"],
          "contacts.edit": ["owner", "admin"],
        },
      },
    },
    organizationRoles: {
      reader: {
        base: "member",
        label: { en: "Reader", pl: "Czytelnik" },
        permissions: ["contacts.view"],
      },
      seller: {
        base: "member",
        label: { en: "Seller", pl: "Handlowiec" },
        permissions: ["contacts.edit", "contacts.erase"],
      },
      keeper: {
        base: "member",
        label: { en: "Keeper", pl: "Opiekun" },
        permissions: ["contacts.manage"],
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
import { addFollowUpCommand } from "../services/commands/add-follow-up-command";
import { addFollowUpReasonsCommand } from "../services/commands/add-follow-up-reasons-command";
import { closeFollowUpCommand } from "../services/commands/close-follow-up-command";
import { deleteFollowUpReasonCommand } from "../services/commands/delete-follow-up-reason-command";
import { erasePersonCommand } from "../services/commands/erase-person-command";
import { saveFollowUpReasonCommand } from "../services/commands/save-follow-up-reason-command";
import { updateFollowUpCommand } from "../services/commands/update-follow-up-command";
import { getFollowUpChoicesQuery } from "../services/queries/get-follow-up-choices-query";
import { listFollowUpReasonsQuery } from "../services/queries/list-follow-up-reasons-query";
import { listOpenFollowUpsQuery } from "../services/queries/list-open-follow-ups-query";
import {
  COMPANY_NOT_FOUND,
  createWorld,
  DENIED,
  giveRole,
  NOT_FOUND,
  NOW,
  PAGE_NOT_FOUND,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import {
  notesAbout,
  REASON_IN_USE,
  seedFollowUp,
  seedReason,
} from "./follow-ups-fixture";
import { ANNA, contactsTables, linkPerson, seedPerson } from "./people-fixture";

let world: World;
let ownCompany: string;
let companyOfOlga: string;
let anna: string;
let used: string;
let spare: string;
let own: string;
let ofOlga: string;

const add = (companyId: string) => () =>
  addFollowUpCommand({
    dueOn: "2027-03-10",
    reasonId: null,
    note: null,
    companyId,
    personId: null,
  });
const change = (id: string) => () =>
  updateFollowUpCommand({
    id,
    version: SAVED_VERSION,
    dueOn: "2027-03-10",
    reasonId: null,
    note: "Changed",
    assigneeId: null,
  });
const close = (id: string) => () =>
  closeFollowUpCommand({ id, version: SAVED_VERSION, outcome: "done" });

const reasonCalls = () => [
  () => saveFollowUpReasonCommand({ name: "Late" }),
  () => addFollowUpReasonsCommand({ names: ["Later"] }),
  () => deleteFollowUpReasonCommand({ id: spare }),
];
const followUpCalls = () => [add(ownCompany), change(own), close(own)];
const readCalls = () => [
  () => listOpenFollowUpsQuery({ companyId: ownCompany }),
  () => listOpenFollowUpsQuery({ companyId: "northwind" }),
  listFollowUpReasonsQuery,
  getFollowUpChoicesQuery,
];

async function expectNoChange(
  calls: (() => Promise<unknown>)[],
  answer: object,
): Promise<void> {
  const before = await contactsTables();
  for (const call of calls) {
    expect(await call()).toEqual(answer);
  }
  expect(await contactsTables()).toEqual(before);
}

async function expectNoPage(calls: (() => Promise<unknown>)[]): Promise<void> {
  for (const call of calls) {
    await expect(call()).rejects.toMatchObject(PAGE_NOT_FOUND);
  }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  ownCompany = await seedCompany(world.orgA, "Own", {
    ownerId: world.marek.id,
  });
  companyOfOlga = await seedCompany(world.orgA, "Of Olga", {
    ownerId: world.olga.id,
  });
  anna = await seedPerson(world.orgA, ANNA);
  await linkPerson(world.orgA, ownCompany, anna);
  used = await seedReason(world.orgA, "No answer");
  spare = await seedReason(world.orgA, "Quote sent");
  const assigneeId = world.marek.id;
  own = await seedFollowUp(world.orgA, "2027-03-10", {
    companyId: ownCompany,
    assigneeId,
  });
  ofOlga = await seedFollowUp(world.orgA, "2027-03-10", {
    companyId: companyOfOlga,
    reasonId: used,
    assigneeId,
  });
  await signInAs(world.marek, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a member without any right to contacts", () => {
  it("reads and changes nothing, also an own follow-up", async () => {
    await expectNoPage(readCalls());
    await expectNoChange([...followUpCalls(), ...reasonCalls()], DENIED);
  });
});

describe("a role that may only see contacts", () => {
  beforeEach(() => giveRole(world.marek, world.orgA, "reader"));

  it("reads the follow-ups and the reasons, and changes nothing", async () => {
    expect(
      await listOpenFollowUpsQuery({ companyId: ownCompany }),
    ).toMatchObject([{ id: own }]);
    expect(await listFollowUpReasonsQuery()).toHaveLength(2);
    expect(await getFollowUpChoicesQuery()).toMatchObject({
      userId: world.marek.id,
    });
    await expectNoChange([...followUpCalls(), ...reasonCalls()], DENIED);
  });
});

describe("a role that may change contacts and not see all of them", () => {
  beforeEach(() => giveRole(world.marek, world.orgA, "seller"));

  it("does not find a follow-up of a company it does not own", async () => {
    await expectNoChange([change(ofOlga), close(ofOlga)], NOT_FOUND);
    await expectNoChange([add(companyOfOlga)], COMPANY_NOT_FOUND);
  });

  it("closes a follow-up of an own company and adds one", async () => {
    expect(await close(own)()).toEqual({ success: true });
    expect(await add(ownCompany)()).toMatchObject({ success: true });
  });

  it("does not change the reasons", async () => {
    await expectNoChange(reasonCalls(), DENIED);
  });

  it("removes with an own person also the follow-ups of a hidden company", async () => {
    await seedFollowUp(world.orgA, "2027-03-10", {
      companyId: companyOfOlga,
      personId: anna,
      note: "Hidden",
    });

    expect(await erasePersonCommand({ id: anna, typedName: "Nowak" })).toEqual({
      success: true,
    });

    expect(await notesAbout(anna)).toEqual([]);
  });
});

describe("a role that may only manage the reasons", () => {
  beforeEach(() => giveRole(world.marek, world.orgA, "keeper"));

  it("changes the reasons and no follow-up", async () => {
    await expectNoChange(followUpCalls(), DENIED);
    await expectNoPage(readCalls());
    for (const call of reasonCalls()) {
      expect(await call()).toMatchObject({ success: true });
    }
  });

  it("does not delete a reason used by a follow-up it may not see", async () => {
    await expectNoChange(
      [() => deleteFollowUpReasonCommand({ id: used })],
      REASON_IN_USE,
    );
  });
});
