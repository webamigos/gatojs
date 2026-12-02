import { describe, expect, it } from "vitest";
import { replaceRegion } from "../regions.js";

describe("replaceRegion with gato: markers", () => {
  it("fills a gato: region and keeps its markers", () => {
    expect(
      replaceRegion(
        "a\n# gato:modules:start\nold\n# gato:modules:end\nb\n",
        ".env.example",
        "modules",
        "X=1",
      ),
    ).toBe("a\n# gato:modules:start\nX=1\n# gato:modules:end\nb\n");
  });

  it("fills an indented gato: region in // comments", () => {
    expect(
      replaceRegion(
        "model User {\n  // gato:relations:start\n  // gato:relations:end\n}\n",
        "prisma/schema/auth.prisma",
        "relations",
        "  demos Demo[]",
      ),
    ).toBe(
      "model User {\n  // gato:relations:start\n  demos Demo[]\n  // gato:relations:end\n}\n",
    );
  });

  it("stops on a file with only wa: markers as a malformed gato: region", () => {
    expect(() =>
      replaceRegion(
        "a\n# wa:modules:start\n# wa:modules:end\nb\n",
        ".env.example",
        "modules",
        "X=1",
      ),
    ).toThrow(new Error(".env.example: malformed region gato:modules"));
  });

  it("stops on a wa: start with a gato: end as a malformed gato: region", () => {
    expect(() =>
      replaceRegion(
        "a\n# wa:modules:start\n# gato:modules:end\nb\n",
        ".env.example",
        "modules",
        "X=1",
      ),
    ).toThrow(new Error(".env.example: malformed region gato:modules"));
  });

  it("stops on a gato: start with a wa: end as a malformed gato: region", () => {
    expect(() =>
      replaceRegion(
        "a\n# gato:modules:start\n# wa:modules:end\nb\n",
        ".env.example",
        "modules",
        "X=1",
      ),
    ).toThrow(new Error(".env.example: malformed region gato:modules"));
  });

  it("fills a gato: region when another region of the file uses wa: markers", () => {
    expect(
      replaceRegion(
        "# wa:other:start\n# wa:other:end\n# gato:modules:start\n# gato:modules:end\n",
        ".env.example",
        "modules",
        "X=1",
      ),
    ).toBe(
      "# wa:other:start\n# wa:other:end\n# gato:modules:start\nX=1\n# gato:modules:end\n",
    );
  });
});
