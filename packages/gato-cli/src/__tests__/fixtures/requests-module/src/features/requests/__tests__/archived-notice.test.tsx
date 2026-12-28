import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import { ArchivedNotice } from "../components/archived-notice";
import { messages } from "./next-fixture";

function openNotice(reason: string | null): HTMLElement {
  const { container } = render(
    <TestIntlProvider locale="en" messages={messages}>
      <ArchivedNotice archivedOn="3/14/28, 12:00 PM" reason={reason} />
    </TestIntlProvider>,
  );
  return container;
}

describe("the notice of an archived request", () => {
  it("has the date and the reason", () => {
    openNotice("Duplicate");

    expect(
      screen.getByText("Archived on 3/14/28, 12:00 PM"),
    ).toBeInTheDocument();
    expect(screen.getByText("Reason: Duplicate")).toBeInTheDocument();
  });

  it("has only the date when there is no reason", () => {
    expect(openNotice(null)).toHaveTextContent(
      /^Archived on 3\/14\/28, 12:00 PM$/,
    );
  });
});
