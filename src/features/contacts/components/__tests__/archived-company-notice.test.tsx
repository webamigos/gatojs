import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./contacts-ui-fixture")).routing,
);

import { ArchivedCompanyNotice } from "../archived-company-notice";
import { inContactsApp, OTHER_COMPANY_ID } from "./contacts-ui-fixture";

const DATE = "3/1/27, 10:00 AM";

function openNotice(
  duplicateOf: { id: string; name: string } | null,
): HTMLElement {
  const { container } = render(
    inContactsApp(
      <ArchivedCompanyNotice archivedOn={DATE} duplicateOf={duplicateOf} />,
    ),
  );
  return container;
}

describe("the notice of an archived company", () => {
  it("has only the date when the company is not a duplicate", () => {
    expect(openNotice(null)).toHaveTextContent(
      /^Archived on 3\/1\/27, 10:00 AM$/,
    );
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("has the date and a link to the better company", () => {
    const notice = openNotice({
      id: OTHER_COMPANY_ID,
      name: "Northwind Traders",
    });

    expect(
      screen.getByText("Archived on 3/1/27, 10:00 AM"),
    ).toBeInTheDocument();
    expect(notice).toHaveTextContent(/Duplicate of Northwind Traders$/);
    expect(
      screen.getByRole("link", { name: "Northwind Traders" }),
    ).toHaveAttribute(
      "href",
      "/contacts/companies/0190a000-0000-7000-8000-000000000002",
    );
  });

  it("shows a name that looks like HTML as text", () => {
    openNotice({ id: OTHER_COMPANY_ID, name: "<b>Bold</b>" });

    expect(
      screen.getByRole("link", { name: "<b>Bold</b>" }),
    ).toBeInTheDocument();
  });
});
