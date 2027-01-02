import { describe, expect, it } from "vitest";
import {
  changedPersonFields,
  ERASED_PERSON_FIELDS,
  nameToType,
  personFieldsOf,
  personName,
} from "../person-fields";

const SAVED = {
  firstName: "Anna",
  lastName: "Nowak",
  email: "anna@northwind.example",
  phone: null,
  street: "Lipowa 5",
  postalCode: "00-001",
  city: "Warszawa",
  country: "PL",
};

describe("the name of a person", () => {
  it.each([
    ["Anna", "Nowak", "Anna Nowak"],
    ["Anna", null, "Anna"],
    [null, "Nowak", "Nowak"],
    [null, null, null],
  ])("of %j and %j is %j", (firstName, lastName, name) => {
    expect(personName({ firstName, lastName })).toBe(name);
  });
});

describe("the name to type before the data is removed", () => {
  it.each([
    ["Anna", "Nowak", "Nowak"],
    ["Anna", null, "Anna"],
    [null, "Nowak", "Nowak"],
    [null, null, null],
  ])("of %j and %j is %j", (firstName, lastName, name) => {
    expect(nameToType({ firstName, lastName })).toBe(name);
  });
});

describe("the changed fields of a person", () => {
  it("are none for the same values", () => {
    expect(changedPersonFields(SAVED, { ...SAVED })).toEqual([]);
  });

  it("have a filled, a changed and an emptied field", () => {
    expect(changedPersonFields(SAVED, { ...SAVED, phone: "100" })).toEqual([
      "phone",
    ]);
    expect(changedPersonFields(SAVED, { ...SAVED, lastName: "NOWAK" })).toEqual(
      ["lastName"],
    );
    expect(changedPersonFields(SAVED, { ...SAVED, email: null })).toEqual([
      "email",
    ]);
  });

  it("are in the order of the fields, not of the input", () => {
    expect(
      changedPersonFields(SAVED, {
        country: null,
        city: "Sopot",
        postalCode: null,
        street: "Nowa 1",
        phone: "100",
        email: null,
        lastName: null,
        firstName: "Ewa",
      }),
    ).toEqual([
      "firstName",
      "lastName",
      "email",
      "phone",
      "street",
      "postalCode",
      "city",
      "country",
    ]);
  });

  it.each([
    ["street", { street: "Nowa 1" }],
    ["postalCode", { postalCode: null }],
    ["city", { city: "WARSZAWA" }],
    ["country", { country: "DE" }],
  ])("have only the %s when nothing else is different", (field, typed) => {
    expect(changedPersonFields(SAVED, { ...SAVED, ...typed })).toEqual([field]);
  });
});

describe("the personal fields", () => {
  it("are taken out of a record without anything else", () => {
    const record = { ...SAVED, id: "person-1", organizationId: "org-1" };

    expect(personFieldsOf(record)).toStrictEqual({
      firstName: "Anna",
      lastName: "Nowak",
      email: "anna@northwind.example",
      phone: null,
      street: "Lipowa 5",
      postalCode: "00-001",
      city: "Warszawa",
      country: "PL",
    });
  });

  it("are all empty after the removal", () => {
    expect(ERASED_PERSON_FIELDS).toStrictEqual({
      firstName: null,
      lastName: null,
      email: null,
      phone: null,
      street: null,
      postalCode: null,
      city: null,
      country: null,
    });
  });
});
