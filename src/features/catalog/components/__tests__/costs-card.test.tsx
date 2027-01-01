import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./catalog-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./catalog-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/set-costs-command",
  async () => (await import("./catalog-ui-fixture")).commandFiles.setCosts,
);

import { prepareBrowser, resetCatalogUi, textbox } from "./catalog-ui-fixture";
import {
  IN_SIZES,
  MINIMUM,
  NO_COST,
  ONE,
  openCosts,
  SMALL,
} from "./costs-ui-fixture";

const card = (name = "Cost and margin") => screen.getByRole("region", { name });

function expectNothingToType(): void {
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
}

beforeAll(prepareBrowser);

beforeEach(resetCatalogUi);

describe("the card of costs without a currency", () => {
  it.each([true, false])(
    "asks for the currency and leads to the settings, with canEdit %s",
    (canEdit) => {
      openCosts({ ...ONE, currency: null, version: null }, { canEdit });

      expect(card()).toHaveTextContent("Choose the currency of costs first.");
      expect(screen.getByRole("link")).toHaveAttribute(
        "href",
        "/catalog/settings",
      );
      expectNothingToType();
    },
  );
});

describe("the card of costs for a person who may not change them", () => {
  it("has the cost and the lowest margin of the product", () => {
    openCosts(ONE, { canEdit: false });

    expect(card()).toHaveTextContent("€80.00");
    expect(card()).toHaveTextContent("Lowest margin of this product");
    expect(card()).toHaveTextContent("20%");
    expect(card()).not.toHaveTextContent("No cost.");
    expect(card()).not.toHaveTextContent("Empty:");
    expectNothingToType();
  });

  it("has each variant with its cost or with what a missing one means", () => {
    openCosts(
      {
        ...IN_SIZES,
        variants: [
          { ...SMALL, cost: "7331.4242" },
          ...IN_SIZES.variants.slice(1),
        ],
      },
      { canEdit: false },
    );

    expect(card()).toHaveTextContent(
      /Small.*€7,331\.4242.*Large.*No cost\. Quotes with this product will need an approval\./,
    );
    expectNothingToType();
  });

  it("does not take a cost of 0 and a lowest margin of 0 for missing ones", () => {
    openCosts(
      {
        ...IN_SIZES,
        minMarginPercent: "0",
        variants: [{ ...SMALL, cost: "0" }],
      },
      { canEdit: false },
    );

    expect(card()).toHaveTextContent("€0.00");
    expect(card()).toHaveTextContent("0%");
    expect(card()).not.toHaveTextContent("No cost.");
    expect(card()).not.toHaveTextContent("Empty:");
  });

  it.each([
    ["12.5", "Empty: the one from the catalog settings, 12.5%"],
    ["0", "Empty: the one from the catalog settings, 0%"],
    [null, "Empty: never below the cost"],
  ])(
    "says what is valid without an own margin when the default is %j",
    (defaultMinMarginPercent, hint) => {
      openCosts(
        { ...ONE, minMarginPercent: null, defaultMinMarginPercent },
        { canEdit: false },
      );

      expect(card()).toHaveTextContent(hint);
    },
  );

  it("is in the language of the page", () => {
    openCosts(
      { ...IN_SIZES, currency: "PLN", minMarginPercent: null },
      { canEdit: false, locale: "pl" },
    );

    expect(card("Koszt i marża")).toHaveTextContent("80,00 zł");
    expect(card("Koszt i marża")).toHaveTextContent(
      "Brak kosztu. Oferty z tym produktem będą wymagać akceptacji.",
    );
    expect(card("Koszt i marża")).toHaveTextContent(
      "Puste: ta z ustawień katalogu, 12,5%",
    );
  });
});

describe("the card of costs for a person who may change them", () => {
  it("has one field of a product without variants, and the lowest margin", () => {
    openCosts(ONE);

    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(textbox("Cost")).toHaveValue("80.00");
    expect(textbox("Cost")).toHaveAccessibleDescription(/€/);
    expect(textbox(MINIMUM)).toHaveValue("20");
  });

  it("names each field after the variant, or after its code without a name", () => {
    openCosts({
      ...IN_SIZES,
      variants: [
        ...IN_SIZES.variants,
        {
          variantId: "0190a000-0000-7000-8000-0000000000e4",
          code: "DESK-M",
          name: null,
          cost: "0",
        },
      ],
    });

    expect(textbox("Cost: Small")).toHaveValue("80.00");
    expect(textbox("Cost: Large")).toHaveValue("");
    expect(textbox("Cost: DESK-M")).toHaveValue("0.00");
  });

  it("says what a missing cost means only next to an empty field", () => {
    openCosts(IN_SIZES);

    expect(textbox("Cost: Large")).toHaveAccessibleDescription(NO_COST);
    expect(textbox("Cost: Small")).not.toHaveAccessibleDescription(NO_COST);
  });

  it.each([
    ["12.5", /Empty: the one from the catalog settings, 12\.5%/],
    [null, /Empty: never below the cost/],
  ])(
    "says what an empty margin means when the default is %j",
    (defaultMinMarginPercent, hint) => {
      openCosts({ ...ONE, minMarginPercent: null, defaultMinMarginPercent });

      expect(textbox(MINIMUM)).toHaveValue("");
      expect(textbox(MINIMUM)).toHaveAccessibleDescription(hint);
    },
  );
});
