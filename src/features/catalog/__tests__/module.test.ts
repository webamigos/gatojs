import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { modules } from "@/modules.data.generated";
import { events } from "../events";
import catalogModule from "../module";

type Messages = Record<string, string | Record<string, string>>;

function readMessages(locale: string): Messages {
  return JSON.parse(
    readFileSync(path.join(__dirname, "..", "i18n", `${locale}.json`), "utf8"),
  ) as Messages;
}

function textsOf(messages: Messages): [string, string][] {
  return Object.entries(messages).flatMap(([key, value]) =>
    typeof value === "string"
      ? [[key, value] as [string, string]]
      : textsOf(value).map(([inner, text]): [string, string] => [
          `${key}.${inner}`,
          text,
        ]),
  );
}

describe("the catalog module", () => {
  it("is registered once", () => {
    expect(modules.filter(({ key }) => key === "catalog")).toHaveLength(1);
  });

  it("is open to every role, and its link needs the right to see products", () => {
    expect(catalogModule).toMatchObject({
      key: "catalog",
      roles: ["owner", "admin", "member"],
      routePrefixes: ["/catalog"],
      nav: [
        {
          id: "catalog.products",
          href: "/catalog/products",
          labelKey: "nav-products",
          permission: "catalog.view",
        },
      ],
    });
  });

  it("lets a member only see", () => {
    expect(catalogModule.permissions).toMatchObject({
      "catalog.view": { defaultRoles: ["owner", "admin", "member"] },
      "catalog.edit": { defaultRoles: ["owner", "admin"] },
      "catalog.edit-prices": { defaultRoles: ["owner", "admin"] },
      "catalog.view-costs": { defaultRoles: ["owner", "admin"] },
    });
  });

  it("declares its commands", () => {
    expect(catalogModule.commands).toEqual([
      "catalog.save-unit",
      "catalog.delete-unit",
      "catalog.save-tax-rate",
      "catalog.archive-tax-rate",
      "catalog.update-settings",
      "catalog.create-product",
      "catalog.update-product",
      "catalog.archive-product",
      "catalog.restore-product",
      "catalog.archive-variant",
      "catalog.restore-variant",
    ]);
  });

  it("has its events in the catalog of extension points", () => {
    expect(
      extensionPoints.events
        .map(({ key }) => key)
        .filter((key) => key.startsWith("catalog."))
        .toSorted(),
    ).toEqual([
      "catalog.dictionary-changed",
      "catalog.product-archived",
      "catalog.product-created",
      "catalog.product-restored",
      "catalog.product-updated",
      "catalog.settings-changed",
      "catalog.variant-archived",
      "catalog.variant-restored",
    ]);
  });
});

describe("the events of the catalog", () => {
  const values = {
    name: "Cable",
    code: "A1",
    price: "20",
    defaultMinMarginPercent: "12.5",
  };

  it.each([
    [
      "catalog.dictionary-changed",
      { kind: "tax-rate", change: "added", id: "rate-1" },
    ],
    ["catalog.settings-changed", { changedFields: ["currency"] }],
    ["catalog.product-created", { productId: "product-1" }],
    [
      "catalog.product-updated",
      { productId: "product-1", changedFields: ["name"] },
    ],
    ["catalog.product-archived", { recordId: "product-1" }],
    ["catalog.product-restored", { recordId: "product-1" }],
    ["catalog.variant-archived", { recordId: "variant-1" }],
    ["catalog.variant-restored", { recordId: "variant-1" }],
  ] as const)("%s carries no name, price or margin", (name, payload) => {
    expect(events[name].parse({ ...values, ...payload })).toEqual(payload);
  });
});

describe("the texts of the catalog", () => {
  it("have the same keys in en and pl, and none is empty", () => {
    const english = textsOf(readMessages("en"));
    const polish = textsOf(readMessages("pl"));

    expect(polish.map(([key]) => key)).toEqual(english.map(([key]) => key));
    expect(
      [...english, ...polish].filter(([, text]) => text.trim() === ""),
    ).toEqual([]);
  });

  it.each([
    [
      "en",
      {
        "products-empty": "No products yet. Add the first one.",
        "tax-rate-needed": "Add a tax rate first.",
        errors: {
          "code-taken": "Another product has this code",
          "last-variant": "A product needs at least one variant",
          "unit-in-use": "Products use this unit",
          "tax-rate-in-use": "Products use this rate",
          "tax-rate-not-found": "There is no such tax rate",
        },
      },
    ],
    [
      "pl",
      {
        "products-empty": "Nie ma jeszcze produktów. Dodaj pierwszy.",
        "tax-rate-needed": "Najpierw dodaj stawkę podatku.",
        errors: {
          "code-taken": "Inny produkt ma już ten kod",
          "last-variant": "Produkt musi mieć co najmniej jeden wariant",
          "unit-in-use": "Produkty używają tej jednostki",
          "tax-rate-in-use": "Produkty używają tej stawki",
          "tax-rate-not-found": "Nie ma takiej stawki podatku",
        },
      },
    ],
  ])("are those of the spec in %s", (locale, texts) => {
    expect(readMessages(locale)).toMatchObject(texts);
  });
});
