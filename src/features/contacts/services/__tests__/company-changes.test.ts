import { describe, expect, it } from "vitest";
import { changedCompanyFields } from "../company-changes";

const SAVED = {
  name: "Northwind",
  country: "PL",
  identifierType: "other",
  identifierValue: "ABC/1",
  street: null,
  postalCode: null,
  city: "Gdynia",
  email: null,
  phone: null,
  website: null,
  ownerId: null,
  groupId: null,
};

describe("the changed fields of a company", () => {
  it("are none when nothing was typed or the values are the same", () => {
    expect(changedCompanyFields(SAVED, {})).toEqual([]);
    expect(changedCompanyFields(SAVED, { ...SAVED })).toEqual([]);
    expect(changedCompanyFields(SAVED, { city: undefined })).toEqual([]);
  });

  it("have a filled, a changed and an emptied field", () => {
    expect(changedCompanyFields(SAVED, { street: "Portowa 1" })).toEqual([
      "street",
    ]);
    expect(changedCompanyFields(SAVED, { city: "Sopot" })).toEqual(["city"]);
    expect(changedCompanyFields(SAVED, { city: null })).toEqual(["city"]);
  });

  it("see a difference in the size of letters", () => {
    expect(changedCompanyFields(SAVED, { name: "NORTHWIND" })).toEqual([
      "name",
    ]);
  });

  it("are in the order of the fields, not of the input", () => {
    expect(
      changedCompanyFields(SAVED, {
        groupId: "0190a000-0000-7000-8000-0000000000a1",
        ownerId: "0190a000-0000-7000-8000-0000000000e1",
        website: "https://northwind.example",
        phone: "1",
        email: "office@northwind.example",
        city: "Sopot",
        postalCode: "81-350",
        street: "Portowa 1",
        identifierValue: null,
        identifierType: null,
        country: "DE",
        name: "Contoso",
      }),
    ).toEqual([
      "name",
      "country",
      "identifierType",
      "identifierValue",
      "street",
      "postalCode",
      "city",
      "email",
      "phone",
      "website",
      "ownerId",
      "groupId",
    ]);
  });

  it("have only fields of a company", () => {
    const typed = { city: "Sopot", version: "2027-03-01T10:00:00.000Z" };

    expect(changedCompanyFields(SAVED, typed)).toEqual(["city"]);
  });
});
