import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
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
vi.mock("../inquiry-check", () => ({
  checkInquiry: async () => "accept",
}));

import { auditSinks } from "@/server-registry.generated";
import type { AuditEvent } from "@/shared/lib/audit";
import { prisma } from "@/shared/lib/prisma";
import { assignInquiryCommand } from "../services/commands/assign-inquiry-command";
import { changeFormAddressCommand } from "../services/commands/change-form-address-command";
import { closeFormCommand } from "../services/commands/close-form-command";
import { createFormCommand } from "../services/commands/create-form-command";
import { linkContactCommand } from "../services/commands/link-contact-command";
import { openFormCommand } from "../services/commands/open-form-command";
import { saveNoteCommand } from "../services/commands/save-note-command";
import { submitInquiryCommand } from "../services/commands/submit-inquiry-command";
import { updateFormCommand } from "../services/commands/update-form-command";
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import { ADDRESS, FORM_INPUT, ORG_A } from "./inquiries-data";
import {
  confirmationOf,
  createWorld,
  inquiryInput,
  NOW,
  received,
  recordEvents,
  SAVED_VERSION,
  seedForm,
  SENT,
  signInAs,
  type World,
} from "./inquiries-fixture";
import { linkPerson, seedCompany, seedPerson } from "./inquiry-contact-fixture";
import { changeStatus, seedInquiry } from "./inquiry-work-fixture";

const audits: AuditEvent[] = [];
let world: World;

beforeAll(() => {
  recordEvents();
  (auditSinks as unknown as unknown[]).push(async (event: AuditEvent) => {
    audits.push(structuredClone(event));
  });
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  audits.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

it("every change of a form by support in service mode gets an entry of the log", async () => {
  await signInAs(world.support, ORG_A);
  const confirmation = confirmationOf(ORG_A);

  const created = await createFormCommand(FORM_INPUT, confirmation);
  const id = await seedForm(ORG_A);
  await updateFormCommand(
    { ...FORM_INPUT, id, version: SAVED_VERSION },
    confirmation,
  );
  await changeFormAddressCommand({ id }, confirmation);
  await closeFormCommand({ id }, confirmation);
  await openFormCommand({ id }, confirmation);

  const entry = {
    organizationId: ORG_A,
    actorUserId: world.support.id,
    serviceMode: true,
    impersonatedBy: null,
    action: "inquiries.form-changed",
    entityType: "inquiries.form",
    entityId: id,
  };
  expect(audits).toEqual([
    { ...entry, entityId: created.data?.id, newData: { change: "created" } },
    { ...entry, newData: { change: "updated" } },
    { ...entry, newData: { change: "address-changed" } },
    { ...entry, newData: { change: "closed" } },
    { ...entry, newData: { change: "opened" } },
  ]);
});

it("every change of an inquiry by support in service mode gets an entry of the log, without the note", async () => {
  const id = await seedInquiry(ORG_A, await seedForm(ORG_A));
  await signInAs(world.support, ORG_A);
  const confirmation = confirmationOf(ORG_A);

  await assignInquiryCommand({ id, ownerId: world.marek.id }, confirmation);
  await saveNoteCommand(
    { id, note: "SECRET-NOTE", noteBefore: null },
    confirmation,
  );
  await changeStatus(id, "finish", "new", { result: "quote" }, confirmation);

  const entry = {
    organizationId: ORG_A,
    actorUserId: world.support.id,
    serviceMode: true,
    impersonatedBy: null,
    entityType: "inquiries.inquiry",
    entityId: id,
  };
  expect(audits).toEqual([
    {
      ...entry,
      action: "inquiries.assigned",
      newData: { ownerId: world.marek.id },
    },
    { ...entry, action: "inquiries.note-saved" },
    expect.objectContaining({
      ...entry,
      action: "workflow.status_changed",
      oldData: { status: "new" },
      newData: { status: "done", transition: "finish" },
    }),
  ]);
  expect(JSON.stringify(audits)).not.toMatch(/SECRET-NOTE|anna/i);
});

it("a link to a contact and new settings by support in service mode get an entry of the log", async () => {
  const id = await seedInquiry(ORG_A, await seedForm(ORG_A));
  const personId = await seedPerson(ORG_A, { lastName: "Nowak" });
  const companyId = await seedCompany(ORG_A, "Northwind");
  await linkPerson(ORG_A, companyId, personId);
  await signInAs(world.support, ORG_A);
  const confirmation = confirmationOf(ORG_A);

  await linkContactCommand({ id, personId, companyId }, confirmation);
  await updateSettingsCommand({ version: null, keepMonths: 24 }, confirmation);

  const origin = {
    organizationId: ORG_A,
    actorUserId: world.support.id,
    serviceMode: true,
    impersonatedBy: null,
  };
  expect(audits).toEqual([
    {
      ...origin,
      action: "inquiries.contact-linked",
      entityType: "inquiries.inquiry",
      entityId: id,
      newData: { personId, companyId },
    },
    {
      ...origin,
      action: "inquiries.settings-changed",
      entityType: "inquiries.settings",
      entityId: ORG_A,
      newData: { keepMonths: 24 },
    },
  ]);
});

it("a received inquiry gets no entry of the log", async () => {
  await seedForm(ORG_A);

  expect(await submitInquiryCommand(ADDRESS, inquiryInput())).toEqual(SENT);

  expect(received.map(({ name }) => name)).toEqual(["inquiries.received"]);
  expect(audits).toEqual([]);
});
