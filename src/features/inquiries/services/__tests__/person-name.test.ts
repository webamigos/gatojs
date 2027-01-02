import { expect, it } from "vitest";
import { nameOfPerson } from "../person-name";

it.each([
  ["Anna", "Nowak", "Anna Nowak"],
  ["Anna", null, "Anna"],
  [null, "Nowak", "Nowak"],
  [null, null, ""],
])("a person called %j and %j is shown as %j", (firstName, lastName, name) => {
  expect(nameOfPerson({ firstName, lastName })).toBe(name);
});
