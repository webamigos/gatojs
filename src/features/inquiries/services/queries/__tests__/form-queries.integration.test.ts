import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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
  UNKNOWN_KEY,
} from "../../../__tests__/inquiries-data";
import {
  createWorld,
  PAGE_NOT_FOUND,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  SAVED_VERSION,
  seedForm,
  signInAs,
  signOut,
  UNKNOWN_ID,
  type World,
} from "../../../__tests__/inquiries-fixture";
import { getFormQuery } from "../get-form-query";
import { listFormsQuery } from "../list-forms-query";

const OPEN_URL =
  "http://localhost:3000/forms/AZCgAAAAcACAAAAAAAAACgk7Rz-Qw_AAAAAAAAAAAAAA";
const CLOSED_URL =
  "http://localhost:3000/forms/AZCgAAAAcACAAAAAAAAACgk7Rz-Qw_AAAAAAAAAAAAAQ";
const FOREIGN_URL =
  "http://localhost:3000/forms/AZCgAAAAcACAAAAAAAAACwk7Rz-Qw_AAAAAAAAAAAAAg";

let world: World;
let open: string;
let closed: string;
let foreign: string;

beforeEach(async () => {
  world = await createWorld();
  open = await seedForm(ORG_A);
  closed = await seedForm(ORG_A, {
    key: OTHER_KEY,
    title: "Courses",
    closedAt: SAVED_AT,
  });
  foreign = await seedForm(ORG_B, { key: UNKNOWN_KEY, title: "Of Beta" });
  await signInAs(world.olga, ORG_A);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of forms", () => {
  it("has the open and the closed forms of this organization with full addresses", async () => {
    const forms = await listFormsQuery();

    expect(forms).toHaveLength(2);
    expect(forms).toEqual(
      expect.arrayContaining([
        { id: open, title: "Ask us", url: OPEN_URL, isOpen: true },
        { id: closed, title: "Courses", url: CLOSED_URL, isOpen: false },
      ]),
    );
  });

  it("has only the own form in another organization", async () => {
    await signInAs(world.celina, ORG_B);

    expect(await listFormsQuery()).toEqual([
      { id: foreign, title: "Of Beta", url: FOREIGN_URL, isOpen: true },
    ]);
  });
});

describe("one form", () => {
  it("has its settings, its address and the version to change it", async () => {
    expect(await getFormQuery(open)).toEqual({
      ...FORM_FIELDS,
      id: open,
      url: OPEN_URL,
      isOpen: true,
      version: SAVED_VERSION,
    });
    expect(await getFormQuery(closed)).toMatchObject({
      id: closed,
      isOpen: false,
    });
  });

  it("is null when it is of another organization, unknown or has no right id", async () => {
    expect(await getFormQuery(foreign)).toBeNull();
    expect(await getFormQuery(UNKNOWN_ID)).toBeNull();
    expect(await getFormQuery("new-form")).toBeNull();
  });
});

describe.each([
  ["listFormsQuery", () => listFormsQuery()],
  ["getFormQuery", () => getFormQuery(open)],
])("%s", (_name, ask) => {
  it("answers an admin", async () => {
    await signInAs(world.paula, ORG_A);

    await expect(ask()).resolves.toBeTruthy();
  });

  it("is not found by a member", async () => {
    await signInAs(world.marek, ORG_A);

    await expect(ask()).rejects.toMatchObject(PAGE_NOT_FOUND);
  });

  it("sends a visitor without a session to sign in", async () => {
    signOut();

    await expect(ask()).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
  });
});
