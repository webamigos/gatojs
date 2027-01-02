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
  FORM_FIELDS,
  ORG_A,
  ORG_B,
  OTHER_KEY,
} from "../../../__tests__/inquiries-data";
import {
  allowWrites,
  confirmationOf,
  CONFIRMATION_REQUIRED,
  createWorld,
  DENIED,
  INVALID_INPUT,
  NOT_FOUND,
  received,
  recordEvents,
  REDIRECT_TO_SIGN_IN,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  seedForm,
  signInAs,
  signOut,
  storedForms,
  type World,
} from "../../../__tests__/inquiries-fixture";
import { changeFormAddressCommand } from "../change-form-address-command";
import { closeFormCommand } from "../close-form-command";
import { createFormCommand } from "../create-form-command";
import { openFormCommand } from "../open-form-command";
import { updateFormCommand } from "../update-form-command";

type Command = (input: unknown, confirmation?: unknown) => Promise<unknown>;

let world: World;
let open: string;
let closed: string;

const onOneForm: [string, Command, () => object][] = [
  [
    "updateForm",
    updateFormCommand,
    () => ({ ...FORM_FIELDS, id: open, version: SAVED_VERSION }),
  ],
  ["changeFormAddress", changeFormAddressCommand, () => ({ id: open })],
  ["closeForm", closeFormCommand, () => ({ id: open })],
  ["openForm", openFormCommand, () => ({ id: closed })],
];

const commands: [string, Command, () => object][] = [
  ["createForm", createFormCommand, () => FORM_FIELDS],
  ...onOneForm,
];

async function expectNothingHappens(
  attempt: () => Promise<void>,
): Promise<void> {
  const before = await storedForms();
  await attempt();
  expect(await storedForms()).toEqual(before);
  expect(received).toEqual([]);
}

beforeAll(recordEvents);

beforeEach(async () => {
  world = await createWorld();
  open = await seedForm(ORG_A);
  closed = await seedForm(ORG_A, { key: OTHER_KEY, closedAt: SAVED_AT });
  await signInAs(world.olga, ORG_A);
});

afterEach(allowWrites);

afterAll(async () => {
  await prisma.$disconnect();
});

describe.each(commands)("%s", (_name, command, input) => {
  it("is denied to a member", async () => {
    await signInAs(world.marek, ORG_A);

    await expectNothingHappens(async () => {
      expect(await command(input())).toEqual(DENIED);
    });
  });

  it("is allowed to an admin", async () => {
    await signInAs(world.paula, ORG_A);

    expect(await command(input())).toMatchObject({ success: true });
    expect(received).toHaveLength(1);
  });

  it("is not for a visitor without a session", async () => {
    signOut();

    await expectNothingHappens(async () => {
      await expect(command(input())).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
    });
  });

  it("in service mode asks for the confirmation of this organization", async () => {
    await signInAs(world.support, ORG_A);

    await expectNothingHappens(async () => {
      expect(await command(input())).toEqual(CONFIRMATION_REQUIRED);
      expect(await command(input(), confirmationOf(ORG_B))).toEqual(
        CONFIRMATION_REQUIRED,
      );
    });
  });

  it("in service mode works with the confirmation", async () => {
    await signInAs(world.support, ORG_A);

    expect(await command(input(), confirmationOf(ORG_A))).toMatchObject({
      success: true,
    });
    expect(received).toEqual([
      expect.objectContaining({
        organizationId: ORG_A,
        actorUserId: world.support.id,
        serviceMode: true,
      }),
    ]);
  });

  it("refuses a stale tab with the confirmation of another organization", async () => {
    await expectNothingHappens(async () => {
      expect(await command(input(), confirmationOf(ORG_B))).toEqual(
        CONFIRMATION_REQUIRED,
      );
    });
  });

  it("refuses an input that is not one", async () => {
    await expectNothingHappens(async () => {
      for (const wrong of [undefined, null, "form", {}, { id: "1" }]) {
        expect(await command(wrong)).toEqual(INVALID_INPUT);
      }
    });
  });

  it("says that it failed when the database refuses the write", async () => {
    await refuseWrites();

    await expectNothingHappens(async () => {
      expect(await command(input())).toEqual(SAVE_FAILED);
    });
  });
});

describe("a form of another organization", () => {
  it.each(onOneForm)("is not found by %s", async (_name, command, input) => {
    await signInAs(world.celina, ORG_B);

    await expectNothingHappens(async () => {
      expect(await command(input())).toEqual(NOT_FOUND);
    });
  });
});
