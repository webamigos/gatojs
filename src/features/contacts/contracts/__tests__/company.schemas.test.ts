import { describe, expect, it } from "vitest";
import {
  archiveCompanySchema,
  createCompanySchema,
  updateCompanySchema,
} from "../company.schemas";

const ID = "0190a000-0000-7000-8000-0000000000c1";
const OTHER_ID = "0190a000-0000-7000-8000-0000000000c2";
const VERSION = "2027-03-01T10:00:00.000Z";

const LABEL_OF_60 = "b".repeat(60);
const EMAIL_OF_254 = `${"a".repeat(64)}@${LABEL_OF_60}.${LABEL_OF_60}.${LABEL_OF_60}.exampl`;

function created(fields: object) {
  return createCompanySchema.safeParse({ name: "Northwind", ...fields });
}

function updated(fields: object) {
  return updateCompanySchema.safeParse({
    id: ID,
    version: VERSION,
    ...fields,
  });
}

describe("the fields of a new company", () => {
  it("are cleaned, and a field that was left out stays out", () => {
    expect(
      createCompanySchema.parse({
        name: "  Northwind Traders ",
        country: "PL",
        identifierType: "other",
        identifierValue: " ABC/1 ",
        street: " Portowa 1 ",
        postalCode: " 81-350 ",
        city: " Gdynia ",
        email: "  Office@Northwind.Example ",
        phone: " +48 58 100 20 30 ",
        website: " northwind.example ",
        ownerId: ID,
        groupId: OTHER_ID,
      }),
    ).toEqual({
      name: "Northwind Traders",
      country: "PL",
      identifierType: "other",
      identifierValue: "ABC/1",
      street: "Portowa 1",
      postalCode: "81-350",
      city: "Gdynia",
      email: "office@northwind.example",
      phone: "+48 58 100 20 30",
      website: "https://northwind.example",
      ownerId: ID,
      groupId: OTHER_ID,
    });
    expect(createCompanySchema.parse({ name: "Northwind" })).toStrictEqual({
      name: "Northwind",
    });
  });

  it.each([
    "country",
    "street",
    "postalCode",
    "city",
    "email",
    "phone",
    "website",
  ])("can be emptied with an empty text or null: %s", (field) => {
    expect(createCompanySchema.parse({ name: "A", [field]: "" })).toEqual({
      name: "A",
      [field]: null,
    });
    expect(createCompanySchema.parse({ name: "A", [field]: null })).toEqual({
      name: "A",
      [field]: null,
    });
  });

  it.each(["street", "postalCode", "city", "email", "phone", "website"])(
    "are empty when only spaces were typed: %s",
    (field) => {
      expect(createCompanySchema.parse({ name: "A", [field]: "   " })).toEqual({
        name: "A",
        [field]: null,
      });
    },
  );

  it.each([
    ["name", 200],
    ["street", 200],
    ["postalCode", 20],
    ["city", 100],
    ["phone", 40],
  ])("have a limit: %s has at most %i characters", (field, max) => {
    expect(created({ [field]: ` ${"x".repeat(max)} ` }).success).toBe(true);
    expect(created({ [field]: "x".repeat(max + 1) }).success).toBe(false);
  });

  it("have a limit of 50 characters of the number", () => {
    const pair = { identifierType: "other" };

    expect(created({ ...pair, identifierValue: "x".repeat(50) }).success).toBe(
      true,
    );
    expect(created({ ...pair, identifierValue: "x".repeat(51) }).success).toBe(
      false,
    );
  });

  it("have a limit of 254 characters of the email", () => {
    expect(EMAIL_OF_254).toHaveLength(254);
    expect(created({ email: EMAIL_OF_254 }).success).toBe(true);
    expect(created({ email: `${EMAIL_OF_254}e` }).success).toBe(false);
  });

  it("have a limit of 300 characters of the website, with the added https", () => {
    const bare = `example.com/${"x".repeat(280)}`;

    expect(createCompanySchema.parse({ name: "A", website: bare })).toEqual({
      name: "A",
      website: `https://example.com/${"x".repeat(280)}`,
    });
    expect(created({ website: `${bare}x` }).success).toBe(false);
    expect(created({ website: `https://${bare}` }).success).toBe(true);
    expect(created({ website: `https://${bare}x` }).success).toBe(false);
  });

  it.each([undefined, null, "", "   ", 7])(
    "need a name, and %j is none",
    (name) => {
      expect(createCompanySchema.safeParse({ name }).success).toBe(false);
    },
  );

  it.each(["pl", "POL", "P", "Pl", "P1", " PL", "PL\n", "ŁÓ"])(
    "refuse the country %j",
    (country) => {
      expect(created({ country }).success).toBe(false);
    },
  );

  it.each(["office", "office@", "@northwind.example", "a b@example.com"])(
    "refuse the email %j",
    (email) => {
      expect(created({ email }).success).toBe(false);
    },
  );

  it.each(["javascript:alert(1)", "ftp://example.com", "localhost"])(
    "refuse the website %j",
    (website) => {
      expect(created({ website }).success).toBe(false);
    },
  );

  it.each([
    ["is no web address", "javascript:alert(1)"],
    ["is too long with the added https", `example.com/${"x".repeat(281)}`],
  ])("show a website that %s at its field", (_reason, website) => {
    expect(
      created({ website }).error?.issues.map(({ code, path }) => ({
        code,
        path,
      })),
    ).toEqual([{ code: "custom", path: ["website"] }]);
  });

  it.each([
    ["name", "a\u0000b"],
    ["street", "a\u0000b"],
    ["postalCode", "a\u0000b"],
    ["city", "a\u0000b"],
    ["phone", "a\u0000b"],
    ["email", "a\u0000b@example.com"],
    ["website", "example.com/a\u0000b"],
  ])("refuse a null character in %s", (field, value) => {
    expect(created({ [field]: value }).success).toBe(false);
  });

  it("refuse a null character in the number", () => {
    expect(
      created({ identifierType: "other", identifierValue: "a\u0000b" }).success,
    ).toBe(false);
  });

  it("do not take a field that only the server writes", () => {
    expect(
      createCompanySchema.parse({
        name: "Northwind",
        organizationId: OTHER_ID,
        emailDomain: "evil.example",
        primaryPersonId: OTHER_ID,
        archivedAt: VERSION,
        duplicateOfId: OTHER_ID,
      }),
    ).toStrictEqual({ name: "Northwind" });
  });
});

describe.each([
  ["a new company", created],
  ["a changed company", updated],
])("the type and the number of %s", (_name, parsed) => {
  it.each([
    [{}],
    [{ identifierType: "other", identifierValue: "ABC/1" }],
    [{ identifierType: null, identifierValue: null }],
    [{ identifierType: null, identifierValue: "" }],
  ])("go together in %j", (pair) => {
    expect(parsed(pair).success).toBe(true);
  });

  it.each([
    [{ identifierType: "other" }],
    [{ identifierValue: "ABC/1" }],
    [{ identifierType: null }],
    [{ identifierValue: null }],
    [{ identifierType: "other", identifierValue: null }],
    [{ identifierType: "other", identifierValue: "" }],
    [{ identifierType: "other", identifierValue: "  " }],
    [{ identifierType: null, identifierValue: "ABC/1" }],
    [{ identifierType: "pl.nip", identifierValue: "1234563218" }],
    [{ identifierType: "", identifierValue: "" }],
  ])("are refused in %j", (pair) => {
    const result = parsed(pair);

    expect(result.success).toBe(false);
  });

  it("show a missing number at the field of the number", () => {
    expect(
      parsed({
        identifierType: "other",
        identifierValue: "",
      }).error?.issues.map(({ path }) => path),
    ).toEqual([["identifierValue"]]);
  });
});

describe("the input of a change", () => {
  it("may have only the id, the version and one field", () => {
    expect(
      updateCompanySchema.parse({ id: ID, version: VERSION, city: "Sopot" }),
    ).toStrictEqual({ id: ID, version: VERSION, city: "Sopot" });
  });

  it.each([
    [{ version: VERSION }],
    [{ id: ID }],
    [{ id: "company-1", version: VERSION }],
    [{ id: ID, version: "yesterday" }],
    [{ id: ID, version: "2027-03-01T10:00:00Z" }],
    [{ id: ID, version: VERSION, name: "" }],
    [{ id: ID, version: VERSION, name: null }],
    [{ id: ID, version: VERSION, ownerId: "somebody" }],
    [{ id: ID, version: VERSION, groupId: "wholesale" }],
    [{ id: ID, version: VERSION, groupId: "" }],
    [{ id: ID, version: VERSION, country: "pl" }],
  ])("is refused: %j", (input) => {
    expect(updateCompanySchema.safeParse(input).success).toBe(false);
  });
});

describe("the input of archiving", () => {
  it("may name the better company", () => {
    expect(
      archiveCompanySchema.parse({ recordId: ID, duplicateOfId: OTHER_ID }),
    ).toEqual({ recordId: ID, duplicateOfId: OTHER_ID });
    expect(archiveCompanySchema.parse({ recordId: ID })).toEqual({
      recordId: ID,
    });
  });

  it.each(["", "Northwind", null, { not: null }])(
    "does not take %j as the better company",
    (duplicateOfId) => {
      expect(
        archiveCompanySchema.safeParse({ recordId: ID, duplicateOfId }).success,
      ).toBe(false);
    },
  );
});
