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
vi.mock(
  "next/headers",
  async () => (await import("../../../__tests__/next-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../../__tests__/next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("../../../__tests__/next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("../../../__tests__/next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);

import { prisma } from "@/shared/lib/prisma";
import {
  KEY,
  ORG_A,
  ORG_B,
  OTHER_KEY,
} from "../../../__tests__/inquiries-data";
import {
  createWorld,
  FORM_KEY,
  INVALID_INPUT,
  NOT_FOUND,
  NOW,
  OLD_VERSION,
  received,
  RECORD_CHANGED,
  recordEvents,
  SAVED_AT,
  SAVED_VERSION,
  seedForm,
  sentEvents,
  signInAs,
  storedForm,
  storedForms,
  UNKNOWN_ID,
  type World,
} from "../../../__tests__/inquiries-fixture";
import { changeFormAddressCommand } from "../change-form-address-command";
import { closeFormCommand } from "../close-form-command";
import { createFormCommand } from "../create-form-command";
import { openFormCommand } from "../open-form-command";
import { updateFormCommand } from "../update-form-command";

const INPUT = {
  title: " Ask about a course ",
  introduction: "",
  consentText: " I agree ",
  locale: "pl",
  nameField: "required",
  phoneField: "off",
  companyField: "optional",
  isConfirmationOn: false,
  notifiedUserIds: [],
};
const SAVED_FIELDS = {
  title: "Ask about a course",
  introduction: null,
  consentText: "I agree",
  locale: "pl",
  nameField: "required",
  phoneField: "off",
  companyField: "optional",
  isConfirmationOn: false,
  notifiedUserIds: [],
};

let world: World;

function changed(formId: string, change: string) {
  return { name: "inquiries.form-changed", payload: { formId, change } };
}

beforeAll(recordEvents);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, ORG_A);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("adding a form", () => {
  it("saves an open form of this organization with an address of its own", async () => {
    const result = await createFormCommand(INPUT);

    const forms = await storedForms();
    expect(forms).toEqual([
      {
        ...SAVED_FIELDS,
        id: expect.any(String),
        organizationId: ORG_A,
        key: expect.stringMatching(FORM_KEY),
        createdAt: expect.any(Date),
        updatedAt: expect.any(Date),
        closedAt: null,
      },
    ]);
    expect(result).toEqual({ success: true, data: { id: forms[0]?.id } });
    expect(received).toEqual([
      expect.objectContaining({
        name: "inquiries.form-changed",
        organizationId: ORG_A,
        actorUserId: world.olga.id,
        payload: { formId: forms[0]?.id, change: "created" },
      }),
    ]);
  });

  it("gives two forms two addresses", async () => {
    await createFormCommand(INPUT);
    await createFormCommand(INPUT);

    const keys = (await storedForms()).map(({ key }) => key);
    expect(new Set(keys).size).toBe(2);
  });

  it("does not take an organization or a key from the input", async () => {
    expect(
      await createFormCommand({ ...INPUT, organizationId: ORG_B }),
    ).toEqual(INVALID_INPUT);
    expect(await createFormCommand({ ...INPUT, key: KEY })).toEqual(
      INVALID_INPUT,
    );
    expect(await storedForms()).toEqual([]);
    expect(received).toEqual([]);
  });
});

describe("changing a form", () => {
  it("saves the new settings and keeps the address", async () => {
    const id = await seedForm(ORG_A);
    const other = await seedForm(ORG_A, { key: OTHER_KEY });
    const [before, untouched] = [await storedForm(id), await storedForm(other)];

    expect(
      await updateFormCommand({ ...INPUT, id, version: SAVED_VERSION }),
    ).toEqual({ success: true });

    const after = await storedForm(id);
    expect(after).toEqual({
      ...before,
      ...SAVED_FIELDS,
      updatedAt: expect.any(Date),
    });
    expect(after.updatedAt).not.toEqual(SAVED_AT);
    expect(await storedForm(other)).toEqual(untouched);
    expect(sentEvents()).toEqual([changed(id, "updated")]);
  });

  it("is refused when somebody saved the form in the meantime", async () => {
    const id = await seedForm(ORG_A);
    const before = await storedForms();

    expect(
      await updateFormCommand({ ...INPUT, id, version: OLD_VERSION }),
    ).toEqual(RECORD_CHANGED);
    expect(
      await updateFormCommand({
        ...INPUT,
        id,
        version: "2027-03-01T09:00:00.001Z",
      }),
    ).toEqual(RECORD_CHANGED);
    expect(await storedForms()).toEqual(before);
    expect(received).toEqual([]);
  });

  it("succeeds once when two people save the same version", async () => {
    const id = await seedForm(ORG_A);

    const results = await Promise.all(
      ["First", "Second"].map((title) =>
        updateFormCommand({ ...INPUT, title, id, version: SAVED_VERSION }),
      ),
    );

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results).toContainEqual(RECORD_CHANGED);
    expect(sentEvents()).toEqual([changed(id, "updated")]);
  });
});

describe("changing the address of a form", () => {
  it("gives a new key and leaves everything else", async () => {
    const id = await seedForm(ORG_A);
    const before = await storedForm(id);

    expect(await changeFormAddressCommand({ id })).toEqual({ success: true });

    const after = await storedForm(id);
    expect(after.key).toMatch(FORM_KEY);
    expect(after.key).not.toBe(KEY);
    expect(after).toEqual({
      ...before,
      key: after.key,
      updatedAt: expect.any(Date),
    });
    expect(sentEvents()).toEqual([changed(id, "address-changed")]);
  });

  it("does not open a closed form", async () => {
    const id = await seedForm(ORG_A, { closedAt: SAVED_AT });

    await changeFormAddressCommand({ id });

    const { key, closedAt } = await storedForm(id);
    expect(key).not.toBe(KEY);
    expect(closedAt).toEqual(SAVED_AT);
  });
});

describe("closing and opening a form", () => {
  it("closes an open form", async () => {
    const id = await seedForm(ORG_A);
    const before = await storedForm(id);

    expect(await closeFormCommand({ id })).toEqual({ success: true });

    expect(await storedForm(id)).toEqual({
      ...before,
      closedAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
    expect(sentEvents()).toEqual([changed(id, "closed")]);
  });

  it("opens a closed form with the same address", async () => {
    const id = await seedForm(ORG_A, { closedAt: SAVED_AT });
    const before = await storedForm(id);

    expect(await openFormCommand({ id })).toEqual({ success: true });

    expect(await storedForm(id)).toEqual({
      ...before,
      closedAt: null,
      updatedAt: expect.any(Date),
    });
    expect(sentEvents()).toEqual([changed(id, "opened")]);
  });

  it("does nothing to a form that is closed or open already", async () => {
    const closed = await seedForm(ORG_A, { closedAt: SAVED_AT });
    const open = await seedForm(ORG_A, { key: OTHER_KEY });
    const before = await storedForms();

    expect(await closeFormCommand({ id: closed })).toEqual({ success: true });
    expect(await openFormCommand({ id: open })).toEqual({ success: true });

    expect(await storedForms()).toEqual(before);
    expect(received).toEqual([]);
  });

  it("is told once when two people close a form at the same moment", async () => {
    const id = await seedForm(ORG_A);

    expect(
      await Promise.all([closeFormCommand({ id }), closeFormCommand({ id })]),
    ).toEqual([{ success: true }, { success: true }]);
    expect(sentEvents()).toEqual([changed(id, "closed")]);
  });
});

describe("a form that does not exist", () => {
  it.each([
    ["changed", updateFormCommand, { ...INPUT, version: SAVED_VERSION }],
    ["given an address", changeFormAddressCommand, {}],
    ["closed", closeFormCommand, {}],
    ["opened", openFormCommand, {}],
  ])("cannot be %s", async (_label, command, fields) => {
    await seedForm(ORG_A);
    const before = await storedForms();

    expect(await command({ ...fields, id: UNKNOWN_ID })).toEqual(NOT_FOUND);
    expect(await storedForms()).toEqual(before);
    expect(received).toEqual([]);
  });
});
