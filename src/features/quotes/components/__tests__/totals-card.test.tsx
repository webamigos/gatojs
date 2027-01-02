import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TotalsCard } from "../totals-card";
import { TotalsList } from "../totals-list";
import { button, open, region, shownLines } from "./quotes-ui-fixture";
import type { ComponentProps } from "react";

const TWO_RATES = {
  net: "84.42",
  tax: "14.85",
  gross: "99.27",
  rates: [
    {
      taxRateId: "0190a000-0000-7000-8000-0000000000d1",
      taxRateName: "23%",
      net: "53.97",
      tax: "12.41",
    },
    {
      taxRateId: "0190a000-0000-7000-8000-0000000000d2",
      taxRateName: "8%",
      net: "30.45",
      tax: "2.44",
    },
  ],
};

function openCard(props: Partial<ComponentProps<typeof TotalsCard>> = {}) {
  return open(
    <TotalsCard
      totals={null}
      currency="PLN"
      code={undefined}
      isCounting={false}
      isConnectionLost={false}
      onRetry={vi.fn()}
      {...props}
    />,
  );
}

describe("the totals of a quote", () => {
  it("have the net, the tax of each rate and the gross", () => {
    open(
      <div data-testid="totals">
        <TotalsList totals={TWO_RATES} currency="EUR" />
      </div>,
    );

    expect(shownLines(screen.getByTestId("totals"))).toEqual([
      "Net",
      "€84.42",
      "Tax 23% of €53.97",
      "€12.41",
      "Tax 8% of €30.45",
      "€2.44",
      "Gross",
      "€99.27",
    ]);
  });

  it("have the digits of the currency and the format of the language", () => {
    open(
      <TotalsList
        totals={{ net: "949", tax: "95", gross: "1044", rates: [] }}
        currency="JPY"
      />,
      { locale: "pl" },
    );

    expect(document.body).toHaveTextContent("Brutto");
    expect(document.body).toHaveTextContent("1044 JPY");
    expect(document.body).not.toHaveTextContent("1044,00");
  });
});

describe("the card with the totals", () => {
  it("shows the amounts when they are counted", () => {
    openCard({ totals: TWO_RATES, currency: "EUR" });

    expect(region("Totals")).toHaveTextContent("€99.27");
    expect(region("Totals")).not.toHaveTextContent("Fill in the items");
    expect(screen.queryByRole("button", { name: "Count again" })).toBeNull();
  });

  it("asks for the items when there is nothing to count", () => {
    openCard();

    expect(region("Totals")).toHaveTextContent(
      "Fill in the items to see the total.",
    );
  });

  it("says that the amounts are being counted", () => {
    openCard({ isCounting: true });

    expect(region("Totals")).toHaveTextContent("Counting the amounts…");
    expect(region("Totals")).not.toHaveTextContent("Fill in the items");
  });

  it("does not blame the items for a refusal it has no text for", () => {
    openCard({ code: "contacts.company-not-found" });

    expect(region("Totals")).not.toHaveTextContent("Fill in the items");
    expect(region("Totals")).not.toHaveTextContent(
      "contacts.company-not-found",
    );
    expect(region("Totals")).not.toHaveTextContent(/^Totals$/);
  });

  it("has a button to count again after a lost connection", async () => {
    const onRetry = vi.fn();
    const user = openCard({ isConnectionLost: true, onRetry });
    expect(region("Totals")).toHaveTextContent(
      "Connection error. Please try again.",
    );

    await user.click(button("Count again"));

    expect(onRetry).toHaveBeenCalledOnce();
  });
});
