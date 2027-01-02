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
import { FORM_FIELDS, ORG_A, ORG_B } from "../../../__tests__/inquiries-data";
import {
  createWorld,
  INVALID_INPUT,
  NOW,
  OWNER_NOT_MEMBER,
  received,
  recordEvents,
  SAVED_VERSION,
  seedForm,
  sentEvents,
  signInAs,
  storedForm,
  storedForms,
  UNKNOWN_ID,
  type World,
} from "../../../__tests__/inquiries-fixture";
import {
  joinOrganization,
  leaveOrganization,
} from "../../../__tests__/inquiry-work-fixture";
import { getFormQuery } from "../../queries/get-form-query";
import { createFormCommand } from "../create-form-command";
import { updateFormCommand } from "../update-form-command";

let world: World;
let formId: string;

const saves = [
  [
    "a new form",
    (mails: object) => createFormCommand({ ...FORM_FIELDS, ...mails }),
  ],
  [
    "a changed form",
    (mails: object) =>
      updateFormCommand({
        ...FORM_FIELDS,
        ...mails,
        id: formId,
        version: SAVED_VERSION,
      }),
  ],
] as const;

beforeAll(recordEvents);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  formId = await seedForm(ORG_A);
  await signInAs(world.olga, ORG_A);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe.each(saves)("the mails of %s", (_label, save) => {
  it("are saved with every chosen member once", async () => {
    expect(
      await save({
        isConfirmationOn: false,
        notifiedUserIds: [world.marek.id, world.olga.id, world.marek.id],
      }),
    ).toMatchObject({ success: true });

    expect(
      (await storedForms()).filter(({ isConfirmationOn }) => !isConfirmationOn),
    ).toMatchObject([{ notifiedUserIds: [world.marek.id, world.olga.id] }]);
    expect(received).toHaveLength(1);
    expect(JSON.stringify(sentEvents())).not.toContain(world.marek.id);
  });

  it.each([
    ["of another organization", () => world.celina.id],
    ["from support, without a membership", () => world.support.id],
    ["who does not exist", () => UNKNOWN_ID],
  ])("are not saved with a person %s", async (_who, stranger) => {
    const before = await storedForms();

    expect(
      await save({
        isConfirmationOn: false,
        notifiedUserIds: [world.olga.id, stranger()],
      }),
    ).toEqual(OWNER_NOT_MEMBER);

    expect(await storedForms()).toEqual(before);
    expect(received).toEqual([]);
  });

  it("are not saved with a person who left for another organization", async () => {
    await leaveOrganization(world.marek, ORG_A);
    await joinOrganization(world.marek, ORG_B);
    const before = await storedForms();

    expect(
      await save({ isConfirmationOn: true, notifiedUserIds: [world.marek.id] }),
    ).toEqual(OWNER_NOT_MEMBER);

    expect(await storedForms()).toEqual(before);
    expect(received).toEqual([]);
  });

  it.each([{ isConfirmationOn: true }, { notifiedUserIds: [] }])(
    "are both required, so %j is refused",
    async (mails) => {
      const before = await storedForms();

      expect(await save(mails)).toEqual(INVALID_INPUT);

      expect(await storedForms()).toEqual(before);
    },
  );
});

describe("the people to tell on the page of a form", () => {
  it("are only those who still belong to the organization", async () => {
    await updateFormCommand({
      ...FORM_FIELDS,
      isConfirmationOn: false,
      notifiedUserIds: [world.paula.id, world.marek.id],
      id: formId,
      version: SAVED_VERSION,
    });
    await leaveOrganization(world.marek, ORG_A);
    await joinOrganization(world.marek, ORG_B);

    expect(await getFormQuery(formId)).toMatchObject({
      isConfirmationOn: false,
      notifiedUserIds: [world.paula.id],
    });
  });

  it("can be saved again after somebody left", async () => {
    await updateFormCommand({
      ...FORM_FIELDS,
      isConfirmationOn: true,
      notifiedUserIds: [world.paula.id, world.marek.id],
      id: formId,
      version: SAVED_VERSION,
    });
    await leaveOrganization(world.marek, ORG_A);
    const { notifiedUserIds, version } = (await getFormQuery(formId)) ?? {};

    expect(
      await updateFormCommand({
        ...FORM_FIELDS,
        isConfirmationOn: true,
        notifiedUserIds,
        id: formId,
        version,
      }),
    ).toEqual({ success: true });
    expect(await storedForm(formId)).toMatchObject({
      notifiedUserIds: [world.paula.id],
    });
  });

  it("are nobody at the start", async () => {
    expect(await getFormQuery(formId)).toMatchObject({
      isConfirmationOn: true,
      notifiedUserIds: [],
    });
  });
});
