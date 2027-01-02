import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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

import {
  DRAFT,
  inStatus,
} from "@/features/quotes/components/__tests__/quote-data";
import {
  commands,
  prepareBrowser,
  QUOTE_ID,
  type Locale,
} from "@/features/quotes/components/__tests__/quotes-ui-fixture";
import type { QuoteStatus } from "@/features/quotes/contracts/quote-status";
import { answerQuestion } from "@/test/confirm-dialog";
import {
  NOT_FOUND,
  queries,
  readQueries,
  resetPages,
  showPage,
  signInAs,
  signOut,
} from "../../__tests__/quotes-pages-fixture";
import QuotePage from "../page";

const ARCHIVED = { ...DRAFT, archivedAt: new Date("2027-03-01T03:30:00.000Z") };

const page = (locale: Locale = "en") =>
  QuotePage({
    params: Promise.resolve({ locale, id: QUOTE_ID }),
    searchParams: Promise.resolve({}),
  });

function offered(): string[] {
  return ["Change", "Archive: Q/1/2027", "Restore: Q/1/2027"].filter(
    (name) =>
      screen.queryByRole("link", { name }) !== null ||
      screen.queryByRole("button", { name }) !== null,
  );
}

beforeAll(prepareBrowser);

beforeEach(resetPages);

describe("/quotes/<id>", () => {
  it.each([
    ["en", /^Quote Q\/1\/2027\s*Draft$/, "Quotes", "Change"],
    ["pl", /^Oferta Q\/1\/2027\s*Szkic$/, "Oferty", "Zmień"],
  ] as const)(
    "has the number and the status in its heading, a way back and a way to change it in %s",
    async (locale, title, back, change) => {
      showPage(await page(locale), locale);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: back })).toHaveAttribute(
        "href",
        "/quotes",
      );
      expect(screen.getByRole("link", { name: change })).toHaveAttribute(
        "href",
        "/quotes/0190a000-0000-7000-8000-000000000001/edit",
      );
      expect(queries.quote.mock.calls).toEqual([
        ["0190a000-0000-7000-8000-000000000001", undefined],
      ]);
    },
  );

  it("does not exist when the query finds no quote", async () => {
    queries.quote.mockResolvedValue(null);

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
  });

  it("does not exist for a person who may not see quotes", async () => {
    signInAs("stranger");

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
    expect(readQueries()).toEqual([]);
  });

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(readQueries()).toEqual([]);
  });

  it.each<[QuoteStatus, string[]]>([
    ["draft", ["Change", "Archive: Q/1/2027"]],
    ["pending_approval", []],
    ["approved", []],
    ["sent", []],
    ["accepted", ["Archive: Q/1/2027"]],
    ["rejected", ["Archive: Q/1/2027"]],
    ["expired", ["Archive: Q/1/2027"]],
    ["superseded", ["Archive: Q/1/2027"]],
  ])("in the status %s offers %j", async (status, names) => {
    signInAs("seller");
    queries.quote.mockResolvedValue(inStatus(status));

    showPage(await page());

    expect(offered()).toEqual(names);
  });

  it.each(["reader", "manager"] as const)(
    "has only the data for the %s, who may not edit",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(screen.getByText("Copper cable")).toBeInTheDocument();
      expect(offered()).toEqual([]);
      expect(screen.queryByText(/^Archived on/)).toBeNull();
    },
  );

  it("archives this quote after a question", async () => {
    const user = userEvent.setup();
    showPage(await page());

    await user.click(screen.getByRole("button", { name: "Archive: Q/1/2027" }));
    await answerQuestion("Archive this record?", "Archive");

    await waitFor(() => expect(commands.archiveQuote).toHaveBeenCalledOnce());
    expect(commands.archiveQuote.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000001",
    });
  });
});

describe("/quotes/<id> on the way to an approval", () => {
  it.each<[QuoteStatus, boolean]>([
    ["draft", true],
    ["pending_approval", true],
    ["approved", false],
    ["sent", false],
    ["rejected", false],
  ])("in the status %s shows the reasons: %s", async (status, isShown) => {
    signInAs("reader");
    queries.quote.mockResolvedValue({
      ...DRAFT,
      current: {
        ...DRAFT.current,
        approvalReasons: ["discount", "margin"],
        status,
      },
    });

    showPage(await page());

    expect(screen.queryAllByRole("region", { name: "Approval" })).toHaveLength(
      isShown ? 1 : 0,
    );
    expect(
      screen.queryAllByText("The discount is above the limit."),
    ).toHaveLength(isShown ? 1 : 0);
  });

  it("has no card about an approval without a reason", async () => {
    showPage(await page());

    expect(screen.getByRole("region", { name: "Items" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Approval" })).toBeNull();
  });

  it("has the history of the current version and the changes of this quote", async () => {
    queries.changes.mockResolvedValue([
      {
        name: "confirm",
        to: "approved",
        label: "Confirm",
        reason: null,
        destructive: false,
      },
    ]);

    showPage(await page());

    expect(screen.getByRole("region", { name: "History" })).toHaveTextContent(
      "History of 0190a000-0000-7000-8000-000000000101",
    );
    expect(
      screen.getByRole("button", { name: /^Change status/ }),
    ).toBeInTheDocument();
    expect(queries.changes.mock.calls).toEqual([
      ["0190a000-0000-7000-8000-000000000001", undefined],
    ]);
  });

  it("has costs and margins for a person who may see them", async () => {
    signInAs("head");
    queries.margins.mockResolvedValue(
      new Map([
        [
          "0190a000-0000-7000-8000-000000000201",
          { cost: "79", marginPercent: "12.22", minMarginPercent: "20" },
        ],
      ]),
    );

    showPage(await page());

    expect(
      screen.getByRole("region", { name: "Costs and margins" }),
    ).toHaveTextContent("Cost: €79.00 · Margin: 12.22% · Minimum: 20%");
  });

  it.each(["reader", "seller", "manager"] as const)(
    "does not even ask for margins for the %s",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(queries.margins).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("region", { name: "Costs and margins" }),
      ).toBeNull();
    },
  );
});

describe("/quotes/<id> of an archived quote", () => {
  beforeEach(() => {
    queries.quote.mockResolvedValue(ARCHIVED);
  });

  it("has the day in the time zone of the organization, and can only be restored", async () => {
    const user = userEvent.setup();
    showPage(await page());
    expect(screen.getByText(/^Archived on 2\/28\/27/)).toBeInTheDocument();
    expect(offered()).toEqual(["Restore: Q/1/2027"]);

    await user.click(screen.getByRole("button", { name: "Restore: Q/1/2027" }));

    await waitFor(() => expect(commands.restoreQuote).toHaveBeenCalledOnce());
    expect(commands.restoreQuote.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000001",
    });
  });

  it("has no button for a person who may not edit", async () => {
    signInAs("reader");

    showPage(await page());

    expect(screen.getByText(/^Archived on/)).toBeInTheDocument();
    expect(offered()).toEqual([]);
  });
});

describe("/quotes/<id> and the link for the customer", () => {
  const card = () =>
    screen.queryByRole("region", { name: "Link for the customer" });

  it.each<[QuoteStatus, string | null]>([
    ["draft", null],
    ["pending_approval", null],
    ["approved", "Send the quote"],
    ["sent", "Make another link"],
    ["accepted", null],
    ["rejected", null],
    ["expired", null],
    ["superseded", null],
  ])("in the status %s offers: %s", async (status, name) => {
    signInAs("sender");
    queries.quote.mockResolvedValue(inStatus(status));

    showPage(await page());

    expect(card() !== null).toBe(name !== null);
    expect(
      ["Send the quote", "Make another link"].filter(
        (known) => screen.queryByRole("button", { name: known }) !== null,
      ),
    ).toEqual(name === null ? [] : [name]);
  });

  it.each(["reader", "seller", "head", "manager"] as const)(
    "does not show it to the %s, who may not send",
    async (person) => {
      signInAs(person);
      queries.quote.mockResolvedValue(inStatus("approved"));

      showPage(await page());

      expect(screen.getByRole("region", { name: "Items" })).toBeInTheDocument();
      expect(card()).toBeNull();
    },
  );

  it("does not show it for an archived quote", async () => {
    queries.quote.mockResolvedValue({
      ...inStatus("approved"),
      archivedAt: new Date("2027-03-01T03:30:00.000Z"),
    });

    showPage(await page());

    expect(card()).toBeNull();
  });

  it("sends the version of the page", async () => {
    const user = userEvent.setup();
    signInAs("sender");
    queries.quote.mockResolvedValue(inStatus("approved"));
    commands.sendQuote.mockResolvedValue({
      success: true,
      data: { url: "https://app.example.com/shared/quotes/token" },
    });
    showPage(await page());

    await user.click(screen.getByRole("button", { name: "Send the quote" }));
    await user.click(
      within(
        await screen.findByRole("alertdialog", {
          name: "Send quote Q/1/2027?",
        }),
      ).getByRole("button", { name: /^Send/ }),
    );

    await waitFor(() => expect(commands.sendQuote).toHaveBeenCalledOnce());
    expect(commands.sendQuote.mock.calls[0]?.[0]).toEqual({
      versionId: "0190a000-0000-7000-8000-000000000101",
      version: "2027-03-01T10:00:00.123Z",
    });
  });

  it.each([
    [true, 1],
    [false, 0],
  ])(
    "has the list of links when this version was sent: %s",
    async (isSent, lists) => {
      signInAs("reader");
      const quote = inStatus("accepted");
      queries.quote.mockResolvedValue({
        ...quote,
        wasSent: true,
        current: { ...quote.current, isSent },
      });

      showPage(await page());

      expect(
        screen.queryAllByText(
          "Links to quotes.version 0190a000-0000-7000-8000-000000000101",
        ),
      ).toHaveLength(lists);
    },
  );
});
