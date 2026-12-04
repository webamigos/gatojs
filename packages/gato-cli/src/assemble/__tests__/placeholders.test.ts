import { describe, expect, it } from "vitest";
import { applyPlaceholders } from "../placeholders.js";
import { testConfig } from "./manifests.js";

const names = { name: "Acme Shop", slug: "acme-shop", snake: "acme_shop" };

describe("applyPlaceholders", () => {
  it("podmienia kazde wystapienie wszystkich trzech placeholderow", () => {
    expect(
      applyPlaceholders(
        "src/shared/config/project.ts",
        "Gato Project gato-project gato_project Gato Project",
        testConfig,
        names,
      ),
    ).toBe("Acme Shop acme-shop acme_shop Acme Shop");
  });

  it("podmienia wiele wystapien tego samego placeholdera", () => {
    expect(
      applyPlaceholders(
        "README.md",
        "gato-project/gato-project gato_project_gato_project",
        testConfig,
        names,
      ),
    ).toBe("acme-shop/acme-shop acme_shop_acme_shop");
  });

  it("plik spoza placeholderFiles zostaje bez zmian", () => {
    expect(
      applyPlaceholders(
        "src/x.test.ts",
        '"Gato Project" gato-project',
        testConfig,
        names,
      ),
    ).toBe('"Gato Project" gato-project');
  });

  it("dopasowanie sciezki jest dokladne a nie przez prefiks", () => {
    expect(
      applyPlaceholders("README.md.bak", "Gato Project", testConfig, names),
    ).toBe("Gato Project");
  });

  it("wartosci placeholderow pochodza z konfiguracji", () => {
    const config = {
      ...testConfig,
      placeholders: {
        projectName: "Kit",
        projectSlug: "kit-slug",
        projectSnake: "kit_snake",
      },
    };
    expect(
      applyPlaceholders(
        "README.md",
        "Kit kit-slug kit_snake Gato Project",
        config,
        names,
      ),
    ).toBe("Acme Shop acme-shop acme_shop Gato Project");
  });
});
