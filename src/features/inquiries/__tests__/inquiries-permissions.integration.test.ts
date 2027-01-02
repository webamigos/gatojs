import {
  afterAll,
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
      inquiries: {
        permissions: {
          "inquiries.view": ["owner", "admin"],
          "inquiries.edit": ["owner", "admin"],
        },
      },
    },
    organizationRoles: {
      reader: {
        base: "member",
        label: { en: "Reader", pl: "Czytelnik" },
        permissions: ["inquiries.view"],
      },
      worker: {
        base: "member",
        label: { en: "Worker", pl: "Pracownik" },
        permissions: ["inquiries.view", "inquiries.edit"],
      },
    },
  },
}));
vi.mock("next/headers", async () => (await import("./next-mocks")).nextHeaders);
vi.mock(
  "next-intl/server",
  async () => (await import("./next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("./next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);

import { prisma } from "@/shared/lib/prisma";
import { assignInquiryCommand } from "../services/commands/assign-inquiry-command";
import { createContactCommand } from "../services/commands/create-contact-command";
import { linkContactCommand } from "../services/commands/link-contact-command";
import { saveNoteCommand } from "../services/commands/save-note-command";
import { getFormQuery } from "../services/queries/get-form-query";
import { getInquiryQuery } from "../services/queries/get-inquiry-query";
import { getStatusChangesQuery } from "../services/queries/get-status-changes-query";
import { listContactMatchesQuery } from "../services/queries/list-contact-matches-query";
import { listFormOptionsQuery } from "../services/queries/list-form-options-query";
import { listInquiriesQuery } from "../services/queries/list-inquiries-query";
import { listMembersQuery } from "../services/queries/list-members-query";
import { ORG_A } from "./inquiries-data";
import {
  createWorld,
  DENIED,
  PAGE_NOT_FOUND,
  received,
  recordEvents,
  REDIRECT_TO_SIGN_IN,
  seedForm,
  signInAs,
  signOut,
  storedInquiries,
  type World,
} from "./inquiries-fixture";
import {
  contactInput,
  contactsTables,
  seedPerson,
} from "./inquiry-contact-fixture";
import {
  changeStatus,
  giveRole,
  seedInquiry,
  storedHistory,
} from "./inquiry-work-fixture";

let world: World;
let formId: string;
let id: string;
let personId: string;

const queries: [string, () => Promise<unknown>][] = [
  ["listInquiries", () => listInquiriesQuery({})],
  ["getInquiry", () => getInquiryQuery(id)],
  ["getStatusChanges", () => getStatusChangesQuery(id)],
  ["listContactMatches", () => listContactMatchesQuery("anna@example.com")],
  ["listMembers", () => listMembersQuery()],
  ["listFormOptions", () => listFormOptionsQuery()],
];

const attempts: [string, () => Promise<{ success: boolean }>][] = [
  ["start", () => changeStatus(id, "start", "new")],
  ["finish", () => changeStatus(id, "finish", "new", { result: "quote" })],
  ["mark-spam", () => changeStatus(id, "mark-spam", "new")],
  ["assign", () => assignInquiryCommand({ id, ownerId: world.olga.id })],
  ["save-note", () => saveNoteCommand({ id, note: "Call", noteBefore: null })],
  ["link-contact", () => linkContactCommand({ id, personId, companyId: null })],
  ["create-contact", () => createContactCommand(contactInput(id))],
];

beforeAll(recordEvents);

beforeEach(async () => {
  world = await createWorld();
  formId = await seedForm(ORG_A);
  id = await seedInquiry(ORG_A, formId);
  personId = await seedPerson(ORG_A, { lastName: "Nowak" });
  await signInAs(world.marek, ORG_A);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a visitor without a session", () => {
  it.each(queries)("is sent to sign in by %s", async (_name, ask) => {
    signOut();

    await expect(ask()).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
  });
});

describe("a member without rights to inquiries", () => {
  it.each(queries)("gets no answer from %s", async (_name, ask) => {
    await expect(ask()).rejects.toMatchObject(PAGE_NOT_FOUND);
  });
});

describe.each(["member", "reader"])(
  "a %s without the right to edit",
  (role) => {
    it.each(attempts)("is denied %s", async (_name, attempt) => {
      await giveRole(world.marek, ORG_A, role);
      const before = await storedInquiries();
      const contacts = await contactsTables();

      expect(await attempt()).toEqual(DENIED);

      expect(await storedInquiries()).toEqual(before);
      expect(await contactsTables()).toEqual(contacts);
      expect(await storedHistory()).toEqual([]);
      expect(received).toEqual([]);
    });
  },
);

describe("a reader", () => {
  beforeEach(() => giveRole(world.marek, ORG_A, "reader"));

  it("sees inquiries with the people and the forms", async () => {
    expect(await listInquiriesQuery({})).toMatchObject({ items: [{ id }] });
    expect(await getInquiryQuery(id)).toMatchObject({ id });
    expect(await listMembersQuery()).toHaveLength(3);
    expect(await listFormOptionsQuery()).toEqual([
      { value: formId, label: "Ask us" },
    ]);
  });

  it("is offered no change of a status, and no form", async () => {
    expect(await getStatusChangesQuery(id)).toEqual([]);
    await expect(getFormQuery(formId)).rejects.toMatchObject(PAGE_NOT_FOUND);
  });
});

describe("a role that may edit inquiries", () => {
  it.each(attempts)("is allowed %s", async (_name, attempt) => {
    await giveRole(world.marek, ORG_A, "worker");

    expect(await attempt()).toMatchObject({ success: true });
    expect(received).toHaveLength(1);
  });
});
