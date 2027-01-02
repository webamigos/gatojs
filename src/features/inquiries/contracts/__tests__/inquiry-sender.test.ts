import { expect, it } from "vitest";
import { senderName } from "../inquiry-sender";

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
