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
import { changeFormAddressCommand } from "../services/commands/change-form-address-command";
import { closeFormCommand } from "../services/commands/close-form-command";
import { createFormCommand } from "../services/commands/create-form-command";
import { openFormCommand } from "../services/commands/open-form-command";
import { submitInquiryCommand } from "../services/commands/submit-inquiry-command";
import { updateFormCommand } from "../services/commands/update-form-command";
import { publicFormAt } from "../services/public-form";
import { getFormQuery } from "../services/queries/get-form-query";
import { listFormsQuery } from "../services/queries/list-forms-query";
import { withInquiryForm } from "../services/with-inquiry-form";
import { ADDRESS, FORM_FIELDS, ORG_A, OTHER_KEY } from "./inquiries-data";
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

let open: string;
let closed: string;

beforeEach(async () => {
  const { olga } = await createWorld();
  open = await seedForm(ORG_A);
  closed = await seedForm(ORG_A, { key: OTHER_KEY, closedAt: SAVED_AT });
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
  expect(await storedInquiries()).toEqual([]);
});

it.each([
  ["createForm", () => createFormCommand(FORM_FIELDS)],
  [
    "updateForm",
    () =>
      updateFormCommand({ ...FORM_FIELDS, id: open, version: SAVED_VERSION }),
  ],
  ["changeFormAddress", () => changeFormAddressCommand({ id: open })],
  ["closeForm", () => closeFormCommand({ id: open })],
  ["openForm", () => openFormCommand({ id: closed })],
])("%s of a module that is off writes nothing", async (_name, attempt) => {
  const before = await storedForms();

  expect(await attempt()).toEqual(SAVE_FAILED);
  expect(await storedForms()).toEqual(before);
});

it("an owner does not find the forms of a module that is off", async () => {
  await expect(listFormsQuery()).rejects.toMatchObject(PAGE_NOT_FOUND);
  await expect(getFormQuery(open)).rejects.toMatchObject(PAGE_NOT_FOUND);
});
