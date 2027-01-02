import { describe, expect, it } from "vitest";
import { moduleWithDependents } from "../disabled-module";

const MODULES = [
  { key: "invoices", requires: ["orders"] },
  { key: "orders", requires: ["customers", "numbers"] },
  { key: "customers" },
  { key: "numbers", requires: [] },
];

describe("moduleWithDependents", () => {
  it("names the module and everything that needs it, also through another module", () => {
    expect(moduleWithDependents("customers", MODULES)).toEqual([
      "customers",
      "invoices",
      "orders",
    ]);
  });

  it("names only the module when nothing needs it", () => {
    expect(moduleWithDependents("invoices", MODULES)).toEqual(["invoices"]);
  });
});
