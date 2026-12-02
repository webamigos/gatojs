import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { migrateRegionMarkers } from "../regions.js";

const LEGACY_TOKEN =
  /wa:(relations|modules|services|ci-integration|workspaces):(start|end)/;

describe("migrateRegionMarkers (M2)", () => {
  it("rewrites a hash-comment marker", () => {
    expect(migrateRegionMarkers("# wa:modules:start")).toBe(
      "# gato:modules:start",
    );
  });

  it("rewrites a slash-comment marker", () => {
    expect(migrateRegionMarkers("// wa:relations:end")).toBe(
      "// gato:relations:end",
    );
  });

  it("keeps the indentation of a YAML marker", () => {
    expect(migrateRegionMarkers("      # wa:ci-integration:start")).toBe(
      "      # gato:ci-integration:start",
    );
  });

  it("rewrites the start and end markers of all five regions in a file", () => {
    const content = [
      "model User {",
      "  // wa:relations:start",
      "  // wa:relations:end",
      "}",
      "# wa:modules:start",
      "SECRET=1",
      "# wa:modules:end",
      "services:",
      "  # wa:services:start",
      "  # wa:services:end",
      "    steps:",
      "      # wa:ci-integration:start",
      "      # wa:ci-integration:end",
      '  "workspaces": [',
      "    // wa:workspaces:start",
      "    // wa:workspaces:end",
      "  ]",
      "",
    ].join("\n");
    expect(migrateRegionMarkers(content)).toBe(
      [
        "model User {",
        "  // gato:relations:start",
        "  // gato:relations:end",
        "}",
        "# gato:modules:start",
        "SECRET=1",
        "# gato:modules:end",
        "services:",
        "  # gato:services:start",
        "  # gato:services:end",
        "    steps:",
        "      # gato:ci-integration:start",
        "      # gato:ci-integration:end",
        '  "workspaces": [',
        "    // gato:workspaces:start",
        "    // gato:workspaces:end",
        "  ]",
        "",
      ].join("\n"),
    );
  });

  it.each([
    ["relations"],
    ["modules"],
    ["services"],
    ["ci-integration"],
    ["workspaces"],
  ])("rewrites both markers of the %s region", (name) => {
    const expected: Record<string, string> = {
      relations: "# gato:relations:start\nx\n# gato:relations:end\n",
      modules: "# gato:modules:start\nx\n# gato:modules:end\n",
      services: "# gato:services:start\nx\n# gato:services:end\n",
      "ci-integration":
        "# gato:ci-integration:start\nx\n# gato:ci-integration:end\n",
      workspaces: "# gato:workspaces:start\nx\n# gato:workspaces:end\n",
    };
    expect(
      migrateRegionMarkers(`# wa:${name}:start\nx\n# wa:${name}:end\n`),
    ).toBe(expected[name]);
  });

  it("leaves an unknown region name unchanged", () => {
    expect(migrateRegionMarkers("# wa:other:start\n# wa:other:end\n")).toBe(
      "# wa:other:start\n# wa:other:end\n",
    );
  });

  it("leaves a prose mention without :start or :end unchanged", () => {
    expect(migrateRegionMarkers("see wa:modules in the docs")).toBe(
      "see wa:modules in the docs",
    );
  });

  it("leaves a token with another suffix unchanged", () => {
    expect(migrateRegionMarkers("# wa:modules:middle")).toBe(
      "# wa:modules:middle",
    );
  });

  it("leaves other wa mentions on a marker line unchanged", () => {
    expect(
      migrateRegionMarkers("# wa:modules:start (managed by npm run wa)"),
    ).toBe("# gato:modules:start (managed by npm run wa)");
  });

  it("keeps CRLF line endings", () => {
    expect(
      migrateRegionMarkers(
        "A=1\r\n# wa:modules:start\r\nB=2\r\n# wa:modules:end\r\n",
      ),
    ).toBe("A=1\r\n# gato:modules:start\r\nB=2\r\n# gato:modules:end\r\n");
  });

  it("leaves already migrated markers unchanged", () => {
    expect(
      migrateRegionMarkers("# gato:modules:start\n# gato:modules:end\n"),
    ).toBe("# gato:modules:start\n# gato:modules:end\n");
  });

  it("returns content without markers unchanged", () => {
    expect(migrateRegionMarkers("")).toBe("");
    expect(migrateRegionMarkers("swap wa\n.wa/kit.json\n")).toBe(
      "swap wa\n.wa/kit.json\n",
    );
  });

  const markerLine = fc
    .tuple(
      fc.constantFrom("", "  ", "      ", "\t"),
      fc.constantFrom("# ", "// ", "<!-- ", ""),
      fc.constantFrom("wa:", "gato:", "xwa:", "wa"),
      fc.constantFrom(
        "relations",
        "modules",
        "services",
        "ci-integration",
        "workspaces",
        "other",
        "module",
      ),
      fc.constantFrom(":start", ":end", "", ":", ":starts"),
      fc.constantFrom("", " -->", " trailing"),
    )
    .map((parts) => parts.join(""));
  const anyLine = fc
    .string({ maxLength: 30 })
    .filter((line) => !/[\r\n]/.test(line));
  const contentArbitrary = fc
    .tuple(
      fc.array(fc.oneof(markerLine, anyLine), { maxLength: 12 }),
      fc.constantFrom("\n", "\r\n"),
    )
    .map(([lines, eol]) => lines.join(eol));

  test.prop([contentArbitrary])(
    "applying it twice equals applying it once",
    (content) => {
      const once = migrateRegionMarkers(content);
      expect(migrateRegionMarkers(once)).toBe(once);
    },
  );

  test.prop([contentArbitrary])(
    "changes only lines that contained a legacy region token and keeps the line count",
    (content) => {
      const before = content.split("\n");
      const after = migrateRegionMarkers(content).split("\n");
      expect(after).toHaveLength(before.length);
      before.forEach((line, index) => {
        if (after[index] !== line) {
          expect(line).toMatch(LEGACY_TOKEN);
        }
      });
    },
  );

  test.prop([contentArbitrary])(
    "leaves no legacy region token behind",
    (content) => {
      expect(migrateRegionMarkers(content)).not.toMatch(
        /(^|[^A-Za-z0-9_-])wa:(relations|modules|services|ci-integration|workspaces):(start|end)(?![A-Za-z0-9_-])/m,
      );
    },
  );
});
