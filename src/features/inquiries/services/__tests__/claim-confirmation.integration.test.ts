import {
  afterAll,
  afterEach,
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

import { prisma } from "@/shared/lib/prisma";
import { ORG_A, ORG_B, OTHER_KEY } from "../../__tests__/inquiries-data";
import {
  createWorld,
  NOW,
  seedForm,
  storedInquiries,
} from "../../__tests__/inquiries-fixture";
import {
  seedInquiry,
  storedInquiry,
} from "../../__tests__/inquiry-work-fixture";
import { claimConfirmation } from "../claim-confirmation";

const EMAIL = "anna@example.com";
const JUST_WITHIN_AN_HOUR = new Date("2027-03-01T09:00:00.001Z");
const AN_HOUR_AGO = new Date("2027-03-01T09:00:00.000Z");

let formId: string;
let inquiryId: string;

function claim(id = inquiryId, organizationId = ORG_A) {
  return claimConfirmation({ organizationId, inquiryId: id, email: EMAIL });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await createWorld();
  formId = await seedForm(ORG_A);
  inquiryId = await seedInquiry(ORG_A, formId);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the right to one confirmation an hour", () => {
  it("is given to the first inquiry, which is marked with the moment", async () => {
    expect(await claim()).toBe(true);

    expect(await storedInquiry(inquiryId)).toMatchObject({
      confirmationSentAt: NOW,
    });
  });

  it("is refused within an hour after another mail, and leaves no own mark", async () => {
    const earlier = await seedInquiry(ORG_A, formId, {
      confirmationSentAt: JUST_WITHIN_AN_HOUR,
    });

    expect(await claim()).toBe(false);

    expect(await storedInquiry(inquiryId)).toMatchObject({
      confirmationSentAt: null,
    });
    expect(await storedInquiry(earlier)).toMatchObject({
      confirmationSentAt: JUST_WITHIN_AN_HOUR,
    });
  });

  it("is refused also after a mail from another form of the organization", async () => {
    const otherForm = await seedForm(ORG_A, { key: OTHER_KEY });
    await seedInquiry(ORG_A, otherForm, {
      confirmationSentAt: JUST_WITHIN_AN_HOUR,
    });

    expect(await claim()).toBe(false);
  });

  it("is given exactly an hour after another mail", async () => {
    await seedInquiry(ORG_A, formId, { confirmationSentAt: AN_HOUR_AGO });

    expect(await claim()).toBe(true);
  });

  it("is given after an inquiry that got no mail", async () => {
    await seedInquiry(ORG_A, formId, { confirmationSentAt: null });

    expect(await claim()).toBe(true);
  });

  it("is given after a mail to another address", async () => {
    await seedInquiry(ORG_A, formId, {
      email: "ewa@example.com",
      confirmationSentAt: NOW,
    });

    expect(await claim()).toBe(true);
  });

  it("is given after a mail of another organization to the same address", async () => {
    const formOfB = await seedForm(ORG_B, { key: OTHER_KEY });
    const foreign = await seedInquiry(ORG_B, formOfB, {
      confirmationSentAt: NOW,
    });

    expect(await claim()).toBe(true);
    expect(await storedInquiry(foreign)).toMatchObject({
      confirmationSentAt: NOW,
    });
  });

  it("does not mark an inquiry of another organization", async () => {
    await claim(inquiryId, ORG_B);

    expect(await storedInquiry(inquiryId)).toMatchObject({
      confirmationSentAt: null,
    });
  });

  it("is never given twice to inquiries that come at once", async () => {
    const ids = [inquiryId];
    for (let more = 0; more < 4; more += 1) {
      ids.push(await seedInquiry(ORG_A, formId));
    }

    const answers = await Promise.all(ids.map((id) => claim(id)));

    const given = answers.filter((answer) => answer).length;
    const marked = (await storedInquiries()).filter(
      ({ confirmationSentAt }) => confirmationSentAt !== null,
    ).length;
    expect(given).toBeLessThanOrEqual(1);
    expect(marked).toBe(given);
  });
});
