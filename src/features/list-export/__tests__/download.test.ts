// @vitest-environment jsdom
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fileNameOf, saveFile } from "../download";

const SIGNS = [
  "a",
  "Z",
  "9",
  "-",
  ".",
  " ",
  "'",
  "%",
  "é",
  "Ł",
  "з",
  "漢",
  "𝒜",
];

describe("fileNameOf", () => {
  it.each([
    [
      "the full name before the one in Latin letters",
      "attachment; filename=\"export-2026-12-31.csv\"; filename*=UTF-8''%D0%B7-2026-12-31.csv",
      "з-2026-12-31.csv",
    ],
    [
      "a name in Latin letters",
      "attachment; filename=\"platnosci-2026-12-31.xlsx\"; filename*=UTF-8''platnosci-2026-12-31.xlsx",
      "platnosci-2026-12-31.xlsx",
    ],
    ["export without a header", null, "export"],
    ["export from a header without a name", "attachment", "export"],
    [
      "export from a cut encoding",
      "attachment; filename*=UTF-8''%D0%-2026-12-31.csv",
      "export",
    ],
    [
      "export from bytes that are not UTF-8",
      "attachment; filename*=UTF-8''%FF%FE.csv",
      "export",
    ],
  ])("gives %s", (_label, header, name) => {
    expect(fileNameOf(header)).toBe(name);
  });

  test.prop([
    fc.string({ unit: fc.constantFrom(...SIGNS), minLength: 1, maxLength: 30 }),
  ])("gives back every encoded name", (title) => {
    const name = `x${title}.csv`;

    expect(
      fileNameOf(
        `attachment; filename="export.csv"; filename*=UTF-8''${encodeURIComponent(name)}`,
      ),
    ).toBe(name);
  });

  test.prop([fc.string({ unit: "binary" })])(
    "gives some name for every broken header",
    (rest) => {
      expect(fileNameOf(`attachment; filename*=UTF-8''${rest}`)).not.toBe("");
    },
  );
});

describe("saveFile", () => {
  const steps: string[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    steps.length = 0;
    URL.createObjectURL = vi.fn(() => "blob:http://localhost/file-1");
    URL.revokeObjectURL = vi.fn((address: string) => {
      steps.push(`free ${address}`);
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
      function save(this: HTMLAnchorElement) {
        steps.push(`save ${this.href} as ${this.download}`);
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("saves the file under its name, then frees its address and leaves no link", () => {
    const file = new Blob(["Name\r\nAnna\r\n"]);

    saveFile(file, "з-2026-12-31.csv");
    vi.runAllTimers();

    expect(vi.mocked(URL.createObjectURL).mock.calls).toEqual([[file]]);
    expect(steps).toEqual([
      "save blob:http://localhost/file-1 as з-2026-12-31.csv",
      "free blob:http://localhost/file-1",
    ]);
    expect(document.querySelector("a")).toBeNull();
  });
});
