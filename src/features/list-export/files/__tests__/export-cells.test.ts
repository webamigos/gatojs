import { describe, expect, it } from "vitest";
import {
  ListExportError,
  type ExportColumn,
  type ExportTexts,
} from "@/shared/lib/list/list-export";
import { exportCells, type Cell, type CellTexts } from "../export-cells";

function textsOf(
  locale: string,
  messages: Record<string, string>,
): ExportTexts {
  return {
    locale,
    text: (key, values = {}) =>
      (messages[key] ?? `no text ${key}`).replace("{role}", values.role ?? ""),
  };
}

const POLISH: CellTexts = {
  timezone: "Europe/Warsaw",
  yes: "Tak",
  no: "Nie",
  texts: textsOf("pl", {
    "audit-logs.action-member-invited": "Zaproszenie członka",
    "organizations.role-unknown": "{role} (usunięta rola)",
  }),
};
const ENGLISH: CellTexts = {
  timezone: "UTC",
  yes: "Yes",
  no: "No",
  texts: textsOf("en", {
    "audit-logs.action-member-invited": "Member invited",
    "organizations.role-unknown": "{role} (removed role)",
  }),
};

function cellOf(
  column: ExportColumn<null>,
  texts: CellTexts = POLISH,
): Cell | undefined {
  return exportCells([null], [column], texts)[0]?.[0];
}

function momentIn(timezone: string, moment: string) {
  return cellOf(
    { key: "at", type: "moment", value: () => new Date(moment) },
    { ...POLISH, timezone },
  );
}

describe("a moment", () => {
  it.each([
    ["Europe/Warsaw", "2026-12-31T23:30:00.000Z", "2027-01-01T00:30:00"],
    ["Europe/Warsaw", "2026-07-01T12:05:09.000Z", "2026-07-01T14:05:09"],
    ["America/New_York", "2027-01-01T03:04:05.000Z", "2026-12-31T22:04:05"],
    ["Asia/Kolkata", "2026-01-02T00:00:00.000Z", "2026-01-02T05:30:00"],
    ["UTC", "2026-12-31T14:05:09.000Z", "2026-12-31T14:05:09"],
  ])("in %s of %s is the local time %s", (timezone, moment, local) => {
    expect(momentIn(timezone, moment)).toEqual({
      type: "moment",
      value: local,
    });
  });

  it("at midnight has the hour 00, not 24", () => {
    expect(momentIn("UTC", "2026-12-31T00:00:00.000Z")).toEqual({
      type: "moment",
      value: "2026-12-31T00:00:00",
    });
  });

  it("does not round a part of a second up", () => {
    expect(momentIn("UTC", "2026-12-31T23:59:59.999Z")).toEqual({
      type: "moment",
      value: "2026-12-31T23:59:59",
    });
  });
});

describe("yes and no", () => {
  it.each([
    [true, "Tak"],
    [false, "Nie"],
  ])("%s is the text %s", (value, text) => {
    expect(cellOf({ key: "paid", type: "yes-no", value: () => value })).toEqual(
      { type: "text", value: text },
    );
  });

  it("come from the given texts", () => {
    expect(
      cellOf({ key: "paid", type: "yes-no", value: () => true }, ENGLISH),
    ).toEqual({ type: "text", value: "Yes" });
    expect(
      cellOf({ key: "paid", type: "yes-no", value: () => false }, ENGLISH),
    ).toEqual({ type: "text", value: "No" });
  });
});

describe("a text and a day", () => {
  it.each(["Łódź", "=1+1", "  two spaces  ", "007"])(
    "a text %j is not changed",
    (value) => {
      expect(cellOf({ key: "name", type: "text", value: () => value })).toEqual(
        { type: "text", value },
      );
    },
  );

  it("a day does not move with the timezone", () => {
    expect(
      cellOf(
        { key: "due", type: "day", value: () => "2026-12-31" },
        { ...POLISH, timezone: "America/New_York" },
      ),
    ).toEqual({ type: "day", value: "2026-12-31" });
  });
});

describe("a text that depends on the language", () => {
  const action: ExportColumn<{ kind: string }> = {
    key: "action",
    type: "text",
    value: (row, { text }) => text(`audit-logs.action-${row.kind}`),
  };

  it.each([
    ["pl", POLISH, "Zaproszenie członka"],
    ["en", ENGLISH, "Member invited"],
  ])("is in %s for the texts of this language", (_locale, texts, value) => {
    expect(exportCells([{ kind: "member-invited" }], [action], texts)).toEqual([
      [{ type: "text", value }],
    ]);
  });

  it("gets the values of a text and the language", () => {
    expect(
      cellOf(
        {
          key: "role",
          type: "text",
          value: (_row, { locale, text }) =>
            `${locale}: ${text("organizations.role-unknown", { role: "treasurer" })}`,
        },
        ENGLISH,
      ),
    ).toEqual({ type: "text", value: "en: treasurer (removed role)" });
  });

  it("is an empty cell when the column gives nothing", () => {
    expect(
      cellOf({ key: "channel", type: "text", value: (_row, _texts) => null }),
    ).toBeNull();
  });

  it("stands next to a column that reads only the row", () => {
    expect(
      exportCells(
        [{ kind: "member-invited" }],
        [action, { key: "code", type: "text", value: (row) => row.kind }],
        POLISH,
      ),
    ).toEqual([
      [
        { type: "text", value: "Zaproszenie członka" },
        { type: "text", value: "member-invited" },
      ],
    ]);
  });
});

describe("a number", () => {
  it.each([
    [1234567.125, "1234567.125"],
    [-5, "-5"],
    [0, "0"],
    [-0, "0"],
    [0.1, "0.1"],
    [1.005, "1.005"],
    ["12.5", "12.5"],
    ["1234567890123456789", "1234567890123456789"],
  ])("%j is a number cell", (value, text) => {
    expect(
      cellOf({ key: "count", type: "number", value: () => value }),
    ).toEqual({ type: "number", value: text });
  });

  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    "NaN",
    "Infinity",
    "abc",
    "=1+1",
    "0x10",
    "1e3",
    "",
    " 5",
  ])("%j is refused", (value) => {
    expect(() =>
      cellOf({ key: "count", type: "number", value: () => value }),
    ).toThrow(ListExportError);
  });
});

describe("an amount", () => {
  it.each(["12000.50", "5000", "5000.5", "1.234", "-12.50", "0"])(
    "%s is not changed",
    (value) => {
      expect(
        cellOf({ key: "total", type: "amount", value: () => value }),
      ).toEqual({ type: "amount", value });
    },
  );

  it.each([
    "12,5",
    "abc",
    "NaN",
    "Infinity",
    "1 000.00",
    "12.50 zł",
    "1.2.3",
    "=1+1",
    "12.50\n",
    "",
  ])("%j is refused", (value) => {
    expect(() =>
      cellOf({ key: "total", type: "amount", value: () => value }),
    ).toThrow(ListExportError);
  });
});

describe("a number with an exponent", () => {
  it.each([
    [1e21, "1000000000000000000000"],
    [-1e21, "-1000000000000000000000"],
    [1e-7, "0.0000001"],
  ])("%d is written with all its digits", (value, digits) => {
    expect(
      cellOf({ key: "count", type: "number", value: () => value }),
    ).toEqual({ type: "number", value: digits });
  });
});

describe("a day that is not a real YYYY-MM-DD", () => {
  it.each([
    "2026-02-30",
    "2026-13-01",
    "31.12.2026",
    "2026-12-31\n",
    "2026-12-31T00:00:00",
    "2026-1-2",
    "",
  ])("%j is refused", (value) => {
    expect(() =>
      cellOf({ key: "due", type: "day", value: () => value }),
    ).toThrow(ListExportError);
  });
});

describe("a day with a typing mistake in the year", () => {
  it("does not stop the export", () => {
    expect(
      cellOf({ key: "due", type: "day", value: () => "0026-05-01" }),
    ).toEqual({ type: "day", value: "0026-05-01" });
  });
});

describe("the range of moments", () => {
  it.each([
    ["9999-12-31T12:00:00.000Z", "9999-12-31T12:00:00"],
    ["0001-01-01T00:00:00.000Z", "0001-01-01T00:00:00"],
  ])("has %s", (moment, local) => {
    expect(momentIn("UTC", moment)).toEqual({ type: "moment", value: local });
  });

  it.each([
    ["the year 10000", "UTC", new Date(Date.UTC(10000, 0, 1))],
    [
      "the year 10000 in the timezone",
      "Europe/Warsaw",
      new Date("9999-12-31T23:30:00.000Z"),
    ],
    ["the year 0", "UTC", new Date("0000-12-31T23:59:59.000Z")],
    ["a year before 0", "UTC", new Date("-000044-03-15T12:00:00.000Z")],
  ])("does not have %s", (_name, timezone, moment) => {
    expect(() =>
      cellOf(
        { key: "at", type: "moment", value: () => moment },
        { ...POLISH, timezone },
      ),
    ).toThrow(ListExportError);
  });
});

describe("a refusal", () => {
  it.each<ExportColumn<null>>([
    { key: "zq-moment", type: "moment", value: () => new Date(Number.NaN) },
    {
      key: "zq-late",
      type: "moment",
      value: () => new Date(Date.UTC(10000, 0, 1)),
    },
    { key: "zq-number", type: "number", value: () => Number.NaN },
    { key: "zq-text", type: "number", value: () => "abc" },
    { key: "zq-amount", type: "amount", value: () => "12,5" },
    { key: "zq-day", type: "day", value: () => "2026-02-30" },
  ])("names the column $key", (column) => {
    expect(() => cellOf(column)).toThrow(ListExportError);
    expect(() => cellOf(column)).toThrow(column.key);
  });
});

describe("an empty value", () => {
  it.each<ExportColumn<null>>([
    { key: "a", type: "text", value: () => null },
    { key: "a", type: "number", value: () => null },
    { key: "a", type: "amount", value: () => null },
    { key: "a", type: "day", value: () => null },
    { key: "a", type: "moment", value: () => null },
    { key: "a", type: "yes-no", value: () => null },
  ])("of the type $type is an empty cell", (column) => {
    expect(cellOf(column)).toBeNull();
  });
});

describe("the cells of a list", () => {
  it("have the order of the rows and of the columns", () => {
    const rows = [
      { name: "Beata", age: 41 },
      { name: "Adam", age: 7 },
    ];

    expect(
      exportCells(
        rows,
        [
          { key: "name", type: "text", value: (row) => row.name },
          { key: "age", type: "number", value: (row) => row.age },
        ],
        POLISH,
      ),
    ).toEqual([
      [
        { type: "text", value: "Beata" },
        { type: "number", value: "41" },
      ],
      [
        { type: "text", value: "Adam" },
        { type: "number", value: "7" },
      ],
    ]);
  });

  it("are none without rows", () => {
    expect(
      exportCells([], [{ key: "a", type: "text", value: () => "x" }], POLISH),
    ).toEqual([]);
  });
});
