import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  companyFormValues,
  companyInput,
  wrongCompanyFields,
  type CompanyFormValues,
} from "../company-form-values";

const OWNER_ID = "0190a000-0000-7000-8000-0000000000b1";
const GROUP_ID = "0190a000-0000-7000-8000-0000000000d1";

const GOOD: CompanyFormValues = {
  name: "Northwind Traders",
  identifierValue: "ABC/1",
  country: "PL",
  ownerId: OWNER_ID,
  groupId: GROUP_ID,
  street: "Długa 1",
  postalCode: "80-001",
  city: "Gdańsk",
  email: "office@mail.test",
  phone: "+48 600 100 200",
  website: "https://northwind.example",
};

const EMPTY: CompanyFormValues = {
  name: "",
  identifierValue: "",
  country: "",
  ownerId: "",
  groupId: "",
  street: "",
  postalCode: "",
  city: "",
  email: "",
  phone: "",
  website: "",
};

describe("the values that a form of a company starts with", () => {
  it("are empty texts for a new company", () => {
    expect(companyFormValues(undefined)).toEqual({
      name: "",
      identifierValue: "",
      country: "",
      ownerId: "",
      groupId: "",
      street: "",
      postalCode: "",
      city: "",
      email: "",
      phone: "",
      website: "",
    });
  });

  it("are empty texts for what a saved company does not have", () => {
    expect(
      companyFormValues({
        name: "Northwind Traders",
        country: null,
        identifierType: null,
        identifierValue: null,
        street: null,
        postalCode: null,
        city: null,
        email: null,
        phone: null,
        website: null,
        ownerId: null,
        groupId: null,
      }),
    ).toEqual({
      name: "Northwind Traders",
      identifierValue: "",
      country: "",
      ownerId: "",
      groupId: "",
      street: "",
      postalCode: "",
      city: "",
      email: "",
      phone: "",
      website: "",
    });
  });

  it("are the saved values, each in its own field", () => {
    expect(
      companyFormValues({
        name: "Northwind Traders",
        country: "PL",
        identifierType: "other",
        identifierValue: "ABC/1",
        street: "Długa 1",
        postalCode: "80-001",
        city: "Gdańsk",
        email: "office@mail.test",
        phone: "+48 600 100 200",
        website: "https://northwind.example",
        ownerId: OWNER_ID,
        groupId: GROUP_ID,
      }),
    ).toEqual({
      name: "Northwind Traders",
      identifierValue: "ABC/1",
      country: "PL",
      ownerId: "0190a000-0000-7000-8000-0000000000b1",
      groupId: "0190a000-0000-7000-8000-0000000000d1",
      street: "Długa 1",
      postalCode: "80-001",
      city: "Gdańsk",
      email: "office@mail.test",
      phone: "+48 600 100 200",
      website: "https://northwind.example",
    });
  });
});

describe("what a form of a company sends", () => {
  it("has the number with the type other, and every other field as typed", () => {
    expect(companyInput(GOOD)).toEqual({
      name: "Northwind Traders",
      identifierType: "other",
      identifierValue: "ABC/1",
      country: "PL",
      ownerId: "0190a000-0000-7000-8000-0000000000b1",
      groupId: "0190a000-0000-7000-8000-0000000000d1",
      street: "Długa 1",
      postalCode: "80-001",
      city: "Gdańsk",
      email: "office@mail.test",
      phone: "+48 600 100 200",
      website: "https://northwind.example",
    });
  });

  it.each([["an empty text", ""] as const, ["spaces", "   "] as const])(
    "has neither a type nor a number when the number is %s",
    (_, identifierValue) => {
      expect(companyInput({ ...GOOD, identifierValue })).toMatchObject({
        identifierType: null,
        identifierValue: null,
      });
    },
  );

  it("has no owner when nobody is chosen", () => {
    expect(companyInput({ ...GOOD, ownerId: "" })).toMatchObject({
      ownerId: null,
      name: "Northwind Traders",
    });
  });

  it("has no group when none is chosen", () => {
    expect(companyInput({ ...GOOD, groupId: "" })).toMatchObject({
      groupId: null,
      ownerId: "0190a000-0000-7000-8000-0000000000b1",
    });
  });

  test.prop([fc.string()])(
    "never has only half of the pair of a type and a number",
    (identifierValue) => {
      const sent = companyInput({ ...GOOD, identifierValue });

      expect(sent.identifierType === null).toBe(sent.identifierValue === null);
    },
  );
});

describe("the wrong fields of a form of a company", () => {
  it("are none when every field is good", () => {
    expect(wrongCompanyFields(GOOD)).toEqual([]);
  });

  it("are none when only the name is given", () => {
    expect(wrongCompanyFields({ ...EMPTY, name: "Northwind" })).toEqual([]);
  });

  it("are only the name in an empty form", () => {
    expect(wrongCompanyFields(EMPTY)).toEqual(["name"]);
  });

  it("are named in the order of the form, each once", () => {
    expect(
      wrongCompanyFields({
        website: "javascript:alert(1)",
        phone: "1".repeat(41),
        email: "x",
        city: "x".repeat(101),
        postalCode: "1".repeat(21),
        street: "x".repeat(201),
        ownerId: "x",
        groupId: "x",
        country: "Poland",
        identifierValue: "1".repeat(51),
        name: "",
      }),
    ).toEqual([
      "name",
      "identifierValue",
      "country",
      "ownerId",
      "groupId",
      "street",
      "postalCode",
      "city",
      "email",
      "phone",
      "website",
    ]);
  });

  it.each([
    ["name", "201 characters", "x".repeat(201)],
    ["name", "spaces", "   "],
    ["identifierValue", "51 characters", "1".repeat(51)],
    ["country", "small letters", "pl"],
    ["ownerId", "no id", "x"],
    ["groupId", "no id", "x"],
    ["street", "201 characters", "x".repeat(201)],
    ["postalCode", "21 characters", "1".repeat(21)],
    ["city", "101 characters", "x".repeat(101)],
    ["email", "no address", "x"],
    ["phone", "41 characters", "1".repeat(41)],
    ["website", "a script", "javascript:alert(1)"],
  ] as const)("are only %s when it has %s", (field, _, value) => {
    expect(wrongCompanyFields({ ...GOOD, [field]: value })).toEqual([field]);
  });
});
