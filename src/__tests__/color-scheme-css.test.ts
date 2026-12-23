// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import postcss, { type Rule } from "postcss";
import { describe, expect, it } from "vitest";

const globalsPath = path.resolve(import.meta.dirname, "../app/globals.css");

function colorSchemesOf(selector: string): string[] {
  const root = postcss.parse(fs.readFileSync(globalsPath, "utf8"));
  return root.nodes
    .filter(
      (node): node is Rule =>
        node.type === "rule" && node.selector === selector,
    )
    .flatMap((rule) =>
      rule.nodes
        .filter((node) => node.type === "decl" && node.prop === "color-scheme")
        .map((node) => (node.type === "decl" ? node.value : "")),
    );
}

describe("color-scheme in globals.css", () => {
  it("the dark theme declares color-scheme: dark, so the browser draws light date icons and scrollbars", () => {
    expect(colorSchemesOf(".dark")).toEqual(["dark"]);
  });

  it("the light theme does not declare a dark color-scheme", () => {
    expect(colorSchemesOf(":root")).not.toContain("dark");
  });
});
