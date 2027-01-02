import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import {
  acceptsInput,
  generatedTool,
} from "@/shared/lib/mcp-tools/__tests__/generated-tool-fixture";
import { mcpTools } from "../mcp-tools";

const SEARCH = "catalog.search-products";
const PRICE = "catalog.get-price";

describe("the tools of the catalog", () => {
  it("are these two, and each needs catalog.view", () => {
    expect(
      Object.entries(mcpTools.tools).map(([key, { permission }]) => [
        key,
        permission,
      ]),
    ).toEqual([
      ["catalog.search-products", "catalog.view"],
      ["catalog.get-price", "catalog.view"],
    ]);
  });
});

describe("the input of the search for products", () => {
  it("is trimmed, and the first 50 when nothing is said", () => {
    expect(generatedTool(SEARCH).input.parse({ search: " cable " })).toEqual({
      search: "cable",
      limit: 50,
      offset: 0,
    });
  });

  it.each([
    { limit: 1 },
    { limit: 100 },
    { offset: 10_000 },
    { search: "a".repeat(200) },
  ])("accepts %j", (input) => {
    expect(acceptsInput(SEARCH, input)).toBe(true);
  });

  it.each([
    { limit: 0 },
    { limit: 101 },
    { limit: 1.5 },
    { limit: "10" },
    { offset: -1 },
    { offset: 10_001 },
    { search: "" },
    { search: "   " },
    { search: "a".repeat(201) },
  ])("refuses %j", (input) => {
    expect(acceptsInput(SEARCH, input)).toBe(false);
  });
});

describe("the input of the price", () => {
  it("has the quantity 1 and nothing else by default", () => {
    expect(generatedTool(PRICE).input.parse({ variantId: "v-1" })).toEqual({
      variantId: "v-1",
      quantity: "1",
    });
  });

  it.each([
    {},
    { variantId: 7 },
    { variantId: "v-1", quantity: 2 },
    { variantId: "v-1", day: "2027-02-30" },
    { variantId: "v-1", day: "01.03.2027" },
    { variantId: "v-1", companyId: null },
  ])("refuses %j", (input) => {
    expect(acceptsInput(PRICE, input)).toBe(false);
  });
});

describe("a field that the contract does not name", () => {
  const SECRET = { cost: "7", marginPercent: "30", discount: "5" };

  it("does not leave the search for products", () => {
    const item = { variantId: "v-1", code: "A1", name: "Cable", unit: "pcs" };

    expect(
      generatedTool(SEARCH).output.parse({
        items: [{ ...item, ...SECRET }],
        hasMore: false,
        ...SECRET,
      }),
    ).toStrictEqual({ items: [item], hasMore: false });
  });

  it("does not leave the price", () => {
    const price = {
      unitPrice: "20",
      currency: "PLN",
      priceListName: "Standard",
    };

    expect(
      generatedTool(PRICE).output.parse({
        price: { ...price, ...SECRET, priceListId: "l-1" },
        ...SECRET,
      }),
    ).toStrictEqual({ price });
  });
});
