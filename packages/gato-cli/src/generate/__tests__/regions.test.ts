import { describe, expect, it } from "vitest";
import { replaceRegion } from "../regions.js";

describe("replaceRegion", () => {
  it("zastępuje treść regionu", () => {
    const src = "a\n// gato:x:start\nold\n// gato:x:end\nb\n";
    expect(replaceRegion(src, "f.ts", "x", "new")).toBe(
      "a\n// gato:x:start\nnew\n// gato:x:end\nb\n",
    );
  });

  it("pusty body zostawia region pusty", () => {
    const src = "# gato:x:start\nold\n# gato:x:end\n";
    expect(replaceRegion(src, "f", "x", "")).toBe(
      "# gato:x:start\n# gato:x:end\n",
    );
  });

  it("zachowuje wielolinijkowy body", () => {
    const src = "# gato:x:start\n# gato:x:end\n";
    expect(replaceRegion(src, "f", "x", "a\nb")).toBe(
      "# gato:x:start\na\nb\n# gato:x:end\n",
    );
  });

  it.each([
    ["brak end", "// gato:x:start\n"],
    ["podwójny start", "// gato:x:start\n// gato:x:start\n// gato:x:end\n"],
    ["end przed start", "// gato:x:end\n// gato:x:start\n"],
    [
      "start i end w tej samej linii",
      "a\n/* gato:x:start */ old /* gato:x:end */\nb\n",
    ],
    ["brak regionu", "nic\n"],
  ])("%s → błąd z nazwą pliku", (_, src) => {
    expect(() => replaceRegion(src, ".env.example", "x", "")).toThrow(
      ".env.example: malformed region gato:x",
    );
  });

  it.each([
    ["znacznik start", "a\n# gato:x:start\nb"],
    ["znacznik end", "a\n# gato:x:end\nb"],
    ["znacznik end w środku linii", "KEY=1 /* gato:x:end */"],
    ["znacznik start w ostatniej linii", "a\nb # gato:x:start"],
  ])("body ze znacznikiem tego samego markera (%s) → błąd", (_, body) => {
    const src = "# gato:x:start\nold\n# gato:x:end\n";
    expect(() => replaceRegion(src, ".env.example", "x", body)).toThrow(
      ".env.example: content of region gato:x contains a region marker",
    );
  });

  it("body ze znacznikiem innego markera jest dozwolony", () => {
    const src = "# gato:modules:start\nold\n# gato:modules:end\n";
    expect(
      replaceRegion(src, "f", "modules", "A=1\n# gato:services:end\nB=2"),
    ).toBe(
      "# gato:modules:start\nA=1\n# gato:services:end\nB=2\n# gato:modules:end\n",
    );
  });

  it("treść z CRLF → wynik wyłącznie z CRLF, także w liniach body", () => {
    const src = "A=1\r\n# gato:m:start\r\nold\r\n# gato:m:end\r\nB=2\r\n";
    expect(replaceRegion(src, "f", "m", "X=1\nY=2")).toBe(
      "A=1\r\n# gato:m:start\r\nX=1\r\nY=2\r\n# gato:m:end\r\nB=2\r\n",
    );
  });

  it("treść z CRLF i pusty body → region pusty z CRLF", () => {
    const src = "# gato:m:start\r\nold\r\n# gato:m:end\r\n";
    expect(replaceRegion(src, "f", "m", "")).toBe(
      "# gato:m:start\r\n# gato:m:end\r\n",
    );
  });

  it("treść z CRLF → w wyniku nie ma samotnego LF", () => {
    const src = "a\r\n// gato:m:start\r\n// gato:m:end\r\nb\r\n";
    expect(replaceRegion(src, "f", "m", "x\ny\nz")).not.toMatch(/(?<!\r)\n/);
  });

  it("body z CRLF w treści CRLF → ten sam wynik co body z LF", () => {
    const src = "A=1\r\n# gato:m:start\r\nold\r\n# gato:m:end\r\nB=2\r\n";
    expect(replaceRegion(src, "f", "m", "X=1\r\nY=2")).toBe(
      "A=1\r\n# gato:m:start\r\nX=1\r\nY=2\r\n# gato:m:end\r\nB=2\r\n",
    );
  });

  it("body z CRLF w treści LF → wynik wyłącznie z LF", () => {
    const src = "# gato:m:start\n# gato:m:end\n";
    expect(replaceRegion(src, "f", "m", "X=1\r\nY=2")).toBe(
      "# gato:m:start\nX=1\nY=2\n# gato:m:end\n",
    );
  });

  it("body z końcowym samotnym CR w treści CRLF → brak CR przed EOL", () => {
    const src = "# gato:m:start\r\n# gato:m:end\r\n";
    const result = replaceRegion(src, "f", "m", "a:\r\n  b: 1\r");
    expect(result).not.toContain("\r\r");
    expect(result).toBe("# gato:m:start\r\na:\r\n  b: 1\r\n# gato:m:end\r\n");
  });

  it("body z końcowym samotnym CR w treści LF → brak CR w wyniku", () => {
    const src = "# gato:m:start\n# gato:m:end\n";
    const result = replaceRegion(src, "f", "m", "a:\r\n  b: 1\r");
    expect(result).not.toContain("\r");
    expect(result).toBe("# gato:m:start\na:\n  b: 1\n# gato:m:end\n");
  });

  it("treść z mieszanymi końcami → region zastąpiony w całości, jednolity CRLF", () => {
    const src = "a\n# gato:m:start\r\nold\n# gato:m:end\n";
    const result = replaceRegion(src, "f", "m", "X=1");
    expect(result).not.toContain("old");
    expect(result).not.toMatch(/(?<!\r)\n/);
    expect(result).toBe("a\r\n# gato:m:start\r\nX=1\r\n# gato:m:end\r\n");
  });
  it("jeden start i dwa end → błąd uszkodzonego regionu", () => {
    const src =
      "# gato:modules:start\nold\n# gato:modules:end\n# gato:modules:end\n";
    expect(() => replaceRegion(src, "f", "modules", "x")).toThrow(
      "malformed region gato:modules",
    );
  });

  it("samotny CR w środku linii body zostaje w wyniku", () => {
    const src = "# gato:m:start\n# gato:m:end\n";
    expect(replaceRegion(src, "f", "m", "a\rb")).toBe(
      "# gato:m:start\na\rb\n# gato:m:end\n",
    );
  });
});
