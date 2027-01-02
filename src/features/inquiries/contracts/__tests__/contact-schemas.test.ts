import { describe, expect, it } from "vitest";
import { createContactSchema, linkContactSchema } from "../inquiry.schemas";

const ID = "0190a000-0000-7000-8000-000000000001";
const PERSON = "0190a000-0000-7000-8000-0000000000a1";
const COMPANY = "0190a000-0000-7000-8000-0000000000c1";

describe("a link to a person", () => {
  const INPUT = { id: ID, personId: PERSON, companyId: COMPANY };

  it.each([COMPANY, null])("is accepted with the company %s", (companyId) => {
    expect(linkContactSchema.parse({ ...INPUT, companyId })).toEqual({
      id: ID,
      personId: PERSON,
      companyId,
    });
  });

  it.each([
    ["an inquiry without a right id", { id: "1" }],
    ["no person", { personId: undefined }],
    ["an empty person", { personId: null }],
    ["a person without a right id", { personId: "anna" }],
    ["no choice of a company", { companyId: undefined }],
    ["a company without a right id", { companyId: "" }],
    ["an organization", { organizationId: ID }],
  ])("is refused with %s", (_label, fields) => {
    expect(linkContactSchema.safeParse({ ...INPUT, ...fields }).success).toBe(
      false,
    );
  });
});

describe("a new contact", () => {
  const INPUT = {
    id: ID,
    firstName: "Anna",
    lastName: "Nowak",
    email: "anna@example.com",
    phone: "555100",
    company: { kind: "none" },
  };

  function wrongPaths(fields: object): PropertyKey[][] {
    const { error } = createContactSchema.safeParse({ ...INPUT, ...fields });
    return (error?.issues ?? []).map(({ path }) => path);
  }

  it("is cleaned as in contacts", () => {
    expect(
      createContactSchema.parse({
        ...INPUT,
        firstName: " Anna ",
        lastName: " Nowak ",
        email: " Anna@Example.COM ",
        phone: " 555100 ",
        company: { kind: "new", name: " Northwind " },
      }),
    ).toEqual({ ...INPUT, company: { kind: "new", name: "Northwind" } });
    expect(
      createContactSchema.parse({ ...INPUT, email: "", phone: "" }),
    ).toEqual({ ...INPUT, email: null, phone: null });
  });

  it.each([
    { kind: "none" },
    { kind: "new", name: "Northwind" },
    { kind: "existing", id: COMPANY },
  ])("can have the company %j", (company) => {
    expect(createContactSchema.parse({ ...INPUT, company })).toEqual({
      ...INPUT,
      company,
    });
  });

  it("needs one of the two names", () => {
    expect(wrongPaths({ firstName: "" })).toEqual([]);
    expect(wrongPaths({ lastName: " " })).toEqual([]);
    expect(wrongPaths({ firstName: " ", lastName: "" })).toEqual([
      ["lastName"],
    ]);
  });

  it("has names of at most 100, a phone of 40 and a company of 200 characters", () => {
    const longest = {
      firstName: "a".repeat(100),
      lastName: "b".repeat(100),
      phone: "1".repeat(40),
      company: { kind: "new", name: "c".repeat(200) },
    };

    expect(wrongPaths(longest)).toEqual([]);
    expect(wrongPaths({ firstName: "a".repeat(101) })).toEqual([["firstName"]]);
    expect(wrongPaths({ lastName: "b".repeat(101) })).toEqual([["lastName"]]);
    expect(wrongPaths({ phone: "1".repeat(41) })).toEqual([["phone"]]);
    expect(
      wrongPaths({ company: { kind: "new", name: "c".repeat(201) } }),
    ).toEqual([["company", "name"]]);
  });

  it.each([
    ["an inquiry without a right id", { id: "1" }, ["id"]],
    ["a wrong email", { email: "anna" }, ["email"]],
    ["a null character", { lastName: "a\u0000b" }, ["lastName"]],
    ["no company", { company: undefined }, ["company"]],
    ["another kind", { company: { kind: "old" } }, ["company", "kind"]],
    [
      "a new company without a name",
      { company: { kind: "new", name: " " } },
      ["company", "name"],
    ],
    [
      "a company without a right id",
      { company: { kind: "existing", id: "northwind" } },
      ["company", "id"],
    ],
  ])("is refused with %s", (_label, fields, path) => {
    expect(wrongPaths(fields)).toEqual([path]);
  });

  it.each([
    { organizationId: ID },
    { ownerId: ID },
    { company: { kind: "new", name: "Northwind", ownerId: ID } },
    { company: { kind: "none", id: COMPANY } },
  ])("is refused with the field that nobody asked for: %j", (fields) => {
    expect(createContactSchema.safeParse({ ...INPUT, ...fields }).success).toBe(
      false,
    );
  });
});
