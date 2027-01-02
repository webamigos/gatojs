import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { senderName, splitName } from "../inquiry-sender";

it("a sender is called by the name", () => {
  expect(senderName({ name: "Anna Nowak", email: "anna@example.com" })).toBe(
    "Anna Nowak",
  );
});

it("a sender without a name is called by the email", () => {
  expect(senderName({ name: null, email: "anna@example.com" })).toBe(
    "anna@example.com",
  );
});

it("a sender whose personal data was removed has no name", () => {
  expect(senderName({ name: null, email: null })).toBeNull();
});

describe("a typed name divided into two", () => {
  it.each([
    ["Anna Nowak", "Anna", "Nowak"],
    ["Anna Maria Nowak", "Anna Maria", "Nowak"],
    ["Nowak", "", "Nowak"],
    ["Anna Nowak-Lis", "Anna", "Nowak-Lis"],
    ["  Anna \t Maria \n Nowak ", "Anna Maria", "Nowak"],
    ["", "", ""],
    ["   ", "", ""],
    [null, "", ""],
  ])(
    "%j has the first name %j and the last name %j",
    (name, firstName, lastName) => {
      expect(splitName(name)).toEqual({ firstName, lastName });
    },
  );

  const word = fc.stringMatching(/^[a-zA-Ząćęłńóśźż'-]{1,12}$/);

  test.prop([fc.array(word, { minLength: 2, maxLength: 6 })])(
    "keeps every word in its order, with only the last one in the last name",
    (words) => {
      const { firstName, lastName } = splitName(words.join("  "));

      expect(lastName).not.toMatch(/\s/);
      expect(`${firstName} ${lastName}`.split(" ")).toEqual(words);
    },
  );
});
