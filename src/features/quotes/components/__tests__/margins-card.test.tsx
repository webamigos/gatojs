import { screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it } from "vitest";
import { MarginsCard } from "../margins-card";
import { CABLE_ITEM, DELIVERY_ITEM } from "./quote-data";
import { open, region, type Locale } from "./quotes-ui-fixture";

type Margins = ComponentProps<typeof MarginsCard>["margins"];

const FACTS = { cost: "79", marginPercent: "19.39", minMarginPercent: "20" };

function openCard(margins: Margins, locale: Locale = "en") {
  open(
    <MarginsCard
      items={[CABLE_ITEM, DELIVERY_ITEM]}
      margins={margins}
      currency="EUR"
    />,
    { locale },
  );
}

describe("the card about costs and margins", () => {
  it("has the cost, the margin and the lowest margin next to their item", () => {
    openCard(
      new Map([
        [DELIVERY_ITEM.id, null],
        [CABLE_ITEM.id, FACTS],
      ]),
    );

    expect(region("Costs and margins")).toHaveTextContent(
      /Copper cable\s*Cost: €79\.00 · Margin: 19\.39% · Minimum: 20%\s*Delivery\s*The cost is not known/,
    );
    expect(region("Costs and margins")).toHaveTextContent(
      "Only people who may see costs see this.",
    );
  });

  it("says that the cost is not known when the query has nothing about the item", () => {
    openCard(new Map());

    expect(screen.getAllByText("The cost is not known")).toHaveLength(2);
  });

  it("has a margin below zero, and a dash for an item that is given away", () => {
    openCard(
      new Map([
        [CABLE_ITEM.id, { ...FACTS, marginPercent: "-58" }],
        [DELIVERY_ITEM.id, { ...FACTS, marginPercent: null }],
      ]),
    );

    expect(region("Costs and margins")).toHaveTextContent(
      /Margin: [-−]58% · Minimum: 20%/,
    );
    expect(region("Costs and margins")).toHaveTextContent(
      "Cost: €79.00 · Margin: – · Minimum: 20%",
    );
  });

  it("writes the numbers in the language of the page", () => {
    openCard(new Map([[CABLE_ITEM.id, FACTS]]), "pl");

    expect(region("Koszty i marże")).toHaveTextContent(
      "Koszt: 79,00 € · Marża: 19,39% · Minimum: 20%",
    );
  });
});
