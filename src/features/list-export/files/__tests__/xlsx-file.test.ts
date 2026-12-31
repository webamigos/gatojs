import { fc, test } from "@fast-check/vitest";
import { strFromU8, unzipSync } from "fflate";
import {
  formatValue,
  isDateFormat,
  readXlsx,
  type Cell as ReadCell,
} from "hucre";
// @ts-expect-error jsdom ships no types and the project does not install them
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Cell } from "../export-cells";
import { xlsxFile } from "../xlsx-file";

const EMOJI = "😀";
const HALF_AT_START = "\uD83D";
const HALF_AT_END = "\uDE00";

function text(value: string): Cell {
  return { type: "text", value };
}

async function readSheet(file: Uint8Array, dates: "date" | "serial" = "date") {
  const book = await readXlsx(file, { readStyles: true, dates });

  expect(book.sheets).toHaveLength(1);
  return book.sheets[0]!;
}

async function readValue(cell: Cell) {
  const sheet = await readSheet(xlsxFile("List", ["H"], [[cell]]));

  return sheet.rows[1]?.[0];
}

async function readStyled(cell: Cell): Promise<ReadCell | undefined> {
  const sheet = await readSheet(xlsxFile("List", ["H"], [[cell]]));

  return sheet.cells?.get("1,0");
}

async function sheetName(name: string) {
  return (await readSheet(xlsxFile(name, ["H"], []))).name;
}

function partsOf(file: Uint8Array) {
  return Object.entries(unzipSync(file)).map(([path, bytes]) => ({
    path,
    xml: strFromU8(bytes),
  }));
}

function sheetXml(file: Uint8Array) {
  const sheets = partsOf(file).filter(({ path }) =>
    /^xl\/worksheets\/[^/]+\.xml$/.test(path),
  );

  expect(sheets).toHaveLength(1);
  return sheets[0]!.xml;
}

function xmlOf(file: Uint8Array, path: string): Document {
  const part = partsOf(file).find((candidate) => candidate.path === path);

  return new JSDOM(part?.xml ?? "", { contentType: "text/xml" }).window
    .document;
}

function expectEveryPartToBeXml(file: Uint8Array) {
  for (const { xml } of partsOf(file)) {
    expect(() => new JSDOM(xml, { contentType: "text/xml" })).not.toThrow();
  }
}

async function widthOfFirstColumn(headers: string[], rows: Cell[][]) {
  const sheet = await readSheet(xlsxFile("List", headers, rows));

  return sheet.columns?.[0]?.width;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the values in the XLSX file", () => {
  it("come back with their types", async () => {
    const sheet = await readSheet(
      xlsxFile(
        "Klienci",
        ["Nazwa", "Kwota", "Liczba", "Dzień", "Chwila", "Pusta"],
        [
          [
            text("Łódź"),
            { type: "amount", value: "12000.50" },
            { type: "number", value: "-5" },
            { type: "day", value: "2026-12-31" },
            { type: "moment", value: "2026-12-31T14:05:09" },
            null,
          ],
          [null, null, null, null, null, text("koniec")],
        ],
      ),
    );

    expect(sheet.name).toBe("Klienci");
    expect(sheet.rows).toEqual([
      ["Nazwa", "Kwota", "Liczba", "Dzień", "Chwila", "Pusta"],
      [
        "Łódź",
        12000.5,
        -5,
        new Date("2026-12-31T00:00:00.000Z"),
        new Date("2026-12-31T14:05:09.000Z"),
        null,
      ],
      [null, null, null, null, null, "koniec"],
    ]);
  });

  it("have the days as Excel counts them", async () => {
    const sheet = await readSheet(
      xlsxFile(
        "List",
        ["H"],
        [
          [{ type: "day", value: "2026-12-31" }],
          [{ type: "day", value: "1900-03-01" }],
          [{ type: "day", value: "2024-02-29" }],
          [{ type: "moment", value: "2026-12-31T12:00:00" }],
        ],
      ),
      "serial",
    );

    expect(sheet.rows).toEqual([["H"], [46387], [61], [45351], [46387.5]]);
  });

  it("are texts before 1900-03-01, where Excel counts other days", async () => {
    const sheet = await readSheet(
      xlsxFile(
        "List",
        ["H"],
        [
          [{ type: "day", value: "1900-02-28" }],
          [{ type: "moment", value: "1900-02-28T23:59:59" }],
          [{ type: "moment", value: "1899-12-31T10:20:30" }],
          [{ type: "moment", value: "1900-03-01T00:00:00" }],
        ],
      ),
      "serial",
    );

    expect(sheet.rows).toEqual([
      ["H"],
      ["1900-02-28"],
      ["1900-02-28 23:59"],
      ["1899-12-31 10:20"],
      [61],
    ]);
  });

  it("show a day without the time", async () => {
    const cell = await readStyled({ type: "day", value: "2026-12-31" });
    const format = cell?.style?.numFmt ?? "";

    expect(isDateFormat(format)).toBe(true);
    expect(formatValue(46387, format)).toBe("2026-12-31");
  });

  it("show a moment with the hour and the minute", async () => {
    const cell = await readStyled({
      type: "moment",
      value: "2026-12-31T14:05:09",
    });
    const format = cell?.style?.numFmt ?? "";

    expect(isDateFormat(format)).toBe(true);
    expect(formatValue(46387.5869097222, format)).toBe("2026-12-31 14:05");
  });

  it("show an amount with two places", async () => {
    const cell = await readStyled({ type: "amount", value: "12000.5" });

    expect(formatValue(12000.5, cell?.style?.numFmt ?? "")).toMatch(
      /^12,?000\.50$/,
    );
  });

  it("show a number as it is, without the places of an amount", async () => {
    const cell = await readStyled({ type: "number", value: "7" });
    const sheet = await readSheet(
      xlsxFile("List", ["H"], [[{ type: "number", value: "7" }]]),
    );

    expect(sheet.rows[1]).toEqual([7]);
    expect(["", "General"]).toContain(cell?.style?.numFmt ?? "");
  });

  it("are only the headers without rows", async () => {
    const sheet = await readSheet(xlsxFile("List", ["Nazwa", "Kwota"], []));

    expect(sheet.rows).toEqual([["Nazwa", "Kwota"]]);
  });

  it("stay in their columns after the column Z", async () => {
    const headers = Array.from({ length: 28 }, () => "H");
    const row: Cell[] = Array.from({ length: 28 }, () => null);
    row[25] = text("Z");
    row[26] = text("AA");
    row[27] = text("AB");

    const sheet = await readSheet(xlsxFile("List", headers, [row]));

    expect(sheet.rows[1]?.slice(24)).toEqual([null, "Z", "AA", "AB"]);
  });
});

describe("a text in XLSX", () => {
  it.each(["=1+1", "+48 600", "-5", "@SUM(A1)", "＝1", "007", "12.5", "TRUE"])(
    "%s stays a text without an apostrophe",
    async (value) => {
      const file = xlsxFile("List", [value], [[text(value)]]);

      expect((await readSheet(file)).rows).toEqual([[value], [value]]);
      expect(sheetXml(file)).not.toMatch(/<(?:\w+:)?f[\s/>]/);
    },
  );

  it.each([
    "<b>",
    "a & b",
    "&amp;",
    'say "hi"',
    "it's",
    "]]>",
    `a${EMOJI}b`,
    "  spaces  ",
    " ",
    "a\nb",
    "a\r\nb",
    "a\tb",
    "\n a",
    "_x0041_",
  ])("%j comes back the same, also as a header", async (value) => {
    const file = xlsxFile("List", [value], [[text(value)]]);

    expect((await readSheet(file)).rows).toEqual([[value], [value]]);
    expectEveryPartToBeXml(file);
  });

  test.prop(
    [
      fc.string({
        unit: fc.oneof(
          fc.string({ unit: "grapheme", minLength: 1, maxLength: 1 }),
          fc.constantFrom("<", "&", ">", '"', " ", "\n", "\r", "\t", "]]>"),
          fc.constantFrom("=", "+", "_x0041_", "_x005F_", "_", "&#10;"),
        ),
        minLength: 1,
        maxLength: 30,
      }),
    ],
    { numRuns: 100 },
  )("comes back the same", async (value) => {
    expect(await readValue(text(value))).toBe(value);
  });
});

describe("a character that XML does not allow", () => {
  it.each([
    ["U+0000", "\u0000"],
    ["U+0008", "\u0008"],
    ["U+000B", "\u000B"],
    ["U+000C", "\u000C"],
    ["U+000E", "\u000E"],
    ["U+001F", "\u001F"],
    ["U+FFFE", "\uFFFE"],
    ["U+FFFF", "\uFFFF"],
    ["the first half of an emoji", HALF_AT_START],
    ["the second half of an emoji", HALF_AT_END],
    ["two halves in the wrong order", `${HALF_AT_END}${HALF_AT_START}`],
  ])("such as %s is left out, and the file opens", async (_name, sign) => {
    const file = xlsxFile(
      `Li${sign}st`,
      [`he${sign}ad`],
      [[text(`a${sign}${EMOJI}${sign}b${sign}`)]],
    );

    expectEveryPartToBeXml(file);
    const sheet = await readSheet(file);
    expect(sheet.name).toBe("List");
    expect(sheet.rows).toEqual([["head"], [`a${EMOJI}b`]]);
  });

  test.prop([fc.string({ unit: "binary" })], { numRuns: 50 })(
    "never breaks the file",
    (value) => {
      expectEveryPartToBeXml(xlsxFile(value, [value], [[text(value)]]));
    },
  );
});

describe("the limits of Excel", () => {
  it("keep a text of 32 767 characters", async () => {
    const value = "a".repeat(32_766) + "z";

    expect((await readValue(text(value))) === value).toBe(true);
  });

  it("cut a longer text to 32 767 characters", async () => {
    const value = await readValue(text("a".repeat(32_766) + "zbb"));

    expect(value).toHaveLength(32_767);
    expect(String(value).endsWith("az")).toBe(true);
  });

  it("do not count the characters that are left out", async () => {
    const value = await readValue(text("\u0000" + "a".repeat(32_766) + "z"));

    expect(value).toHaveLength(32_767);
    expect(String(value).endsWith("az")).toBe(true);
  });

  it("cut a longer header to 32 767 characters", async () => {
    const sheet = await readSheet(xlsxFile("List", ["a".repeat(40_000)], []));

    expect(sheet.rows[0]?.[0]).toHaveLength(32_767);
  });

  it("do not leave half of an emoji at the end", async () => {
    const file = xlsxFile("List", ["H"], [[text("a".repeat(32_766) + EMOJI)]]);
    const value = (await readSheet(file)).rows[1]?.[0];

    expect(value).toHaveLength(32_766);
    expect(String(value).endsWith("aa")).toBe(true);
    expectEveryPartToBeXml(file);
  });

  it("keep a whole emoji that ends at the limit", async () => {
    const value = await readValue(text("a".repeat(32_765) + EMOJI + "b"));

    expect(value).toHaveLength(32_767);
    expect(String(value).endsWith(EMOJI)).toBe(true);
  });

  it.each([
    ["number", "1234567890123456"],
    ["number", "-1234567890123456"],
    ["number", "1234567890.123456"],
    ["amount", "12345678901234.56"],
    ["number", "1000000000000000"],
    ["amount", "1000000000000000.00"],
  ] as const)("keep the %s %s as a text", async (type, value) => {
    expect(await readValue({ type, value })).toBe(value);
  });

  it.each([
    ["number", "123456789012345", 123456789012345],
    ["number", "-123456789012345", -123456789012345],
    ["number", "1234567890.12345", 1234567890.12345],
    ["amount", "1234567890123.45", 1234567890123.45],
    ["amount", "12345678901234.50", 12345678901234.5],
    ["number", "0.123456789012345", 0.123456789012345],
    ["number", "-0.00123456789012345", -0.00123456789012345],
    ["number", "100000000000000", 100000000000000],
  ] as const)(
    "let the %s %s with 15 digits be a number",
    async (type, value, number) => {
      expect(await readValue({ type, value })).toBe(number);
    },
  );
});

describe("the look of the sheet", () => {
  it("has a first line that stays in place", async () => {
    const file = xlsxFile("List", ["A", "B"], [[text("x"), text("y")]]);

    expect((await readSheet(file)).freezePane?.rows).toBe(1);
    expect((await readSheet(file)).freezePane?.columns ?? 0).toBe(0);
    expect(sheetXml(file)).toMatch(/<pane\b[^>]*\bstate="frozen"/);
  });

  it("has bold headers and rows that are not bold", async () => {
    const sheet = await readSheet(
      xlsxFile(
        "List",
        ["A", "B"],
        [[text("x"), { type: "day", value: "2026-12-31" }]],
      ),
    );

    expect(sheet.cells?.get("0,0")?.style?.font?.bold).toBe(true);
    expect(sheet.cells?.get("0,1")?.style?.font?.bold).toBe(true);
    expect(sheet.cells?.get("1,0")?.style?.font?.bold ?? false).toBe(false);
    expect(sheet.cells?.get("1,1")?.style?.font?.bold ?? false).toBe(false);
  });

  it("has a column of at least 10 characters", async () => {
    expect(await widthOfFirstColumn(["A"], [[text("x")]])).toBe(10);
  });

  it("has a column of at most 60 characters", async () => {
    expect(await widthOfFirstColumn(["A"], [[text("x".repeat(200))]])).toBe(60);
  });

  it("has a column as wide as its longest text", async () => {
    const width = await widthOfFirstColumn(
      ["A"],
      [[text("x")], [text("x".repeat(30))], [text("xx")]],
    );

    expect(width).toBeGreaterThanOrEqual(30);
    expect(width).toBeLessThanOrEqual(33);
  });

  it("has a column as wide as its header when the header is longer", async () => {
    const width = await widthOfFirstColumn(["x".repeat(30)], [[text("x")]]);

    expect(width).toBeGreaterThanOrEqual(30);
    expect(width).toBeLessThanOrEqual(33);
  });

  it("has its own width in every column", async () => {
    const sheet = await readSheet(
      xlsxFile("List", ["A", "B"], [[text("x".repeat(200)), text("y")]]),
    );

    expect(sheet.columns?.map(({ width }) => width)).toEqual([60, 10]);
  });

  it("counts the text in the row 100, but not in the row 101", async () => {
    const short = Array.from({ length: 99 }, () => [text("x")]);
    const long = [text("x".repeat(200))];

    expect(await widthOfFirstColumn(["A"], [...short, long])).toBe(60);
    expect(await widthOfFirstColumn(["A"], [...short, [null], long])).toBe(10);
  });
});

describe("the name of the sheet", () => {
  it.each([
    ["Klienci", "Klienci"],
    ["a[b]c:d*e?f/g\\h", "abcdefgh"],
    ['A & "B" <C>', 'A & "B" <C>'],
    ["1234567890123456789012345678901", "1234567890123456789012345678901"],
    ["12345678901234567890123456789012", "1234567890123456789012345678901"],
    ["[[[1234567890123456789012345678901", "1234567890123456789012345678901"],
    [
      `123456789012345678901234567890${EMOJI}`,
      "123456789012345678901234567890",
    ],
    ["[]:*?/\\", "List"],
    ["", "List"],
    ["'Klienci'", "Klienci"],
    ["Klient's", "Klient's"],
    [" a ", "a"],
    ["' a '", "a"],
    ["['Klienci']", "Klienci"],
    ["   ", "List"],
    ["'", "List"],
    ["a\tb\nc", "abc"],
    ["a\r\nb", "ab"],
    ["123456789012345678901234567890 x", "123456789012345678901234567890"],
    ["123456789012345678901234567890'x", "123456789012345678901234567890"],
  ])("%j is %j", async (name, result) => {
    expect(await sheetName(name)).toBe(result);
  });
});

describe("the whole XLSX file", () => {
  it("has nothing between the cells, the rows and the columns", () => {
    const xml = sheetXml(
      xlsxFile(
        "List",
        ["A", "B"],
        [
          [{ type: "number", value: "1" }, null],
          [
            { type: "number", value: "2" },
            { type: "number", value: "3" },
          ],
        ],
      ),
    );

    expect(xml.slice(xml.indexOf("<cols>"))).toBe(
      [
        '<cols><col min="1" max="1" width="10" customWidth="1"/>',
        '<col min="2" max="2" width="10" customWidth="1"/></cols>',
        '<sheetData><row r="1">',
        '<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">A</t></is></c>',
        '<c r="B1" s="1" t="inlineStr"><is><t xml:space="preserve">B</t></is></c></row>',
        '<row r="2"><c r="A2" s="0"><v>1</v></c></row>',
        '<row r="3"><c r="A3" s="0"><v>2</v></c><c r="B3" s="0"><v>3</v></c></row>',
        "</sheetData></worksheet>",
      ].join(""),
    );
  });

  it("has the parts that Excel needs", () => {
    const paths = partsOf(xlsxFile("List", ["A"], [[text("x")]])).map(
      ({ path }) => path,
    );

    expect(paths).toEqual(
      expect.arrayContaining([
        "[Content_Types].xml",
        "_rels/.rels",
        "xl/workbook.xml",
        "xl/_rels/workbook.xml.rels",
        "xl/styles.xml",
      ]),
    );
  });

  it("names the place of every cell", () => {
    const xml = sheetXml(
      xlsxFile(
        "List",
        ["A", "B"],
        [[text("x"), { type: "number", value: "7" }]],
      ),
    );
    const places = [...xml.matchAll(/<c\b[^>]*?\br="([^"]*)"/g)].map(
      ([, place]) => place,
    );

    expect(places).toEqual(["A1", "B1", "A2", "B2"]);
  });

  it("starts every part with the XML declaration", () => {
    const parts = partsOf(xlsxFile("List", ["A"], [[text("x")]]));

    expect(parts).toHaveLength(6);
    for (const { xml } of parts) {
      expect(
        xml.startsWith(
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        ),
      ).toBe(true);
    }
  });

  it.each([
    [
      "xl/worksheets/sheet1.xml",
      "worksheet",
      "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    ],
    [
      "xl/workbook.xml",
      "workbook",
      "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    ],
    [
      "xl/styles.xml",
      "styleSheet",
      "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    ],
    [
      "[Content_Types].xml",
      "Types",
      "http://schemas.openxmlformats.org/package/2006/content-types",
    ],
    [
      "_rels/.rels",
      "Relationships",
      "http://schemas.openxmlformats.org/package/2006/relationships",
    ],
    [
      "xl/_rels/workbook.xml.rels",
      "Relationships",
      "http://schemas.openxmlformats.org/package/2006/relationships",
    ],
  ])("has in %s the root %s of the namespace %s", (path, name, namespace) => {
    const root = xmlOf(xlsxFile("List", ["A"], []), path).documentElement;

    expect(root.localName).toBe(name);
    expect(root.namespaceURI).toBe(namespace);
  });

  it("names the types of its parts", () => {
    const types = xmlOf(xlsxFile("List", ["A"], []), "[Content_Types].xml");
    const overrides = [...types.getElementsByTagName("Override")].map(
      (part) => [
        part.getAttribute("PartName"),
        part.getAttribute("ContentType"),
      ],
    );

    expect(overrides).toEqual(
      expect.arrayContaining([
        [
          "/xl/workbook.xml",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
        ],
        [
          "/xl/worksheets/sheet1.xml",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml",
        ],
        [
          "/xl/styles.xml",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml",
        ],
      ]),
    );
  });

  it("has the same bytes for the same rows on another day", () => {
    const rows: Cell[][] = [
      [text("Łódź"), { type: "day", value: "2026-12-31" }],
    ];

    vi.useFakeTimers({ now: new Date("2026-12-31T10:00:00.000Z") });
    const first = xlsxFile("List", ["A", "B"], rows);
    vi.setSystemTime(new Date("2028-05-17T21:30:10.000Z"));
    const second = xlsxFile("List", ["A", "B"], rows);

    expect(second).toEqual(first);
  });

  it("with 10 000 rows of 10 columns is ready in 2 seconds", async () => {
    const rows = Array.from({ length: 10_000 }, (_, index): Cell[] => [
      text(`Klient ${index}`),
      text("ul. Piotrkowska 1, Łódź"),
      { type: "amount", value: "12000.50" },
      { type: "number", value: "7" },
      { type: "day", value: "2026-12-31" },
      { type: "moment", value: "2026-12-31T14:05:09" },
      null,
      text("a & b"),
      text("Tak"),
      text("+48 600"),
    ]);
    const headers = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

    const start = performance.now();
    const file = xlsxFile("List", headers, rows);
    const duration = performance.now() - start;

    expect(duration).toBeLessThan(2_000);
    const sheet = await readSheet(file);
    expect(sheet.rows).toHaveLength(10_001);
    expect(sheet.rows[10_000]?.[0]).toBe("Klient 9999");
  });
});
