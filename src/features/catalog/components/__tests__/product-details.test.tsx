import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ProductDetails } from "../../contracts/catalog.types";
import { ProductDetailsView } from "../product-details";
import {
  DESK,
  DESK_IN_SIZES,
  FORMER_ID,
  inCatalogApp,
  shownLines,
} from "./catalog-ui-fixture";

function openDetails(product: ProductDetails): string[] {
  const { container } = render(
    inCatalogApp(<ProductDetailsView product={product} />),
  );
  return shownLines(container);
}

function valueAfter(lines: string[], label: string): string | undefined {
  const position = lines.indexOf(label);
  return position === -1 ? undefined : lines[position + 1];
}

describe("the data of a product that cannot be changed", () => {
  it("has the code, the unit and the tax rate next to their names", () => {
    const lines = openDetails(DESK);

    expect(valueAfter(lines, "Code")).toBe("DESK");
    expect(valueAfter(lines, "Unit")).toBe("pcs");
    expect(valueAfter(lines, "Tax rate")).toBe("Full");
    expect(lines).not.toContain("–");
  });

  it("has no field and no button", () => {
    openDetails(DESK_IN_SIZES);

    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps the lines of the description", () => {
    openDetails(DESK);

    const description = screen.getByText(/Solid oak/);
    expect(description.textContent).toBe("Solid oak\nTwo drawers");
    expect(description).toHaveClass(/^whitespace-pre-(line|wrap)$/);
  });

  it("has a dash when there is no description", () => {
    expect(
      valueAfter(openDetails({ ...DESK, description: null }), "Description"),
    ).toBe("–");
  });

  it("has the code and the name of each active variant", () => {
    const text = openDetails(DESK_IN_SIZES).join(" ");

    expect(text).toContain("Variants");
    for (const shown of ["DESK-S", "Small", "DESK-L", "Large"]) {
      expect(text).toContain(shown);
    }
    expect(text).not.toMatch(/DESK-XL|Huge/);
  });

  it("says nothing about variants when only an archived one was there next to it", () => {
    const lines = openDetails({
      ...DESK,
      variants: [
        ...DESK.variants,
        { id: FORMER_ID, code: "DESK-XL", name: "Huge", isArchived: true },
      ],
    });

    expect(valueAfter(lines, "Code")).toBe("DESK");
    expect(lines.join(" ")).not.toMatch(/variant|DESK-XL|Huge/i);
  });
});
