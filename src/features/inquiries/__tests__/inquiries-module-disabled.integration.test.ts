import { afterAll, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: { inquiries: { enabled: false } },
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
import { changeFormAddressCommand } from "../services/commands/change-form-address-command";
import { changeStatusCommand } from "../services/commands/change-status-command";
import { closeFormCommand } from "../services/commands/close-form-command";
import { createContactCommand } from "../services/commands/create-contact-command";
import { createFormCommand } from "../services/commands/create-form-command";
import { linkContactCommand } from "../services/commands/link-contact-command";
import { openFormCommand } from "../services/commands/open-form-command";
import { saveNoteCommand } from "../services/commands/save-note-command";
import { submitInquiryCommand } from "../services/commands/submit-inquiry-command";
import { updateFormCommand } from "../services/commands/update-form-command";
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import { publicFormAt } from "../services/public-form";
import { getFormQuery } from "../services/queries/get-form-query";
import { getInquiryQuery } from "../services/queries/get-inquiry-query";
import { getSettingsQuery } from "../services/queries/get-settings-query";
import { getStatusChangesQuery } from "../services/queries/get-status-changes-query";
import { listContactMatchesQuery } from "../services/queries/list-contact-matches-query";
import { listFormOptionsQuery } from "../services/queries/list-form-options-query";
import { listFormsQuery } from "../services/queries/list-forms-query";
import { listInquiriesQuery } from "../services/queries/list-inquiries-query";
import { listMembersQuery } from "../services/queries/list-members-query";
import { withInquiryForm } from "../services/with-inquiry-form";
import { ADDRESS, FORM_INPUT, ORG_A, OTHER_KEY } from "./inquiries-data";
import {
  createWorld,
  FORM_CLOSED,
  inquiryInput,
  PAGE_NOT_FOUND,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  seedForm,
  signInAs,
  storedForms,
  storedInquiries,
} from "./inquiries-fixture";
import {
  contactInput,
  contactsTables,
  seedPerson,
} from "./inquiry-contact-fixture";
import { seedInquiry } from "./inquiry-work-fixture";

let open: string;
let closed: string;
let inquiry: string;
let owner: string;
let personId: string;

async function storedRows(): Promise<unknown[]> {
  return [
    await storedForms(),
    await storedInquiries(),
    await contactsTables(),
    await prisma.inquirySettings.count({ where: { organizationId: ORG_A } }),
  ];
}

beforeEach(async () => {
  const { olga } = await createWorld();
  open = await seedForm(ORG_A);
  closed = await seedForm(ORG_A, { key: OTHER_KEY, closedAt: SAVED_AT });
  inquiry = await seedInquiry(ORG_A, open);
  owner = olga.id;
  personId = await seedPerson(ORG_A, { lastName: "Nowak" });
  await signInAs(olga, ORG_A);
});

afterAll(async () => {
  await prisma.$disconnect();
});

it("a form of a module that is off looks like a closed one", async () => {
  const visited: string[] = [];

  expect(
    await withInquiryForm(ADDRESS, async ({ id }) => visited.push(id)),
  ).toEqual({ status: "closed" });
  expect(visited).toEqual([]);
  expect(await publicFormAt(ADDRESS)).toBeNull();
  expect(
    await submitInquiryCommand(
      ADDRESS,
      inquiryInput({ openedAt: Date.now() - 60_000 }),
    ),
  ).toEqual(FORM_CLOSED);
  expect(await storedInquiries()).toHaveLength(1);
});

it.each([
  ["createForm", () => createFormCommand(FORM_INPUT)],
  [
    "updateForm",
    () =>
      updateFormCommand({ ...FORM_INPUT, id: open, version: SAVED_VERSION }),
  ],
  ["changeFormAddress", () => changeFormAddressCommand({ id: open })],
  ["closeForm", () => closeFormCommand({ id: open })],
  ["openForm", () => openFormCommand({ id: closed })],
  [
    "changeStatus",
    () =>
      changeStatusCommand({
        recordId: inquiry,
        transition: "start",
        from: "new",
      }),
  ],
  ["assign", () => assignInquiryCommand({ id: inquiry, ownerId: owner })],
  [
    "saveNote",
    () => saveNoteCommand({ id: inquiry, note: "Call", noteBefore: null }),
  ],
  [
    "linkContact",
    () => linkContactCommand({ id: inquiry, personId, companyId: null }),
  ],
  ["createContact", () => createContactCommand(contactInput(inquiry))],
  [
    "updateSettings",
    () => updateSettingsCommand({ version: null, keepMonths: 24 }),
  ],
])("%s of a module that is off writes nothing", async (_name, attempt) => {
  const before = await storedRows();

  expect(await attempt()).toEqual(SAVE_FAILED);
  expect(await storedRows()).toEqual(before);
});

it("an owner does not find the forms of a module that is off", async () => {
  await expect(listFormsQuery()).rejects.toMatchObject(PAGE_NOT_FOUND);
  await expect(getFormQuery(open)).rejects.toMatchObject(PAGE_NOT_FOUND);
});

it.each([
  ["listInquiries", () => listInquiriesQuery({})],
  ["getInquiry", () => getInquiryQuery(inquiry)],
  ["getStatusChanges", () => getStatusChangesQuery(inquiry)],
  ["getSettings", () => getSettingsQuery()],
  ["listContactMatches", () => listContactMatchesQuery("anna@example.com")],
  ["listMembers", () => listMembersQuery()],
  ["listFormOptions", () => listFormOptionsQuery()],
])("%s of a module that is off is not found", async (_name, ask) => {
  await expect(ask()).rejects.toMatchObject(PAGE_NOT_FOUND);
});
