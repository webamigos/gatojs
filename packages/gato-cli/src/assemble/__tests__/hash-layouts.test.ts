import { createHash } from "node:crypto";
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { contentHash, stripRegions } from "../hash.js";

const lineArbitrary = fc
  .string({ maxLength: 20 })
  .filter(
    (line) =>
      !/[\r\n]/.test(line) && !line.includes("wa:") && !line.includes("gato:"),
  );
const linesArbitrary = fc.array(lineArbitrary, { maxLength: 5 });
const prefixArbitrary = fc.constantFrom("wa", "gato");

describe("stripRegions with wa: and gato: markers", () => {
  it("empties a wa: region", () => {
    expect(stripRegions("a\n# wa:modules:start\nX\n# wa:modules:end\nb")).toBe(
      "a\n# wa:modules:start\n# wa:modules:end\nb",
    );
  });

  it("empties a gato: region", () => {
    expect(
      stripRegions("a\n# gato:modules:start\nX\n# gato:modules:end\nb"),
    ).toBe("a\n# gato:modules:start\n# gato:modules:end\nb");
  });

  it("does not pair a wa: start with a gato: end", () => {
    expect(
      stripRegions("a\n# wa:modules:start\nX\n# gato:modules:end\nb"),
    ).toBe("a\n# wa:modules:start\nX\n# gato:modules:end\nb");
  });

  it("does not pair a gato: start with a wa: end", () => {
    expect(
      stripRegions("a\n# gato:modules:start\nX\n# wa:modules:end\nb"),
    ).toBe("a\n# gato:modules:start\nX\n# wa:modules:end\nb");
  });

  it("pairs a wa: start with the later wa: end, skipping a gato: end between them", () => {
    expect(
      stripRegions(
        "a\n# wa:modules:start\nX\n# gato:modules:end\nY\n# wa:modules:end\nb",
      ),
    ).toBe("a\n# wa:modules:start\n# wa:modules:end\nb");
  });

  it("pairs a gato: start with the later gato: end, skipping a wa: end between them", () => {
    expect(
      stripRegions(
        "a\n# gato:modules:start\nX\n# wa:modules:end\nY\n# gato:modules:end\nb",
      ),
    ).toBe("a\n# gato:modules:start\n# gato:modules:end\nb");
  });

  it("empties an indented gato: region in // comments", () => {
    expect(
      stripRegions(
        "model User {\n  // gato:relations:start\n  demos Demo[]\n  // gato:relations:end\n}",
      ),
    ).toBe(
      "model User {\n  // gato:relations:start\n  // gato:relations:end\n}",
    );
  });

  it("hashes a region file with a filled gato: region as its emptied content", () => {
    const filled = "a\n# gato:modules:start\nX=1\n# gato:modules:end\nb";
    const emptied = "a\n# gato:modules:start\n# gato:modules:end\nb";
    expect(contentHash(".env.example", Buffer.from(filled))).toBe(
      createHash("sha256").update(emptied).digest("hex"),
    );
  });

  test.prop([prefixArbitrary, linesArbitrary, linesArbitrary, linesArbitrary])(
    "a region whose start and end share a prefix loses exactly its body",
    (prefix, before, inner, after) => {
      const start = `# ${prefix}:modules:start`;
      const end = `# ${prefix}:modules:end`;
      expect(
        stripRegions([...before, start, ...inner, end, ...after].join("\n")),
      ).toBe([...before, start, end, ...after].join("\n"));
    },
  );

  test.prop([linesArbitrary, linesArbitrary, linesArbitrary, fc.boolean()])(
    "a start and an end of different prefixes leave the content unchanged",
    (before, inner, after, waFirst) => {
      const start = waFirst ? "# wa:modules:start" : "# gato:modules:start";
      const end = waFirst ? "# gato:modules:end" : "# wa:modules:end";
      const content = [...before, start, ...inner, end, ...after].join("\n");
      expect(stripRegions(content)).toBe(content);
    },
  );
});
