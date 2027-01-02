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
const check = vi.hoisted(() => ({
  seen: [] as unknown[],
  answer: async (_email: string): Promise<"accept" | "reject"> => "accept",
}));
vi.mock("../../../inquiry-check", () => ({
  checkInquiry: async (inquiry: { email: string }) => {
    check.seen.push(inquiry);
    return check.answer(inquiry.email);
  },
}));

import { prisma } from "@/shared/lib/prisma";
import type { SubmitInquiryInput } from "../../../contracts/inquiry.schemas";
import {
  ADDRESS,
  ORG_A,
  ORG_A_IN_ADDRESS,
  ORG_B,
  ORG_B_IN_ADDRESS,
  OTHER_KEY,
  UNKNOWN_KEY,
} from "../../../__tests__/inquiries-data";
import {
  comeFromNewAddress,
  createWorld,
  inquiryInput,
  INVALID_INPUT,
  NOW,
  received,
  recordEvents,
  seedForm,
  SENT,
  storedInquiries,
  TOO_MANY,
} from "../../../__tests__/inquiries-fixture";
import { submitInquiryCommand } from "../submit-inquiry-command";

const OTHER_ADDRESS = `${ORG_A_IN_ADDRESS}${OTHER_KEY}`;
const ADDRESS_IN_B = `${ORG_B_IN_ADDRESS}${UNKNOWN_KEY}`;

async function send(
  times: number,
  address = ADDRESS,
  fields: Partial<SubmitInquiryInput> = {},
): Promise<unknown[]> {
  const answers: unknown[] = [];
  for (let time = 0; time < times; time += 1) {
    answers.push(await submitInquiryCommand(address, inquiryInput(fields)));
  }
  return answers;
}

beforeAll(recordEvents);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await createWorld();
  await seedForm(ORG_A);
  await seedForm(ORG_A, { key: OTHER_KEY });
  await seedForm(ORG_B, { key: UNKNOWN_KEY });
  check.answer = async () => "accept";
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("one visitor", () => {
  it("sends five inquiries in ten minutes, and the sixth is not saved", async () => {
    expect(await send(6)).toEqual([SENT, SENT, SENT, SENT, SENT, TOO_MANY]);
    expect(await storedInquiries()).toHaveLength(5);
    expect(received).toHaveLength(5);
  });

  it("is counted over all forms, also of another organization", async () => {
    await send(3);
    await send(2, OTHER_ADDRESS);

    expect(await send(1, OTHER_ADDRESS)).toEqual([TOO_MANY]);
    expect(await send(1, ADDRESS_IN_B)).toEqual([TOO_MANY]);
    expect(await storedInquiries()).toHaveLength(5);
  });

  it("does not stop a visitor from another address", async () => {
    await send(6);
    comeFromNewAddress();

    expect(await send(1)).toEqual([SENT]);
  });

  it("is not stopped by own mistakes or by attempts of a robot", async () => {
    expect(await send(6, ADDRESS, { email: "abc" })).toEqual(
      new Array(6).fill(INVALID_INPUT),
    );
    expect(await send(6, ADDRESS, { trap: "x" })).toEqual(
      new Array(6).fill(SENT),
    );

    expect(await send(5)).toEqual([SENT, SENT, SENT, SENT, SENT]);
    expect(await storedInquiries()).toHaveLength(5);
  });

  it("over the limit is told so before the check of the project, and a robot is not", async () => {
    await send(5);
    check.answer = async () => "reject";

    expect(await send(1)).toEqual([TOO_MANY]);
    expect(await send(1, ADDRESS, { trap: "x" })).toEqual([SENT]);
  });
});

describe("one form", () => {
  it("takes a hundred inquiries in an hour from any addresses, and not the next one", async () => {
    for (let visitor = 0; visitor < 20; visitor += 1) {
      comeFromNewAddress();
      expect(await send(5)).toEqual([SENT, SENT, SENT, SENT, SENT]);
    }
    comeFromNewAddress();

    expect(await send(1)).toEqual([TOO_MANY]);
    expect(await storedInquiries()).toHaveLength(100);
    expect(await send(1, OTHER_ADDRESS)).toEqual([SENT]);
  });
});
