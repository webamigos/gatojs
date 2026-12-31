import { fc, test } from "@fast-check/vitest";
import { parseCsv } from "hucre";
import { describe, expect, it } from "vitest";
import { csvFile } from "../csv-file";
import type { Cell } from "../export-cells";

const MARK = "\uFEFF";

function text(value: string): Cell {
  return { type: "text", value };
}

function decoded(file: Uint8Array) {
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(file);
}

function csv(
  headers: readonly string[],
  rows: readonly Cell[][],
  locale: string,
) {
  return decoded(csvFile(headers, rows, locale));
}

function lineOf(cell: Cell, locale: string) {
  const file = csv(["H"], [[cell]], locale);

  expect(file.startsWith(`${MARK}H\r\n`)).toBe(true);
  expect(file.endsWith("\r\n")).toBe(true);
  return file.slice(4, -2);
}

describe("the CSV file", () => {
  it("starts with the mark of UTF-8", () => {
    expect([...csvFile(["A"], [], "pl")]).toEqual([
      0xef, 0xbb, 0xbf, 0x41, 0x0d, 0x0a,
    ]);
  });

  it.each([
    ["pl", "Nazwa;Kwota\r\nŁódź;12000,50\r\n"],
    ["de", "Nazwa;Kwota\r\nŁódź;12000,50\r\n"],
    ["pt-BR", "Nazwa;Kwota\r\nŁódź;12000,50\r\n"],
    ["en", "Nazwa,Kwota\r\nŁódź,12000.50\r\n"],
    ["en-GB", "Nazwa,Kwota\r\nŁódź,12000.50\r\n"],
    ["es-MX", "Nazwa,Kwota\r\nŁódź,12000.50\r\n"],
  ])("in %s has the separator and the decimal sign", (locale, content) => {
    expect(
      csv(
        ["Nazwa", "Kwota"],
        [[text("Łódź"), { type: "amount", value: "12000.50" }]],
        locale,
      ),
    ).toBe(`${MARK}${content}`);
  });

  it("without rows has only the headers", () => {
    expect(csv(["Nazwa", "Kwota"], [], "pl")).toBe(`${MARK}Nazwa;Kwota\r\n`);
  });

  it("has nothing between the separators for an empty cell", () => {
    expect(
      csv(
        ["A", "B", "C"],
        [
          [text("x"), null, text("z")],
          [null, null, null],
        ],
        "pl",
      ),
    ).toBe(`${MARK}A;B;C\r\nx;;z\r\n;;\r\n`);
  });

  it("has the same bytes for the same rows", () => {
    const rows: Cell[][] = [
      [text("Łódź"), { type: "moment", value: "2026-12-31T14:05:09" }],
    ];

    expect(csvFile(["A", "B"], rows, "pl")).toEqual(
      csvFile(["A", "B"], rows, "pl"),
    );
  });
});

describe("numbers and amounts in CSV", () => {
  it.each([
    ["5000", "pl", "5000,00"],
    ["5000.5", "pl", "5000,50"],
    ["12000.50", "pl", "12000,50"],
    ["1.234", "pl", "1,234"],
    ["-12.5", "pl", "-12,50"],
    ["0", "pl", "0,00"],
    ["5000", "en", "5000.00"],
    ["5000.5", "en", "5000.50"],
    ["1.234", "en", "1.234"],
    ["12345678901234567890.12", "pl", "12345678901234567890,12"],
  ])("an amount %s in %s is %s", (value, locale, content) => {
    expect(lineOf({ type: "amount", value }, locale)).toBe(content);
  });

  it.each([
    ["1234567.125", "pl", "1234567,125"],
    ["1234567.125", "en", "1234567.125"],
    ["-5", "pl", "-5"],
    ["-5", "en", "-5"],
    ["7", "pl", "7"],
  ])("a number %s in %s is %s", (value, locale, content) => {
    expect(lineOf({ type: "number", value }, locale)).toBe(content);
  });
});

describe("days and moments in CSV", () => {
  it.each(["pl", "en", "de", "pt-BR"])("are the same in %s", (locale) => {
    expect(lineOf({ type: "day", value: "2026-12-31" }, locale)).toBe(
      "2026-12-31",
    );
    expect(
      lineOf({ type: "moment", value: "2026-12-31T14:05:09" }, locale),
    ).toBe("2026-12-31 14:05");
  });
});

describe("quotes in CSV", () => {
  it.each([
    ["a;b", "pl", '"a;b"'],
    ["a,b", "pl", "a,b"],
    ["a,b", "en", '"a,b"'],
    ["a;b", "en", "a;b"],
    ['say "hi"', "pl", '"say ""hi"""'],
    ["a\nb", "pl", '"a\nb"'],
    ["a\r\nb", "pl", '"a\r\nb"'],
    ["a\rb", "pl", '"a\rb"'],
  ])("a text %j in %s is %j", (value, locale, content) => {
    expect(lineOf(text(value), locale)).toBe(content);
  });

  it("are also around a header", () => {
    expect(csv(["a;b", 'the "c"'], [], "pl")).toBe(
      `${MARK}"a;b";"the ""c"""\r\n`,
    );
  });

  test.prop([
    fc.array(
      fc.string({
        unit: fc.constantFrom("a", "ł", '"', ";", ",", "\r", "\n", " ", "😀"),
      }),
      { minLength: 2, maxLength: 5 },
    ),
    fc.constantFrom(
      { locale: "pl", delimiter: ";" },
      {
        locale: "en",
        delimiter: ",",
      },
    ),
  ])("let a reader get every text back", (values, { locale, delimiter }) => {
    const texts = values.map((value) => `x${value}`);

    expect(
      parseCsv(csv(texts, [texts.map(text)], locale), { delimiter }),
    ).toEqual([texts, texts]);
  });
});

describe("a text that a spreadsheet could run as a formula", () => {
  it.each([
    ["=1+1", "'=1+1"],
    ["+48 600", "'+48 600"],
    ["-5", "'-5"],
    ["@SUM(A1)", "'@SUM(A1)"],
    ["\tx", "'\tx"],
    ["\rx", '"\'\rx"'],
    ["\nx", '"\'\nx"'],
    ["=", "'="],
    [" =1+1", "' =1+1"],
    ["   +1", "'   +1"],
    ["  -1", "'  -1"],
    ["  @x", "'  @x"],
    ["  \tx", "'  \tx"],
    ["＝1", "'＝1"],
    ["＋1", "'＋1"],
    ["－1", "'－1"],
    ["＠x", "'＠x"],
    [" ＝1", "' ＝1"],
    ["\u00A0=1", "'\u00A0=1"],
    ["=1;2", '"\'=1;2"'],
    ['="a"', '"\'=""a"""'],
  ])("%j is written as %j", (value, content) => {
    expect(lineOf(text(value), "pl")).toBe(content);
  });

  it.each(["1=1", "a+b", "a-b", "a@example.com", " a", "'=1", "a\tb"])(
    "is not %j, which stays the same",
    (value) => {
      expect(lineOf(text(value), "pl")).toBe(value);
    },
  );

  it("may be a header too", () => {
    expect(csv(["=1+1", "＋x", "ok"], [], "pl")).toBe(
      `${MARK}'=1+1;'＋x;ok\r\n`,
    );
  });

  test.prop([
    fc.stringMatching(/^ {0,3}$/),
    fc.constantFrom(
      "=",
      "+",
      "-",
      "@",
      "\t",
      "\r",
      "\n",
      "＝",
      "＋",
      "－",
      "＠",
    ),
    fc.string({ unit: "binary" }),
    fc.constantFrom("pl", "en"),
  ])("never starts a field", (spaces, sign, rest, locale) => {
    expect(lineOf(text(`${spaces}${sign}${rest}`), locale)).toMatch(/^"?'/);
  });

  test.prop([
    fc.string({
      unit: fc.constantFrom(
        "=",
        "+",
        "-",
        "@",
        "\t",
        "\r",
        "\n",
        " ",
        '"',
        "a",
        ";",
      ),
    }),
    fc.constantFrom("pl", "en"),
  ])("does not start a field of any text", (value, locale) => {
    expect(lineOf(text(value), locale)).not.toMatch(/^"? *[=+\-@\t\r\n]/);
  });
});
