import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).pageIntl,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).session,
}));
vi.mock(
  "@/features/quotes/services/queries/get-quote-query",
  async () =>
    (await import("../../__tests__/quotes-pages-fixture")).queryFiles.quote,
);
vi.mock(
  "@/features/quotes/services/queries/get-status-changes-query",
  async () =>
    (await import("../../__tests__/quotes-pages-fixture")).queryFiles.changes,
);
vi.mock(
  "@/features/quotes/services/queries/get-margins-query",
  async () =>
    (await import("../../__tests__/quotes-pages-fixture")).queryFiles.margins,
);
vi.mock(
  "@/features/quotes/services/queries/get-answer-query",
  async () =>
    (await import("../../__tests__/quotes-pages-fixture")).queryFiles.answer,
);
vi.mock(
  "@/features/quotes/services/commands/record-answer-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.recordAnswer,
);
vi.mock("@/features/workflows/components/status-history", () => ({
  StatusHistory: ({ recordId }: { recordId: string }) => (
    <p>History of {recordId}</p>
  ),
}));
vi.mock("@/features/share-links/components/share-link-list", () => ({
  ShareLinkList: ({ target, targetId }: Record<string, string>) => (
    <p>
      Links to {target} {targetId}
    </p>
  ),
}));
vi.mock(
  "@/features/quotes/services/commands/create-version-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.createVersion,
);
vi.mock(
  "@/features/quotes/services/commands/send-quote-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.sendQuote,
);
vi.mock(
  "@/features/quotes/services/commands/create-link-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.createLink,
);
vi.mock(
  "@/features/quotes/services/commands/close-links-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.closeLinks,
);
vi.mock(
  "@/features/quotes/services/commands/change-status-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.changeStatus,
);
vi.mock("sonner", async () => ({
  toast: (
    await import("@/features/quotes/components/__tests__/quotes-ui-fixture")
  ).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .routing,
);
vi.mock(
  "@/features/quotes/services/commands/archive-quote-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.archiveQuote,
);
vi.mock(
  "@/features/quotes/services/commands/restore-quote-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.restoreQuote,
);

import { inStatus as quoteInStatus } from "@/features/quotes/components/__tests__/quote-data";
import {
  prepareBrowser,
  QUOTE_ID,
} from "@/features/quotes/components/__tests__/quotes-ui-fixture";
import type { AnswerDetails } from "@/features/quotes/contracts/answer.types";
import type { QuoteStatus } from "@/features/quotes/contracts/quote-status";
import {
  queries,
  resetPages,
  showPage,
  signInAs,
} from "../../__tests__/quotes-pages-fixture";
import QuotePage from "../page";

const ANSWER: AnswerDetails = {
  answer: "accepted",
  answeredOn: "2027-03-05",
  name: "Ewa Adamska",
  email: "ewa@northwind.example",
  comment: null,
  consentText: "I accept this quote.",
  recordedBy: null,
};
const ARCHIVED_AT = new Date("2027-03-01T03:30:00.000Z");

const page = () =>
  QuotePage({
    params: Promise.resolve({ locale: "en", id: QUOTE_ID }),
    searchParams: Promise.resolve({}),
  });

function inStatus(status: QuoteStatus, archivedAt: Date | null = null) {
  return { ...quoteInStatus(status), archivedAt };
}

const card = (name: string) => screen.queryByRole("region", { name });
const answerCard = () => card("Answer of the customer");
const recordCard = () => card("Write down the answer");

beforeAll(prepareBrowser);

beforeEach(resetPages);

afterEach(() => {
  vi.useRealTimers();
});

describe("/quotes/<id> with an answer of the customer", () => {
  it.each(["reader", "seller", "sender"] as const)(
    "shows it to the %s",
    async (person) => {
      signInAs(person);
      queries.quote.mockResolvedValue(inStatus("accepted"));
      queries.answer.mockResolvedValue(ANSWER);

      showPage(await page());

      expect(answerCard()).toHaveTextContent("Ewa Adamska");
      expect(answerCard()).toHaveTextContent("Mar 5, 2027");
      expect(recordCard()).toBeNull();
      expect(queries.answer.mock.calls).toEqual([
        ["0190a000-0000-7000-8000-000000000001", undefined],
      ]);
    },
  );

  it("shows it also for an archived quote", async () => {
    queries.quote.mockResolvedValue(inStatus("accepted", ARCHIVED_AT));
    queries.answer.mockResolvedValue(ANSWER);

    showPage(await page());

    expect(answerCard()).toHaveTextContent("Ewa Adamska");
  });

  it("has no card without an answer", async () => {
    queries.quote.mockResolvedValue(inStatus("sent"));

    showPage(await page());

    expect(card("Items")).toBeInTheDocument();
    expect(answerCard()).toBeNull();
  });
});

describe("/quotes/<id> and an answer to write down", () => {
  it.each<[QuoteStatus, boolean]>([
    ["draft", false],
    ["pending_approval", false],
    ["approved", false],
    ["sent", true],
    ["accepted", false],
    ["rejected", false],
    ["expired", false],
    ["superseded", false],
  ])("in the status %s offers it: %s", async (status, isOffered) => {
    signInAs("sender");
    queries.quote.mockResolvedValue(inStatus(status));

    showPage(await page());

    expect(recordCard() !== null).toBe(isOffered);
  });

  it.each(["reader", "seller", "head", "manager"] as const)(
    "does not offer it to the %s, who may not send",
    async (person) => {
      signInAs(person);
      queries.quote.mockResolvedValue(inStatus("sent"));

      showPage(await page());

      expect(card("Items")).toBeInTheDocument();
      expect(recordCard()).toBeNull();
    },
  );

  it("does not offer it for an archived quote", async () => {
    queries.quote.mockResolvedValue(inStatus("sent", ARCHIVED_AT));

    showPage(await page());

    expect(recordCard()).toBeNull();
  });

  it("starts with today in the timezone of the organization", async () => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2027-03-02T04:59:59.000Z"),
    });
    signInAs("sender");
    queries.quote.mockResolvedValue(inStatus("sent"));

    showPage(await page());
    await userEvent
      .setup()
      .click(screen.getByRole("radio", { name: "Rejected" }));

    expect(screen.getByRole("textbox", { name: /^Day/ })).toHaveValue(
      "03/01/2027",
    );
  });
});
