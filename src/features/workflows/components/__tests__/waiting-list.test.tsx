import { render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/routing", () => ({
  Link: (props: ComponentProps<"a">) => <a {...props} />,
}));

import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { TestIntlProvider } from "@/test/intl";
import type { WaitingRow } from "../../contracts/waiting.types";
import { WaitingList } from "../waiting-list";
import { workflowMessages, type WorkflowLocale } from "./workflow-messages";

const RECORD_ID = "01a27925-0900-7000-8000-000000000001";

const INVOICE: WaitingRow = {
  workflow: "invoices.invoice",
  recordId: RECORD_ID,
  kind: "Invoice",
  label: "FV/2027/03/1",
  href: `/invoices/${RECORD_ID}`,
  statusView: { label: "Submitted", badge: "info" },
  approvalNote: "1 of 2",
  since: new Date("2027-03-01T23:30:00.000Z"),
};

const ORDER: WaitingRow = {
  workflow: "requests.order",
  recordId: "01a27925-0900-7000-8000-000000000002",
  kind: "Order",
  label: "PO/7",
  href: "/orders/7",
  statusView: { label: "Open", badge: "warning" },
  approvalNote: null,
  since: new Date("2027-03-02T10:00:00.000Z"),
};

function renderList(
  rows: WaitingRow[],
  {
    limited = false,
    incomplete = false,
    locale = "en",
  }: {
    limited?: boolean;
    incomplete?: boolean;
    locale?: WorkflowLocale;
  } = {},
) {
  return render(
    <TestIntlProvider locale={locale} messages={workflowMessages[locale]}>
      <TimezoneProvider timezone="Asia/Tokyo">
        <WaitingList rows={rows} limited={limited} incomplete={incomplete} />
      </TimezoneProvider>
    </TestIntlProvider>,
  );
}

function textsOf(roleRow: HTMLElement): (string | null)[] {
  return within(roleRow)
    .getAllByRole("cell")
    .map(({ textContent }) => textContent);
}

describe("the list of records that wait for me", () => {
  it.each([
    ["en", "Waiting for me", ["Type", "Record", "Status", "Waiting since"]],
    ["pl", "Czeka na mnie", ["Rodzaj", "Rekord", "Status", "Czeka od"]],
  ] as const)("is a table with four columns in %s", (locale, name, headers) => {
    renderList([INVOICE], { locale });

    const table = screen.getByRole("table", { name });

    expect(
      within(table)
        .getAllByRole("columnheader")
        .map(({ textContent }) => textContent),
    ).toEqual(headers);
  });

  it("has a row for each record in the given order, without a button", () => {
    renderList([INVOICE, ORDER]);

    const [, first, second, ...others] = screen.getAllByRole("row");

    expect(others).toEqual([]);
    expect(textsOf(first).slice(0, 3)).toEqual([
      "Invoice",
      "FV/2027/03/1",
      "Submitted · 1 of 2",
    ]);
    expect(textsOf(second).slice(0, 3)).toEqual(["Order", "PO/7", "Open"]);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("links the name to the record", () => {
    renderList([INVOICE]);

    expect(screen.getByRole("link", { name: "FV/2027/03/1" })).toHaveAttribute(
      "href",
      "/invoices/01a27925-0900-7000-8000-000000000001",
    );
  });

  it("shows since when a record waits in the timezone of the organization", () => {
    renderList([INVOICE]);

    const [, row] = screen.getAllByRole("row");

    expect(textsOf(row)[3]).toMatch(/^3\/2\/27, 8:30\sAM$/);
  });

  it("shows one record of two workflows twice", () => {
    const complaint = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    renderList([INVOICE, { ...ORDER, recordId: RECORD_ID }]);

    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(complaint).not.toHaveBeenCalled();
    complaint.mockRestore();
  });

  it.each([
    ["en", "Nothing is waiting for you"],
    ["pl", "Nic na Ciebie nie czeka"],
  ] as const)("says in %s that nothing waits", (locale, text) => {
    renderList([], { locale });

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it.each([
    ["en", "The oldest records are shown. There may be more"],
    ["pl", "Pokazano najstarsze rekordy. Może być ich więcej"],
  ] as const)("says in %s that there may be more", (locale, text) => {
    const { unmount } = renderList([INVOICE], { locale, limited: true });
    expect(screen.getByText(text)).toBeInTheDocument();
    unmount();

    renderList([INVOICE], { locale });
    expect(screen.queryByText(text)).toBeNull();
  });

  it("does not say that nothing waits when only some records were read", () => {
    renderList([], { limited: true });

    expect(
      screen.getByText("The oldest records are shown. There may be more"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Nothing is waiting for you")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

const INCOMPLETE =
  "Some records could not be loaded, so this list is not complete.";

describe("a list without the records that could not be loaded", () => {
  it.each([
    ["en", INCOMPLETE],
    [
      "pl",
      "Nie udało się wczytać części rekordów, więc ta lista jest niepełna.",
    ],
  ] as const)("says so in %s above the other records", (locale, text) => {
    renderList([INVOICE], { locale, incomplete: true });

    const position = screen
      .getByText(text)
      .compareDocumentPosition(screen.getByRole("table"));

    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBe(4);
    expect(screen.getByRole("link", { name: "FV/2027/03/1" })).toBeVisible();
  });

  it.each([
    ["en", INCOMPLETE, "Nothing is waiting for you"],
    [
      "pl",
      "Nie udało się wczytać części rekordów, więc ta lista jest niepełna.",
      "Nic na Ciebie nie czeka",
    ],
  ] as const)(
    "does not say in %s that nothing waits when no record is left",
    (locale, text, empty) => {
      renderList([], { locale, incomplete: true });

      expect(screen.getByText(text)).toBeInTheDocument();
      expect(screen.queryByText(empty)).toBeNull();
      expect(screen.queryByRole("table")).toBeNull();
    },
  );

  it("can also say that there may be more", () => {
    renderList([INVOICE], { incomplete: true, limited: true });

    expect(screen.getByText(INCOMPLETE)).toBeInTheDocument();
    expect(
      screen.getByText("The oldest records are shown. There may be more"),
    ).toBeInTheDocument();
  });

  it.each([
    ["with a record", [INVOICE], false],
    ["with a record and a limit", [INVOICE], true],
    ["without a record", [], false],
  ])("is not a complete list %s", (_name, rows, limited) => {
    renderList(rows, { limited });

    expect(screen.queryByText(INCOMPLETE)).toBeNull();
  });
});
