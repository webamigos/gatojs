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

  it("still fills a wa: region with wa: markers", () => {
    expect(
      replaceRegion(
        "a\n# wa:modules:start\n# wa:modules:end\nb\n",
        ".env.example",
        "modules",
        "X=1",
      ),
    ).toBe("a\n# wa:modules:start\nX=1\n# wa:modules:end\nb\n");
  });

  it("stops on a wa: start with a gato: end", () => {
    expect(() =>
      replaceRegion(
        "a\n# wa:modules:start\n# gato:modules:end\nb\n",
        ".env.example",
        "modules",
        "X=1",
      ),
    ).toThrow(
      new Error("region modules in .env.example mixes wa: and gato: markers"),
    );
  });

  it("stops on a gato: start with a wa: end", () => {
    expect(() =>
      replaceRegion(
        "a\n# gato:modules:start\n# wa:modules:end\nb\n",
        ".env.example",
        "modules",
        "X=1",
      ),
    ).toThrow(
      new Error("region modules in .env.example mixes wa: and gato: markers"),
    );
  });

  it("stops on a file with a full wa: pair and a full gato: pair for one region", () => {
    expect(() =>
      replaceRegion(
        "# wa:services:start\n# wa:services:end\n# gato:services:start\n# gato:services:end\n",
        "docker-compose.yml",
        "services",
        "",
      ),
    ).toThrow(
      new Error(
        "region services in docker-compose.yml mixes wa: and gato: markers",
      ),
    );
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
