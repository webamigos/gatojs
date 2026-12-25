import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { modules } from "@/modules.data.generated";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { TenantScopeError } from "@/shared/lib/tenant-scope";
import { guardTenantQuery } from "@/shared/lib/tenant-scope/tenant-scope-extension";
import numberingModule from "../module";

const registry: readonly ModuleDef[] = modules;

function errorMessages(locale: "pl" | "en"): unknown {
  const messages = JSON.parse(
    readFileSync(
      path.join(import.meta.dirname, "..", "i18n", `${locale}.json`),
      "utf8",
    ),
  ) as { errors?: unknown };
  return messages.errors;
}

describe("the numbering module", () => {
  it("has no navigation and no routes", () => {
    expect(numberingModule).toMatchObject({
      key: "numbering",
      nav: [],
      routePrefixes: [],
    });
  });

  it("is in the generated registry", () => {
    expect(registry.filter(({ key }) => key === "numbering")).toHaveLength(1);
  });

  it("explains every refusal in Polish and in English", () => {
    expect(errorMessages("pl")).toEqual({
      "number-taken": "Ten numer jest już zajęty",
      "number-invalid": "Numer nie pasuje do wymaganego formatu",
      "manual-not-allowed": "Tego numeru nie można wpisać ręcznie",
      "number-too-far-ahead": "Ten numer za bardzo wyprzedza ostatni numer",
      "numbers-used-up": "W tym okresie nie ma już wolnych numerów",
    });
    expect(errorMessages("en")).toEqual({
      "number-taken": "This number is already taken",
      "number-invalid": "The number does not match the required format",
      "manual-not-allowed": "This number cannot be entered by hand",
      "number-too-far-ahead": "This number is too far ahead of the last one",
      "numbers-used-up": "This period has no numbers left",
    });
  });

  it("refuses to read counters without an organization", async () => {
    const query = vi.fn(async () => []);

    await expect(
      guardTenantQuery({
        model: "NumberSequence",
        operation: "findMany",
        args: { where: { key: "requests.request" } },
        query,
      }),
    ).rejects.toBeInstanceOf(TenantScopeError);
    expect(query).not.toHaveBeenCalled();
  });
});
