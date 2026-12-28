// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { checkImportRows } from "../check-import-rows";
import { defineImport, defineImportStep } from "../define-import";

const EMAIL = "anna.secret@example.com";

function step(name: string, row: z.ZodType) {
  return defineImportStep({ name, row, write: async () => "created" });
}

function phonesProblemAt(phones: z.ZodType, path: (string | number)[]) {
  return z.object({ phones }).superRefine((_row, issues) => {
    issues.addIssue({ code: "custom", path, message: "no" });
  });
}

async function problemsOf(row: z.ZodType, rows: readonly unknown[]) {
  const definition = defineImport({
    key: "old-app",
    steps: [step("people", row)],
  });
  const { problems } = await checkImportRows(definition, { people: rows });
  return problems;
}

describe("the field of a problem", () => {
  const phones = z.object({ phones: z.record(z.string(), z.string()) });
  const address = z.object({ city: z.string() });
  const lines = z.array(z.object({ amount: z.number() }));
  const transformed = z
    .object({ address, phones: z.record(z.string(), z.string()) })
    .transform((row) => ({ city: row.address.city }));

  it.each<[string, z.ZodType, unknown, string]>([
    ["a field", z.object({ name: z.string() }), { name: 1 }, "name"],
    [
      "a field of a nested object",
      z.object({ address }),
      { address: { city: 1 } },
      "address.city",
    ],
    [
      "a field of an optional object",
      z.object({ address: address.optional() }),
      { address: { city: 1 } },
      "address.city",
    ],
    [
      "a field of an object that may be null",
      z.object({ address: address.nullable() }),
      { address: { city: 1 } },
      "address.city",
    ],
    [
      "a field of an object with a default",
      z.object({ address: address.default({ city: "Berlin" }) }),
      { address: { city: 1 } },
      "address.city",
    ],
    [
      "a field under several wrappers",
      z.object({
        address: address.nullable().optional().default({ city: "Berlin" }),
      }),
      { address: { city: 1 } },
      "address.city",
    ],
    [
      "a field in a list",
      z.object({ lines }),
      { lines: [{ amount: "many" }] },
      "lines.0.amount",
    ],
    [
      "a field in an optional list",
      z.object({ lines: lines.optional() }),
      { lines: [{ amount: 1 }, { amount: "many" }] },
      "lines.1.amount",
    ],
    ["a key of a record", phones, { phones: { [EMAIL]: 1 } }, "phones.*"],
    [
      "a key of a record that looks like an index",
      phones,
      { phones: { "48600700800": 1 } },
      "phones.*",
    ],
    [
      "a key of a record that the schema of the keys refuses",
      z.object({ phones: z.record(z.string().max(3), z.string()) }),
      { phones: { [EMAIL]: "1" } },
      "phones.*",
    ],
    [
      "a key of an optional record",
      z.object({ phones: z.record(z.string(), z.string()).optional() }),
      { phones: { [EMAIL]: 1 } },
      "phones.*",
    ],
    [
      "a declared name below a key of a record",
      z.object({ contacts: z.record(z.string(), address) }),
      { contacts: { [EMAIL]: { city: 1 } } },
      "contacts.*",
    ],
    [
      "a key of a record in a list",
      z.object({ contacts: z.array(z.record(z.string(), z.string())) }),
      { contacts: [{ [EMAIL]: 1 }] },
      "contacts.0.*",
    ],
    [
      "a key of a row that is a record",
      z.record(z.string(), z.string()),
      { [EMAIL]: 1 },
      "*",
    ],
    [
      "a path that a check of the project makes from a value",
      z.object({ email: z.string() }).superRefine((row, issues) => {
        issues.addIssue({ code: "custom", path: [row.email], message: "no" });
      }),
      { email: EMAIL },
      "*",
    ],
    [
      "an unknown key of a strict row",
      z.strictObject({ name: z.string() }),
      { name: "Anna", [EMAIL]: 1 },
      "",
    ],
    [
      "an unknown key of a strict object in the row",
      z.object({ address: z.strictObject({ city: z.string() }) }),
      { address: { city: "Berlin", [EMAIL]: 1 } },
      "address",
    ],
    [
      "a field of a nested object in a transformed row",
      transformed,
      { address: { city: 1 }, phones: {} },
      "address.city",
    ],
    [
      "a key of a record in a transformed row",
      transformed,
      { address: { city: "Berlin" }, phones: { [EMAIL]: 1 } },
      "phones.*",
    ],
    [
      "a field of a transformed object in the row",
      z.object({ address: address.transform(({ city }) => city) }),
      { address: { city: 1 } },
      "address.city",
    ],
    [
      "a field with a piped schema of its own",
      z.object({
        city: z
          .string()
          .transform((city) => city.trim())
          .pipe(z.string().min(3)),
      }),
      { city: " ab " },
      "city",
    ],
  ])("is right for %s", async (_name, row, source, field) => {
    expect(await problemsOf(row, [source])).toEqual([
      { step: "people", row: 1, field },
    ]);
  });

  test.prop([fc.string().filter((key) => key !== "__proto__")])(
    "never holds the key of a record",
    async (key) => {
      expect(await problemsOf(phones, [{ phones: { [key]: 1 } }])).toEqual([
        { step: "people", row: 1, field: "phones.*" },
      ]);
    },
  );
});

describe("the field of a problem below a list", () => {
  const list = z.array(z.string());
  const twoPhones = { phones: ["600", "700"] };

  it.each<[string, z.ZodType, (string | number)[], unknown, string]>([
    ["the first index", list, ["phones", 0], twoPhones, "phones.0"],
    ["the last index", list, ["phones", 1], twoPhones, "phones.1"],
    ["the index after the last", list, ["phones", 2], twoPhones, "phones.*"],
    ["a negative index", list, ["phones", -1], twoPhones, "phones.*"],
    ["a broken index", list, ["phones", 0.5], twoPhones, "phones.*"],
    ["a text", list, ["phones", EMAIL], twoPhones, "phones.*"],
    [
      "a number that is a value",
      list,
      ["phones", 48600700800],
      twoPhones,
      "phones.*",
    ],
    [
      "an index of an optional list that is missing",
      list.optional(),
      ["phones", 0],
      {},
      "phones.*",
    ],
  ])("is right for %s", async (_name, phones, path, source, field) => {
    expect(await problemsOf(phonesProblemAt(phones, path), [source])).toEqual([
      { step: "people", row: 1, field },
    ]);
  });
});

describe("a schema that throws while it checks a row", () => {
  const parsed = z.object({
    data: z.string().transform((text): unknown => JSON.parse(text)),
  });
  const rejected = z.object({
    data: z.string().refine(async (text) => {
      if (text === EMAIL) {
        throw new Error(`cannot read ${text}`);
      }
      return true;
    }),
  });

  it.each<[string, z.ZodType]>([
    ["a transform that throws", parsed],
    ["an asynchronous check that rejects", rejected],
  ])(
    "is a problem of that row without a message or a value for %s",
    async (_name, row) => {
      expect(
        await problemsOf(row, [{ data: "1" }, { data: EMAIL }, { data: "2" }]),
      ).toEqual([{ step: "people", row: 2, field: "" }]);
    },
  );

  it("does not stop the check of the later rows and steps, and nothing is written", async () => {
    const written: unknown[] = [];
    const write = async (row: unknown) => {
      written.push(row);
      return "created" as const;
    };
    const definition = defineImport({
      key: "old-app",
      steps: [
        defineImportStep({ name: "people", row: parsed, write }),
        defineImportStep({ name: "requests", row: parsed, write }),
      ],
    });

    const { problems } = await checkImportRows(definition, {
      people: [{ data: EMAIL }, { data: 1 }],
      requests: [{ data: "1" }, { data: EMAIL }],
    });

    expect(problems).toEqual([
      { step: "people", row: 1, field: "" },
      { step: "people", row: 2, field: "data" },
      { step: "requests", row: 2, field: "" },
    ]);
    expect(written).toEqual([]);
  });

  it("is still compared by its id", async () => {
    const problems = await problemsOf(parsed, [
      { id: "1", data: EMAIL },
      { id: "1", data: "1" },
    ]);

    expect(problems).toHaveLength(2);
    expect(problems).toEqual(
      expect.arrayContaining([
        { step: "people", row: 1, field: "" },
        { step: "people", row: 2, field: "id" },
      ]),
    );
  });
});

describe("the ids that the schema changes", () => {
  const trimmed = z.object({ id: z.string().trim(), name: z.string() });

  it.each<[string, unknown, unknown]>([
    ["the later row", "1", "1 "],
    ["the first row", "1 ", "1"],
    ["both rows", " 1", "1 "],
  ])(
    "are compared after the schema when it changes %s",
    async (_name, first, later) => {
      expect(
        await problemsOf(trimmed, [
          { id: first, name: "Anna" },
          { id: later, name: "Olga" },
        ]),
      ).toEqual([{ step: "people", row: 2, field: "id" }]);
    },
  );

  it.each<[string, z.ZodType]>([
    [
      "renames the id",
      trimmed.transform(({ id, name }) => ({ oldId: id, name })),
    ],
    ["drops the id", z.object({ name: z.string() })],
    [
      "turns the id into an object",
      z.object({ id: z.string().transform((value) => ({ value })) }),
    ],
    [
      "turns the id into null",
      z.object({ id: z.string().transform(() => null) }),
    ],
    ["turns the row into a text", trimmed.transform(({ name }) => name)],
    ["turns the row into null", trimmed.transform(() => null)],
  ])("are compared as in the source when it %s", async (_name, row) => {
    expect(
      await problemsOf(row, [
        { id: "1", name: "Anna" },
        { id: "2", name: "Olga" },
        { id: "1", name: "Marek" },
      ]),
    ).toEqual([{ step: "people", row: 3, field: "id" }]);
  });

  it("are compared with the source id of an earlier row with a problem", async () => {
    const problems = await problemsOf(trimmed, [
      { id: "1", name: 4711 },
      { id: "1 ", name: "Olga" },
    ]);

    expect(problems).toHaveLength(2);
    expect(problems).toEqual(
      expect.arrayContaining([
        { step: "people", row: 1, field: "name" },
        { step: "people", row: 2, field: "id" },
      ]),
    );
  });

  it("are compared with the source id of a later row with a problem", async () => {
    const problems = await problemsOf(trimmed, [
      { id: "1 ", name: "Anna" },
      { id: "1", name: 4711 },
    ]);

    expect(problems).toHaveLength(2);
    expect(problems).toEqual(
      expect.arrayContaining([
        { step: "people", row: 2, field: "name" },
        { step: "people", row: 2, field: "id" },
      ]),
    );
  });
});

describe("the ids of the rows of one step", () => {
  const person = z.object({ name: z.string() });

  it.each<[string, unknown, unknown]>([
    ["two equal texts", "17", "17"],
    ["two equal numbers", 17, 17],
    ["a number and the same number as a text", 1, "1"],
    ["a text and the same number", "1", 1],
    ["a big integer and the same number", BigInt(1), 1],
  ])("are a problem of the later row for %s", async (_name, first, later) => {
    expect(
      await problemsOf(person, [
        { id: first, name: "Anna" },
        { id: "other", name: "Olga" },
        { id: later, name: "Marek" },
      ]),
    ).toEqual([{ step: "people", row: 3, field: "id" }]);
  });

  it("name every later row", async () => {
    expect(
      await problemsOf(person, [
        { id: 1, name: "Anna" },
        { id: 1, name: "Olga" },
        { id: 1, name: "Marek" },
      ]),
    ).toEqual([
      { step: "people", row: 2, field: "id" },
      { step: "people", row: 3, field: "id" },
    ]);
  });

  it("are compared also with a row that has another problem", async () => {
    const problems = await problemsOf(person, [
      { id: 1, name: 4711 },
      { id: 1, name: "Olga" },
    ]);

    expect(problems).toHaveLength(2);
    expect(problems).toEqual(
      expect.arrayContaining([
        { step: "people", row: 1, field: "name" },
        { step: "people", row: 2, field: "id" },
      ]),
    );
  });

  it.each<[string, unknown[]]>([
    ["different", [{ id: "1" }, { id: "2" }]],
    ["only similar", [{ id: "1" }, { id: "01" }, { id: "1 " }]],
    ["missing", [{}, {}]],
    ["null", [{ id: null }, { id: null }]],
    ["undefined", [{ id: undefined }, { id: undefined }]],
    ["not a text or a number", [{ id: {} }, { id: {} }]],
  ])("are no problem when they are %s", async (_name, rows) => {
    expect(await problemsOf(z.object({}), rows)).toEqual([]);
  });

  it("may be the same in two steps", async () => {
    const definition = defineImport({
      key: "old-app",
      steps: [step("people", person), step("requests", person)],
    });

    const { rows, problems } = await checkImportRows(definition, {
      people: [{ id: 1, name: "Anna" }],
      requests: [{ id: 1, name: "Chair" }],
    });

    expect(problems).toEqual([]);
    expect(rows).toHaveLength(2);
  });
});
