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
import { changeFormAddressCommand } from "../services/commands/change-form-address-command";
import { closeFormCommand } from "../services/commands/close-form-command";
import { createFormCommand } from "../services/commands/create-form-command";
import { openFormCommand } from "../services/commands/open-form-command";
import { submitInquiryCommand } from "../services/commands/submit-inquiry-command";
import { updateFormCommand } from "../services/commands/update-form-command";
import { ADDRESS, FORM_FIELDS, ORG_A } from "./inquiries-data";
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

  const created = await createFormCommand(FORM_FIELDS, confirmation);
  const id = await seedForm(ORG_A);
  await updateFormCommand(
    { ...FORM_FIELDS, id, version: SAVED_VERSION },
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

it("a received inquiry gets no entry of the log", async () => {
  await seedForm(ORG_A);

  expect(await submitInquiryCommand(ADDRESS, inquiryInput())).toEqual(SENT);

  expect(received.map(({ name }) => name)).toEqual(["inquiries.received"]);
  expect(audits).toEqual([]);
});
