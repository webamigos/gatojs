import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

const { transition } = vi.hoisted(() => ({ transition: vi.fn() }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingForPages,
);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../services/commands/transition-request-command", () => ({
  transitionRequestCommand: transition,
}));

import { TestIntlProvider } from "@/test/intl";
import { RequestsTable } from "../components/requests-table";
import type { RequestRow } from "../contracts/request.types";
import { messagesIn, type PageLocale } from "./next-fixture";

const ID = "0190a000-0000-7000-8000-000000000001";
const ROUND =
  "0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f9";

const SERVER: RequestRow = {
  id: ID,
  number: "REQ/1/03/2027",
  title: "Server",
  amount: 12_000,
  createdAt: new Date("2027-03-01T10:00:00.000Z"),
  status: "submitted",
  statusView: { label: "Submitted", badge: "info" },
  approvalNote: "1 of 2",
  transitions: [
    {
      name: "approve",
      to: "approved",
      label: "Approve",
      reason: null,
      destructive: false,
      approval: { given: 1, needed: 2, round: ROUND },
    },
  ],
  archiveReason: null,
  openItems: 0,
};

function renderList(locale: PageLocale) {
  render(
    <TestIntlProvider locale={locale} messages={messagesIn(locale)}>
      <RequestsTable
        result={{
          items: [SERVER],
          currentPage: 1,
          pageSize: 25,
          totalItems: 1,
          totalPages: 1,
        }}
        filters={{
          page: 1,
          pageSize: 25,
          search: undefined,
          sortBy: "createdAt",
          sortDir: "desc",
          archived: false,
        }}
        canArchive={false}
      />
    </TestIntlProvider>,
  );
}

it.each([
  ["en", "Change status: REQ/1/03/2027", "Approve (1 of 2)", "Amount: 12,000"],
  [
    "pl",
    "Zmień status: REQ/1/03/2027",
    "Approve (1 z 2)",
    "Kwota: 12\u00a0000",
  ],
] as const)(
  "the list in %s shows the title and the amount before an approval is sent",
  async (locale, menu, item, amount) => {
    transition.mockResolvedValue({ success: true });
    const user = userEvent.setup();
    renderList(locale);

    await user.click(screen.getByRole("button", { name: menu }));
    await user.click(await screen.findByRole("menuitem", { name: item }));
    const dialog = within(await screen.findByRole("dialog", { name: item }));

    expect(dialog.getByText("Server")).toBeVisible();
    expect(dialog.getByText(/12/).textContent).toBe(amount);
    expect(transition).not.toHaveBeenCalled();

    await user.click(dialog.getByRole("button", { name: "Approve" }));

    await waitFor(() =>
      expect(transition.mock.calls).toStrictEqual([
        [
          {
            recordId: ID,
            transition: "approve",
            from: "submitted",
            round: ROUND,
          },
        ],
      ]),
    );
    transition.mockReset();
  },
);
