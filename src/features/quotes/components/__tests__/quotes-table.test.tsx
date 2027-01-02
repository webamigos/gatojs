import { screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./quotes-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);
vi.mock("next/navigation", async () => {
  const { address } = await import("./quotes-ui-fixture");
  return { useSearchParams: () => address.params };
});
vi.mock(
  "../../services/commands/archive-quote-command",
  async () => (await import("./quotes-ui-fixture")).commandFiles.archiveQuote,
);
vi.mock(
  "../../services/commands/restore-quote-command",
  async () => (await import("./quotes-ui-fixture")).commandFiles.restoreQuote,
);

import { answerQuestion } from "@/test/confirm-dialog";
import type { QuoteStatus } from "../../contracts/quote-status";
import { FIRST, openTable, resetTable, SECOND } from "./quotes-table-fixture";
import {
  button,
  commands,
  navigate,
  prepareBrowser,
} from "./quotes-ui-fixture";

function row(name: RegExp) {
  return within(screen.getByRole("row", { name }));
}

function header(name: string) {
  return within(screen.getByRole("columnheader", { name }));
}

beforeAll(prepareBrowser);

beforeEach(resetTable);

describe("the list of quotes", () => {
  it("has a row for each quote, with a link to its page", () => {
    openTable([FIRST, SECOND]);

    expect(screen.getByRole("link", { name: "Q/1/2027" })).toHaveAttribute(
      "href",
      "/quotes/0190a000-0000-7000-8000-000000000001",
    );
    expect(screen.getByRole("link", { name: "Q/2/2027" })).toHaveAttribute(
      "href",
      "/quotes/0190a000-0000-7000-8000-000000000002",
    );
    for (const value of [
      "Northwind Traders",
      "Draft",
      "€1,230.50",
      "Apr 15, 2027",
      "Olga Owner",
    ]) {
      expect(
        row(/Q\/1\/2027/).getByRole("cell", { name: value }),
      ).toBeInTheDocument();
    }
  });

  it("has the amount in the currency of the quote and a dash without a salesperson", () => {
    openTable([FIRST, SECOND]);

    expect(
      row(/Q\/2\/2027/).getByRole("cell", { name: "¥1,044" }),
    ).toBeInTheDocument();
    expect(row(/Q\/2\/2027/).getAllByRole("cell", { name: "–" })).toHaveLength(
      1,
    );
    expect(row(/Q\/1\/2027/).queryByRole("cell", { name: "–" })).toBeNull();
  });

  it("is in the language of the page, with its amounts and days", () => {
    openTable([FIRST], { locale: "pl" });

    const quote = screen.getByRole("row", { name: /Q\/1\/2027/ });
    expect(quote).toHaveTextContent("Szkic");
    expect(quote).toHaveTextContent("1230,50 €");
    expect(quote).toHaveTextContent("15 kwi 2027");
    expect(
      screen.getByRole("columnheader", { name: "Brutto" }),
    ).toBeInTheDocument();
  });

  it.each<[QuoteStatus, string]>([
    ["draft", "Draft"],
    ["pending_approval", "Waiting for approval"],
    ["approved", "Ready to send"],
    ["sent", "Sent"],
    ["accepted", "Accepted"],
    ["rejected", "Rejected"],
    ["expired", "Expired"],
    ["superseded", "Outdated"],
  ])("names the status %s", (status, text) => {
    openTable([{ ...FIRST, status }]);

    expect(
      row(/Q\/1\/2027/).getByRole("cell", { name: text }),
    ).toBeInTheDocument();
  });

  it("can be ordered by the last valid day, from the earliest", async () => {
    const user = openTable([FIRST], { query: "status=sent&page=2" });
    for (const name of ["Customer", "Status", "Gross", "Salesperson"]) {
      expect(header(name).queryByRole("button")).toBeNull();
    }

    await user.click(header("Valid until").getByRole("button"));

    expect(navigate.mock.calls).toEqual([
      ["/quotes?status=sent&sortBy=validUntil&sortDir=asc"],
    ]);
  });
});

describe("archiving from the list of quotes", () => {
  it("archives the quote of the row after a question", async () => {
    const user = openTable([FIRST, SECOND]);

    await user.click(button("Archive: Q/2/2027"));
    expect(commands.archiveQuote).not.toHaveBeenCalled();
    await answerQuestion("Archive this record?", "Archive");

    await waitFor(() => expect(commands.archiveQuote).toHaveBeenCalledOnce());
    expect(commands.archiveQuote.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000002",
    });
    expect(screen.queryByRole("button", { name: /^Restore/ })).toBeNull();
  });

  it.each<[QuoteStatus, number]>([
    ["draft", 1],
    ["pending_approval", 0],
    ["approved", 0],
    ["sent", 0],
    ["accepted", 1],
    ["rejected", 1],
    ["expired", 1],
    ["superseded", 1],
  ])("of a quote that is %s is offered %i times", (status, count) => {
    openTable([{ ...FIRST, status }]);

    expect(screen.getByRole("link", { name: "Q/1/2027" })).toBeVisible();
    expect(screen.queryAllByRole("button", { name: /^Archive:/ })).toHaveLength(
      count,
    );
  });

  it("restores the quote of the row in the archive", async () => {
    const user = openTable([FIRST, SECOND], { filters: { archived: true } });

    await user.click(button("Restore: Q/2/2027"));

    await waitFor(() => expect(commands.restoreQuote).toHaveBeenCalledOnce());
    expect(commands.restoreQuote.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000002",
    });
    expect(screen.queryByRole("button", { name: /^Archive:/ })).toBeNull();
  });

  it.each([false, true])(
    "is not offered without the permission, with archived=%s",
    (archived) => {
      openTable([FIRST], { canEdit: false, filters: { archived } });

      expect(screen.getByRole("link", { name: "Q/1/2027" })).toBeVisible();
      expect(screen.queryByRole("button", { name: /^Archive:/ })).toBeNull();
      expect(screen.queryByRole("button", { name: /^Restore:/ })).toBeNull();
      expect(
        screen.queryByRole("columnheader", { name: "Actions" }),
      ).toBeNull();
    },
  );
});
