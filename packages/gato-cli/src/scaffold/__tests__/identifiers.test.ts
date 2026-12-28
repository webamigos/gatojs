import { describe, expect, it } from "vitest";

import { isDeclarable, topLevelNames } from "../identifiers.js";

describe("isDeclarable", () => {
  it.each(["order", "archiveOrder", "$order", "_order", "order2"])(
    "is true for the ordinary name %s",
    (name) => {
      expect(isDeclarable(name)).toBe(true);
    },
  );

  it.each(["delete", "class", "let", "static", "await", "2fa", "two-words"])(
    "is false for %s, which cannot be declared",
    (name) => {
      expect(isDeclarable(name)).toBe(false);
    },
  );
});

describe("topLevelNames of an import", () => {
  it("lists the names of an import on several lines with a trailing comma", () => {
    const source = `import {
  runCommand,
  defineCommand,
} from "@/shared/lib/commands";
`;

    expect(topLevelNames(source)).toEqual(["runCommand", "defineCommand"]);
  });

  it("drops the type keyword inside the braces", () => {
    const source = `import { type OperationResult, failure } from "@/shared/types";
`;

    expect(topLevelNames(source)).toEqual(["OperationResult", "failure"]);
  });

  it("lists the names of a type-only import", () => {
    const source = `import type { Order, Invoice } from "@prisma/client";
`;

    expect(topLevelNames(source)).toEqual(["Order", "Invoice"]);
  });

  it("lists the local name of a renamed import", () => {
    const source = `import { archive as archiveRow } from "./archive";
`;

    expect(topLevelNames(source)).toEqual(["archiveRow"]);
  });

  it("lists the local name when the renamed import ends with type or is a type", () => {
    const source = `import { Subtype as Kind, type Order as OrderRow } from "./orders";
`;

    expect(topLevelNames(source)).toEqual(["Kind", "OrderRow"]);
  });
});

describe("topLevelNames of a declaration", () => {
  it("lists constants, async functions and types without export", () => {
    const source = `const limit = 10;
async function archiveOrder() {}
type OrderRow = { id: string };
`;

    expect(topLevelNames(source)).toEqual([
      "limit",
      "archiveOrder",
      "OrderRow",
    ]);
  });

  it("lists exported constants, async functions and types", () => {
    const source = `export const limit = 10;
export async function archiveOrder() {}
export type OrderRow = { id: string };
`;

    expect(topLevelNames(source)).toEqual([
      "limit",
      "archiveOrder",
      "OrderRow",
    ]);
  });

  it("leaves out a name declared inside a function", () => {
    const source = `function archiveOrder() {
  const inner = 1;
}
`;

    expect(topLevelNames(source)).toEqual(["archiveOrder"]);
  });

  it("lists imported names before declared ones", () => {
    const source = `import { failure } from "@/shared/types";

export const limit = 10;
`;

    expect(topLevelNames(source)).toEqual(["failure", "limit"]);
  });
});
