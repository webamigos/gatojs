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
  ORG_A,
  ORG_B,
  OTHER_KEY,
  UNKNOWN_KEY,
} from "../../../__tests__/inquiries-data";
import {
  createWorld,
  seedForm,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "../../../__tests__/inquiries-fixture";
import { seedInquiry } from "../../../__tests__/inquiry-work-fixture";
import { listInquiriesQuery } from "../list-inquiries-query";

let world: World;
let website: string;
let courses: string;
let formOfB: string;
let first: string;

const day = (date: string) => new Date(`2027-02-${date}T10:00:00.000Z`);

async function senders(input: unknown = {}): Promise<(string | null)[]> {
  return (await listInquiriesQuery(input)).items.map(({ sender }) => sender);
}

beforeEach(async () => {
  world = await createWorld();
  website = await seedForm(ORG_A);
  courses = await seedForm(ORG_A, { key: OTHER_KEY, title: "Courses" });
  formOfB = await seedForm(ORG_B, { key: UNKNOWN_KEY });
  await seedInquiry(ORG_A, courses, {
    name: "Ewa",
    email: "ewa@example.com",
    company: null,
    status: "in_progress",
    ownerId: world.olga.id,
    createdAt: day("03"),
  });
  first = await seedInquiry(ORG_A, website, {
    name: null,
    email: "adam@example.org",
    company: "Contoso_1",
    message: "A cable for Ewa",
    createdAt: day("01"),
  });
  await seedInquiry(ORG_A, website, {
    name: "Zofia",
    email: "zofia@example.com",
    company: "Contoso",
    ownerId: world.marek.id,
    createdAt: day("02"),
  });
  await seedInquiry(ORG_A, website, {
    name: "Done",
    email: "done@example.com",
    company: null,
    status: "done",
    result: "quote",
    ownerId: world.olga.id,
    createdAt: day("04"),
  });
  await seedInquiry(ORG_A, courses, {
    name: "Spammer",
    email: "spam@example.net",
    company: "Contoso",
    status: "spam",
    createdAt: day("05"),
  });
  await seedInquiry(ORG_B, formOfB, { name: "Of Beta", createdAt: day("01") });
  await signInAs(world.marek, ORG_A);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of inquiries", () => {
  it("starts with the oldest one that waits, and has the fields of a row", async () => {
    const page = await listInquiriesQuery({});

    expect(page).toMatchObject({
      totalItems: 3,
      totalPages: 1,
      currentPage: 1,
      pageSize: 50,
    });
    expect(page.items).toStrictEqual([
      {
        id: first,
        sender: "adam@example.org",
        company: "Contoso_1",
        formTitle: "Ask us",
        status: "new",
        ownerName: null,
        createdAt: day("01"),
      },
      {
        id: expect.any(String),
        sender: "Zofia",
        company: "Contoso",
        formTitle: "Ask us",
        status: "new",
        ownerName: "marek",
        createdAt: day("02"),
      },
      {
        id: expect.any(String),
        sender: "Ewa",
        company: null,
        formTitle: "Courses",
        status: "in_progress",
        ownerName: "olga",
        createdAt: day("03"),
      },
    ]);
  });

  it.each([
    [{ sortDir: "desc" }, ["Ewa", "Zofia", "adam@example.org"]],
    [{ status: "new" }, ["adam@example.org", "Zofia"]],
    [{ status: "in_progress" }, ["Ewa"]],
    [{ status: "done" }, ["Done"]],
    [{ status: "spam" }, ["Spammer"]],
    [{ status: "all" }, ["adam@example.org", "Zofia", "Ewa", "Done"]],
    [{ status: "deleted" }, ["adam@example.org", "Zofia", "Ewa"]],
    [{ search: "zOFi" }, ["Zofia"]],
    [{ search: "EXAMPLE.ORG" }, ["adam@example.org"]],
    [{ search: "contoso" }, ["adam@example.org", "Zofia"]],
    [{ search: "contoso", status: "spam" }, ["Spammer"]],
    [{ search: "contoso", status: "all" }, ["adam@example.org", "Zofia"]],
    [{ search: "ewa" }, ["Ewa"]],
    [{ search: "quote" }, []],
    [{ search: "%" }, []],
    [{ search: "_" }, ["adam@example.org"]],
    [{ search: "Beta" }, []],
    [undefined, ["adam@example.org", "Zofia", "Ewa"]],
  ])("for %j has %j", async (input, expected) => {
    expect(await senders(input)).toEqual(expected);
  });

  it("is narrowed by the person in charge and by the form", async () => {
    expect(await senders({ ownerId: world.olga.id })).toEqual(["Ewa"]);
    expect(await senders({ ownerId: world.olga.id, status: "all" })).toEqual([
      "Ewa",
      "Done",
    ]);
    expect(await senders({ formId: courses })).toEqual(["Ewa"]);
    expect(await senders({ formId: website, search: "contoso" })).toEqual([
      "adam@example.org",
      "Zofia",
    ]);
    expect(await senders({ formId: website, ownerId: world.olga.id })).toEqual(
      [],
    );
  });

  it("has nothing for a person or a form of another organization", async () => {
    expect(await senders({ formId: formOfB })).toEqual([]);
    expect(await senders({ ownerId: world.celina.id })).toEqual([]);
    expect(await senders({ formId: UNKNOWN_ID })).toEqual([]);
  });

  it("has only the own inquiries in another organization", async () => {
    await signInAs(world.celina, ORG_B);

    expect(await senders({ status: "all" })).toEqual(["Of Beta"]);
    expect(await senders({ search: "contoso", status: "all" })).toEqual([]);
    expect(await senders({ formId: website })).toEqual([]);
  });
});

describe("a long list of inquiries", () => {
  it("is given in pages with the whole count", async () => {
    for (let hour = 10; hour < 33; hour += 1) {
      await seedInquiry(ORG_A, website, {
        name: `Sender ${hour}`,
        createdAt: new Date(Date.UTC(2027, 1, 10, hour)),
      });
    }

    const page = await listInquiriesQuery({ pageSize: "25", page: "2" });

    expect(page).toMatchObject({
      totalItems: 26,
      totalPages: 2,
      currentPage: 2,
      items: [{ sender: "Sender 32" }],
    });
    expect(page.items).toHaveLength(1);
  });

  it("has inquiries of one moment by id", async () => {
    for (const place of [2, 3, 1]) {
      await seedInquiry(ORG_A, courses, {
        id: `0190a000-0000-7000-8000-00000000000${place}`,
        name: `Same ${place}`,
        createdAt: day("06"),
      });
    }

    expect(await senders({ search: "same" })).toEqual([
      "Same 1",
      "Same 2",
      "Same 3",
    ]);
  });
});
