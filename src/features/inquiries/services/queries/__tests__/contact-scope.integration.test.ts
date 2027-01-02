import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: { contacts: { permissions: { "contacts.view": ["owner"] } } },
  },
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
import { ORG_A } from "../../../__tests__/inquiries-data";
import {
  createWorld,
  seedForm,
  signInAs,
  type World,
} from "../../../__tests__/inquiries-fixture";
import {
  COMPANY_NOT_FOUND,
  linkOf,
  linkPerson,
  PERSON_NOT_FOUND,
  SAVED,
  seedCompany,
  seedPerson,
} from "../../../__tests__/inquiry-contact-fixture";
import { seedInquiry } from "../../../__tests__/inquiry-work-fixture";
import { linkContactCommand } from "../../commands/link-contact-command";
import { getInquiryQuery } from "../get-inquiry-query";
import { listContactMatchesQuery } from "../list-contact-matches-query";

const EMAIL = "anna@example.com";

let world: World;
let formId: string;
let own: string;
let ofOlga: string;
let shared: string;
let hidden: string;
let single: string;

// WHY: without contacts.view a member sees only own companies and the people in them.
beforeEach(async () => {
  world = await createWorld();
  formId = await seedForm(ORG_A);
  own = await seedCompany(ORG_A, "Own", { ownerId: world.marek.id });
  ofOlga = await seedCompany(ORG_A, "Of Olga", { ownerId: world.olga.id });
  shared = await seedPerson(ORG_A, { lastName: "Shared", email: EMAIL });
  hidden = await seedPerson(ORG_A, { lastName: "Hidden", email: EMAIL });
  single = await seedPerson(ORG_A, { lastName: "Single", email: EMAIL });
  await linkPerson(ORG_A, own, shared);
  await linkPerson(ORG_A, ofOlga, shared);
  await linkPerson(ORG_A, ofOlga, hidden);
  await signInAs(world.marek, ORG_A);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a person who sees only own companies", () => {
  it("is offered only the people and the companies that they see", async () => {
    expect(await listContactMatchesQuery(EMAIL)).toStrictEqual([
      {
        personId: shared,
        personName: "Shared",
        company: { id: own, name: "Own" },
      },
    ]);
  });

  it("links only what they see", async () => {
    const id = await seedInquiry(ORG_A, formId);

    for (const personId of [hidden, single]) {
      expect(
        await linkContactCommand({ id, personId, companyId: null }),
      ).toEqual(PERSON_NOT_FOUND);
    }
    expect(
      await linkContactCommand({ id, personId: shared, companyId: ofOlga }),
    ).toEqual(COMPANY_NOT_FOUND);
    expect(await linkOf(id)).toEqual({ personId: null, companyId: null });

    expect(
      await linkContactCommand({ id, personId: shared, companyId: own }),
    ).toEqual(SAVED);
  });

  it("sees who an inquiry is linked to, also outside own companies", async () => {
    const id = await seedInquiry(ORG_A, formId, {
      personId: hidden,
      companyId: ofOlga,
    });

    expect(await getInquiryQuery(id)).toMatchObject({
      contact: {
        personId: hidden,
        personName: "Hidden",
        company: { id: ofOlga, name: "Of Olga" },
      },
    });
  });
});

describe("an owner of the organization", () => {
  it("is offered everybody with this email", async () => {
    await signInAs(world.olga, ORG_A);

    expect(await listContactMatchesQuery(EMAIL)).toMatchObject([
      { personId: hidden, company: { name: "Of Olga" } },
      { personId: shared, company: { name: "Of Olga" } },
      { personId: shared, company: { name: "Own" } },
      { personId: single, company: null },
    ]);
  });
});
