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
    modules: { contacts: { access: { roles: ["owner"] } } },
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
import { saveFollowUpReasonCommand } from "../services/commands/save-follow-up-reason-command";
import { updateFollowUpCommand } from "../services/commands/update-follow-up-command";
import { getFollowUpChoicesQuery } from "../services/queries/get-follow-up-choices-query";
import { listFollowUpReasonsQuery } from "../services/queries/list-follow-up-reasons-query";
import { listOpenFollowUpsQuery } from "../services/queries/list-open-follow-ups-query";
import {
  createWorld,
  DENIED,
  giveRole,
  NOW,
  PAGE_NOT_FOUND,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { seedFollowUp, seedReason } from "./follow-ups-fixture";
import { contactsTables } from "./people-fixture";

const PLAN = { dueOn: "2027-03-10", reasonId: null, note: null };

let world: World;
let companyId: string;
let id: string;
let reason: string;

const COMMANDS: [string, () => Promise<unknown>][] = [
  [
    "adding a follow-up",
    () => addFollowUpCommand({ ...PLAN, companyId, personId: null }),
  ],
  [
    "changing a follow-up",
    () =>
      updateFollowUpCommand({
        ...PLAN,
        id,
        version: SAVED_VERSION,
        note: "Changed",
        assigneeId: null,
      }),
  ],
  [
    "closing a follow-up",
    () => closeFollowUpCommand({ id, version: SAVED_VERSION, outcome: "done" }),
  ],
  ["saving a reason", () => saveFollowUpReasonCommand({ name: "Late" })],
  [
    "adding the usual reasons",
    () => addFollowUpReasonsCommand({ names: ["Late"] }),
  ],
  ["deleting a reason", () => deleteFollowUpReasonCommand({ id: reason })],
];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  companyId = await seedCompany(world.orgA, "Northwind");
  reason = await seedReason(world.orgA, "No answer");
  id = await seedFollowUp(world.orgA, "2027-03-10", { companyId });
  await giveRole(world.marek, world.orgA, "admin");
  await signInAs(world.marek, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("contacts that the project opened only to owners", () => {
  it.each(COMMANDS)(
    "refuse %s to an admin, who has the permission itself",
    async (_name, command) => {
      const before = await contactsTables();

      expect(await command()).toEqual(DENIED);
      expect(await contactsTables()).toEqual(before);

      await signInAs(world.olga, world.orgA);
      expect(await command()).toMatchObject({ success: true });
    },
  );

  it("show an admin no follow-ups and no reasons", async () => {
    for (const read of [
      () => listOpenFollowUpsQuery({ companyId }),
      listFollowUpReasonsQuery,
      getFollowUpChoicesQuery,
    ]) {
      await expect(read()).rejects.toMatchObject(PAGE_NOT_FOUND);
    }
  });
});
