import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  createPersonSchema,
  erasePersonSchema,
  linkPersonSchema,
  personFieldsSchema,
  setPrimaryPersonSchema,
  unlinkPersonSchema,
  updatePersonSchema,
} from "../person.schemas";

const ID = "0190a000-0000-7000-8000-0000000000c1";
const OTHER_ID = "0190a000-0000-7000-8000-0000000000c2";
const VERSION = "2027-03-01T10:00:00.000Z";

const LABEL_OF_60 = "b".repeat(60);
const EMAIL_OF_254 = `${"a".repeat(64)}@${LABEL_OF_60}.${LABEL_OF_60}.${LABEL_OF_60}.exampl`;

const ANNA = {
  firstName: "Anna",
  lastName: "Nowak",
  email: "anna@northwind.example",
  phone: "100",
};

const schemas = [
  ["the form", personFieldsSchema, {}],
  ["a new person", createPersonSchema, {}],
  ["a changed person", updatePersonSchema, { id: ID, version: VERSION }],
] as const;

describe.each(schemas)("the fields of %s", (_name, schema, ids) => {
  const accepts = (fields: object) =>
    schema.safeParse({ ...ids, ...ANNA, ...fields }).success;

  it("are cleaned, and the email has small letters", () => {
    expect(
      schema.parse({
        ...ids,
        firstName: "  Anna ",
        lastName: " Nowak-Kowalska  ",
        email: " Anna@Northwind.Example ",
        phone: " +48 58 100 20 30 ",
      }),
    ).toStrictEqual({
      ...ids,
      firstName: "Anna",
      lastName: "Nowak-Kowalska",
      email: "anna@northwind.example",
      phone: "+48 58 100 20 30",
    });
  });

  it.each(["", "   ", null])("are empty for %j", (empty) => {
    expect(
      schema.parse({
        ...ids,
        firstName: empty,
        lastName: "Nowak",
        email: empty,
        phone: empty,
      }),
    ).toStrictEqual({
      ...ids,
      firstName: null,
      lastName: "Nowak",
      email: null,
      phone: null,
    });
  });

  it("need a first name or a last name", () => {
    expect(accepts({ firstName: null })).toBe(true);
    expect(accepts({ lastName: null })).toBe(true);
    expect(accepts({ firstName: null, lastName: null })).toBe(false);
    expect(accepts({ firstName: "", lastName: "  " })).toBe(false);
  });

  it.each([
    ["firstName", 100],
    ["lastName", 100],
    ["phone", 40],
  ])("have a limit: %s has at most %i characters", (field, max) => {
    expect(accepts({ [field]: ` ${"x".repeat(max)} ` })).toBe(true);
    expect(accepts({ [field]: "x".repeat(max + 1) })).toBe(false);
  });

  it("have a limit of 254 characters of the email", () => {
    expect(EMAIL_OF_254).toHaveLength(254);
    expect(accepts({ email: EMAIL_OF_254 })).toBe(true);
    expect(accepts({ email: `${EMAIL_OF_254}e` })).toBe(false);
  });

  it.each([
    [{ email: "anna" }],
    [{ email: "anna@" }],
    [{ firstName: "a\u0000b" }],
    [{ lastName: "a\u0000b" }],
    [{ phone: "1\u00002" }],
    [{ firstName: 7 }],
    [{ lastName: ["Nowak"] }],
    [{ email: undefined }],
  ])("refuse %j", (fields) => {
    expect(accepts(fields)).toBe(false);
  });

  it("have an address that is cleaned", () => {
    expect(
      schema.parse({
        ...ids,
        ...ANNA,
        street: " Lipowa 5 ",
        postalCode: " 00-001 ",
        city: " Warszawa ",
        country: "PL",
      }),
    ).toStrictEqual({
      ...ids,
      ...ANNA,
      street: "Lipowa 5",
      postalCode: "00-001",
      city: "Warszawa",
      country: "PL",
    });
  });

  it.each(["street", "postalCode", "city", "country"])(
    "can leave out the other parts of the address, and empty the %s",
    (field) => {
      for (const empty of ["", null]) {
        expect(schema.parse({ ...ids, ...ANNA, [field]: empty })).toStrictEqual(
          { ...ids, ...ANNA, [field]: null },
        );
      }
    },
  );

  it.each(["street", "postalCode", "city"])(
    "have an empty %s when only spaces were typed",
    (field) => {
      expect(schema.parse({ ...ids, ...ANNA, [field]: "   " })).toStrictEqual({
        ...ids,
        ...ANNA,
        [field]: null,
      });
    },
  );

  it.each([
    ["street", 200],
    ["postalCode", 20],
    ["city", 100],
  ])("have a limit: %s has at most %i characters", (field, max) => {
    expect(accepts({ [field]: ` ${"x".repeat(max)} ` })).toBe(true);
    expect(accepts({ [field]: "x".repeat(max + 1) })).toBe(false);
  });

  it.each(["pl", "POL", "P", "Pl", "P1", " PL", "PL\n", "ŁÓ", 48])(
    "refuse the country %j",
    (country) => {
      expect(accepts({ country })).toBe(false);
    },
  );

  it.each([
    [{ street: "a\u0000b" }],
    [{ postalCode: "1\u00002" }],
    [{ city: "a\u0000b" }],
    [{ country: "P\u0000" }],
    [{ street: 5 }],
    [{ city: ["Warszawa"] }],
  ])("refuse the address %j", (fields) => {
    expect(accepts(fields)).toBe(false);
  });

  it("do not take what only the server writes", () => {
    expect(
      schema.parse({
        ...ids,
        ...ANNA,
        organizationId: OTHER_ID,
        archivedAt: VERSION,
        erasedAt: VERSION,
      }),
    ).toStrictEqual({ ...ids, ...ANNA });
  });

  const typedText = fc.oneof(
    fc.constant(null),
    fc.string({ maxLength: 20 }),
    fc.constant(" "),
  );

  test.prop([
    fc.record({
      firstName: typedText,
      lastName: typedText,
      email: fc.oneof(fc.constant(" "), fc.emailAddress()),
      phone: typedText,
      street: typedText,
      postalCode: typedText,
      city: typedText,
      country: fc.constantFrom("", "PL", "DE", null),
    }),
  ])("stay the same when they are read twice", (typed) => {
    const once = schema.safeParse({ ...ids, ...typed });
    fc.pre(once.success);

    expect(schema.parse(once.data)).toStrictEqual(once.data);
  });
});

describe("the company of a new person", () => {
  const withCompany = (company: unknown) =>
    createPersonSchema.safeParse({ ...ANNA, company });

  it("has an id and a cleaned job title", () => {
    expect(withCompany({ id: ID, jobTitle: " Accountant " }).data).toEqual({
      ...ANNA,
      company: { id: ID, jobTitle: "Accountant" },
    });
    expect(withCompany({ id: ID, jobTitle: " " }).data).toEqual({
      ...ANNA,
      company: { id: ID, jobTitle: null },
    });
  });

  it.each([
    [{ id: "northwind", jobTitle: null }],
    [{ jobTitle: "Accountant" }],
    [{ id: ID, jobTitle: "x".repeat(101) }],
    [{ id: ID, jobTitle: "a\u0000b" }],
    [ID],
  ])("is refused as %j", (company) => {
    expect(withCompany(company).success).toBe(false);
  });
});

describe("the ids of a changed person", () => {
  it.each([
    [{ id: ID }],
    [{ version: VERSION }],
    [{ id: "anna", version: VERSION }],
    [{ id: ID, version: "yesterday" }],
  ])("are refused as %j", (ids) => {
    expect(updatePersonSchema.safeParse({ ...ANNA, ...ids }).success).toBe(
      false,
    );
  });
});

describe("the name typed to remove the data", () => {
  it("is trimmed and keeps its letters", () => {
    expect(erasePersonSchema.parse({ id: ID, typedName: " Nowak " })).toEqual({
      id: ID,
      typedName: "Nowak",
    });
  });

  it("can be as long as the longest name", () => {
    const typed = (length: number) =>
      erasePersonSchema.safeParse({ id: ID, typedName: "x".repeat(length) })
        .success;

    expect(typed(100)).toBe(true);
    expect(typed(101)).toBe(false);
  });

  it.each([
    [{ id: ID }],
    [{ id: ID, typedName: "" }],
    [{ id: ID, typedName: "  " }],
    [{ id: ID, typedName: null }],
    [{ id: "anna", typedName: "Nowak" }],
  ])("is refused as %j", (input) => {
    expect(erasePersonSchema.safeParse(input).success).toBe(false);
  });
});

describe("the link of a person and a company", () => {
  const link = { companyId: ID, personId: OTHER_ID };

  it("has a job title of at most 100 characters, or none", () => {
    const titled = (jobTitle: unknown) =>
      linkPersonSchema.safeParse({ ...link, jobTitle });

    expect(titled(" Accountant ").data).toEqual({
      ...link,
      jobTitle: "Accountant",
    });
    expect(titled("").data).toEqual({ ...link, jobTitle: null });
    expect(titled(null).data).toEqual({ ...link, jobTitle: null });
    expect(titled("x".repeat(100)).success).toBe(true);
    expect(titled("x".repeat(101)).success).toBe(false);
    expect(titled("a\u0000b").success).toBe(false);
  });

  it.each([
    ["linking", linkPersonSchema],
    ["unlinking", unlinkPersonSchema],
    ["the main person", setPrimaryPersonSchema],
  ])("needs both ids for %s", (_name, schema) => {
    const accepts = (ids: object) =>
      schema.safeParse({ ...link, jobTitle: null, ...ids }).success;

    expect(accepts({})).toBe(true);
    expect(accepts({ companyId: "northwind" })).toBe(false);
    expect(accepts({ personId: "anna" })).toBe(false);
    expect(accepts({ companyId: undefined })).toBe(false);
    expect(accepts({ personId: undefined })).toBe(false);
    expect(accepts({ companyId: null })).toBe(false);
  });

  it("has an empty person only to clear the main one", () => {
    expect(
      setPrimaryPersonSchema.parse({ companyId: ID, personId: null }),
    ).toEqual({ companyId: ID, personId: null });
    expect(
      unlinkPersonSchema.safeParse({ companyId: ID, personId: null }).success,
    ).toBe(false);
  });
});
