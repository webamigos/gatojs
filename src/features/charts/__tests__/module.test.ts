import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { modules } from "@/modules.data.generated";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import chartsModule from "../module";

const registry: readonly ModuleDef[] = modules;

describe("the charts module", () => {
  it("has no navigation and no routes", () => {
    expect(chartsModule).toMatchObject({
      key: "charts",
      nav: [],
      routePrefixes: [],
    });
  });

  it("is in the generated registry", () => {
    expect(registry.filter(({ key }) => key === "charts")).toHaveLength(1);
  });

  it.each(["stat-tile", "bar-list"])(
    "keeps %s a server component",
    (component) => {
      expect(
        readFileSync(
          path.join(import.meta.dirname, `../components/${component}.tsx`),
          "utf8",
        ),
      ).not.toMatch(/["']use client["']/);
    },
  );
});
