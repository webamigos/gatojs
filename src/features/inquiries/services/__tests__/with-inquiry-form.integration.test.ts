import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock(
  "next/headers",
  async () => (await import("../../__tests__/next-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../__tests__/next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("../../__tests__/next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("../../__tests__/next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);

import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  ADDRESS,
  FORM_FIELDS,
  KEY,
  MALFORMED_ADDRESSES,
  ORG_A,
  ORG_A_IN_ADDRESS,
  ORG_B,
  ORG_B_IN_ADDRESS,
  OTHER_KEY,
  UNKNOWN_KEY,
} from "../../__tests__/inquiries-data";
import {
  changeStoredForm,
  createWorld,
  SAVED_AT,
  SAVED_VERSION,
  seedForm,
  signInAs,
  type World,
} from "../../__tests__/inquiries-fixture";
import { changeFormAddressCommand } from "../commands/change-form-address-command";
import { closeFormCommand } from "../commands/close-form-command";
import { openFormCommand } from "../commands/open-form-command";
import { getFormQuery } from "../queries/get-form-query";
import { withInquiryForm } from "../with-inquiry-form";

const CLOSED = { status: "closed" };

let world: World;
let formId: string;
let visited: string[];

function visit(address: unknown) {
  return withInquiryForm(address, async ({ id }) => {
    visited.push(id);
    return id;
  });
}

beforeEach(async () => {
  world = await createWorld();
  formId = await seedForm(ORG_A);
  visited = [];
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a working address", () => {
  it("gives the form without the settings of its mails to the code, and the value of the code back", async () => {
    await changeStoredForm(formId, {
      isConfirmationOn: false,
      notifiedUserIds: [world.olga.id],
      updatedAt: SAVED_AT,
    });

    expect(await withInquiryForm(ADDRESS, async (form) => form)).toEqual({
      status: "open",
      value: {
        ...FORM_FIELDS,
        id: formId,
        organizationId: ORG_A,
        version: SAVED_VERSION,
      },
    });
  });

  it("leads to the form with this key among others of the organization", async () => {
    const other = await seedForm(ORG_A, { key: OTHER_KEY });

    expect(await visit(`${ORG_A_IN_ADDRESS}${OTHER_KEY}`)).toEqual({
      status: "open",
      value: other,
    });
  });

  it("lets a failure of the code out", async () => {
    await expect(
      withInquiryForm(ADDRESS, async () => {
        throw new Error("the code failed");
      }),
    ).rejects.toThrow("the code failed");
  });

  it("speaks the default language when the project has dropped the one of the form", async () => {
    await changeStoredForm(formId, { locale: "de" });

    expect(
      await withInquiryForm(ADDRESS, async ({ locale }) => locale),
    ).toEqual({ status: "open", value: "pl" });
  });
});

describe("an address that does not work", () => {
  it.each(MALFORMED_ADDRESSES)("is closed for %s", async (_label, address) => {
    expect(await visit(address)).toEqual(CLOSED);
    expect(visited).toEqual([]);
  });

  it("is closed for an unknown key", async () => {
    expect(await visit(`${ORG_A_IN_ADDRESS}${UNKNOWN_KEY}`)).toEqual(CLOSED);
    expect(visited).toEqual([]);
  });

  it("is closed for the id of another organization with this key", async () => {
    await seedForm(ORG_B, { key: OTHER_KEY });

    expect(await visit(`${ORG_B_IN_ADDRESS}${KEY}`)).toEqual(CLOSED);
    expect(visited).toEqual([]);
  });

  it("is closed for a form that was closed", async () => {
    await changeStoredForm(formId, { closedAt: SAVED_AT });

    expect(await visit(ADDRESS)).toEqual(CLOSED);
    expect(visited).toEqual([]);
  });
});

describe("a change made by an owner", () => {
  beforeEach(() => signInAs(world.olga, ORG_A));

  it("of the address turns the old one off and the new one on", async () => {
    await changeFormAddressCommand({ id: formId });
    const url = (await getFormQuery(formId))?.url ?? "";

    expect(await visit(ADDRESS)).toEqual(CLOSED);
    expect(await visit(url.slice(-44))).toEqual({
      status: "open",
      value: formId,
    });
  });

  it("closes the address, and opens the same one again", async () => {
    await closeFormCommand({ id: formId });
    expect(await visit(ADDRESS)).toEqual(CLOSED);

    await openFormCommand({ id: formId });
    expect(await visit(ADDRESS)).toEqual({ status: "open", value: formId });
  });
});

describe("the code that runs for a visitor", () => {
  it("has no session, also when somebody is signed in to another organization", async () => {
    await signInAs(world.celina, ORG_B);

    expect(await visit(ADDRESS)).toEqual({ status: "open", value: formId });
    await expect(
      withInquiryForm(ADDRESS, () => getOrgContext()),
    ).rejects.toMatchObject({ name: "NoSessionHereError" });
  });

  it("reads only the organization of the form", async () => {
    await seedForm(ORG_B, { key: OTHER_KEY });
    const keysOf = (organizationId: string) =>
      withInquiryForm(ADDRESS, async () =>
        (await prisma.inquiryForm.findMany({ where: { organizationId } })).map(
          ({ key }) => key,
        ),
      );

    expect(await keysOf(ORG_A)).toEqual({ status: "open", value: [KEY] });
    await expect(keysOf(ORG_B)).rejects.toMatchObject({
      name: "TenantScopeError",
    });
  });
});
