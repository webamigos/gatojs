import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import coreMessages from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";
import auditLogMessages from "../../i18n/en.json";
import { AuditLogPagination } from "../audit-log-pagination";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

function renderPagination() {
  render(
    <TestIntlProvider
      locale="en"
      messages={{ ...coreMessages, "audit-logs": auditLogMessages }}
    >
      <AuditLogPagination
        result={{
          items: [],
          totalItems: 60,
          totalPages: 3,
          currentPage: 2,
          pageSize: 25,
        }}
        update={vi.fn()}
      />
    </TestIntlProvider>,
  );
}

describe("AuditLogPagination", () => {
  it("keeps its own label for the page size", () => {
    renderPagination();

    expect(screen.getByText("26–50 of 60")).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Entries per page" }),
    ).toHaveTextContent("25");
    expect(screen.queryByText("Rows per page")).toBeNull();
  });

  it("still offers 10 entries, which other lists do not", async () => {
    const user = userEvent.setup();
    renderPagination();

    await user.click(screen.getByRole("combobox"));
    const options = await screen.findAllByRole("option");

    expect(options.map((option) => option.textContent)).toEqual([
      "10",
      "25",
      "50",
      "100",
    ]);
  });
});
