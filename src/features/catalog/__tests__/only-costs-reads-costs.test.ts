import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { names, readsCosts } from "./cost-reads-fixture";

const SRC = path.resolve(import.meta.dirname, "../../..");
const MODULE = "features/catalog/";

// WHY: parsing every file of the app is slow, so only a file with one of these words is parsed.
const WORTH_PARSING =
  /variantCost|productMargin|ariantCosts|roductMargins|variant_costs|product_margins|costsForVerdicts|\b(cost|margin)["']?\s*:/;

const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((file) => file.replaceAll(path.sep, "/"))
  .filter(
    (file) =>
      /\.(ts|tsx|mts|mjs|js|jsx)$/.test(file) &&
      !file.startsWith("generated/") &&
      !/(^|\/)__tests__\/|\.(test|spec)\./.test(file),
  )
  .map((file) => ({ file, text: readFileSync(path.join(SRC, file), "utf8") }))
  .filter(({ text }) => WORTH_PARSING.test(text));

const lines = (...rows: string[]) => rows.join("\n");

describe("the tables of costs and lowest margins", () => {
  it("are read and written only by services/costs.ts", () => {
    expect(
      sources
        .filter(({ file, text }) => readsCosts(text, file.startsWith(MODULE)))
        .map(({ file }) => file),
    ).toEqual(["features/catalog/services/costs.ts"]);
  });

  it("give costs without a check of the permission only to the verdicts", () => {
    expect(
      sources
        .filter(({ text }) => names(text, "costsForVerdicts"))
        .map(({ file }) => file)
        .toSorted(),
    ).toEqual([
      "features/catalog/services/costs.ts",
      "features/catalog/services/margin-verdicts.ts",
    ]);
  });

  it("are not given to other modules as a whole file", () => {
    const api = readFileSync(path.join(SRC, MODULE, "api.ts"), "utf8");

    expect(api).not.toMatch(/export\s*\*/);
  });
});

describe("the search for a read of costs", () => {
  it.each([
    ["the delegate", "await db.variantCost.findMany({ where });"],
    ["the delegate in brackets", 'await db["productMargin"].findFirst();'],
    ["a renamed delegate", "const { variantCost: rows } = prisma;"],
    [
      "the relation of the organization",
      "prisma.organization.findFirst({ select: { catalogVariantCosts: true } });",
    ],
    ["raw SQL", "prisma.$queryRaw`SELECT * FROM catalog_variant_costs`;"],
    [
      "raw SQL with a value",
      "tx.$queryRaw`SELECT ${one} FROM catalog_product_margins WHERE ${two}`;",
    ],
    [
      "a select of a variant",
      "prisma.productVariant.findMany({ select: { cost: true } });",
    ],
    [
      "an include of a variant",
      "prisma.productVariant.findMany({ include: { cost: { select: { cost: true } } } });",
    ],
    [
      "a select inside a product",
      lines(
        "prisma.product.findMany({",
        "  select: { variants: { where, select: { id: true, cost: { select } } } },",
        "});",
      ),
    ],
    [
      "a variant of a price",
      "db.priceListItem.findMany({ select: { variant: { include: { cost: true } } } });",
    ],
    ["a product", 'tx.product.findFirst({ include: { "margin": true } });'],
    [
      "a filter that tells whether there is a cost",
      "prisma.productVariant.count({ where: { cost: { isNot: null } } });",
    ],
    [
      "an order by the cost",
      'prisma.productVariant.findMany({ orderBy: { cost: { cost: "asc" } } });',
    ],
  ])("finds %s", (_name, source) => {
    expect(readsCosts(source, false)).toBe(true);
  });

  it("finds a select without its query inside the module", () => {
    const source = "const fields = { select: { margin: { select: {} } } };";

    expect(readsCosts(source, true)).toBe(true);
  });

  it.each([
    ["a comment", "// variantCost is read elsewhere\nexport {};"],
    ["a type of the view", "const row: VariantCostView = { cost: null };"],
    [
      "an input of the form",
      "send({ variants: [{ variantId, cost: text }] });",
    ],
    [
      "a model of a project with its own cost",
      "prisma.trip.findMany({ select: { cost: true, margin: true } });",
    ],
  ])("does not stop at %s", (_name, source) => {
    expect(readsCosts(source, false)).toBe(false);
  });

  it("finds a use of the costs without a check", () => {
    expect(
      names(
        'import { costsForVerdicts as all } from "./costs";',
        "costsForVerdicts",
      ),
    ).toBe(true);
    expect(
      names('import { readCosts } from "./costs";', "costsForVerdicts"),
    ).toBe(false);
  });
});
