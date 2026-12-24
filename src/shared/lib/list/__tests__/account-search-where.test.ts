import { describe, expect, it } from "vitest";
import { accountSearchWhere } from "../account-search-where";

describe("accountSearchWhere", () => {
  it("looks for the text in the name or in the email, in any case", () => {
    expect(accountSearchWhere("Nowak")).toEqual({
      OR: [
        { name: { contains: "Nowak", mode: "insensitive" } },
        { email: { contains: "Nowak", mode: "insensitive" } },
      ],
    });
  });

  it("reads wildcards as plain text in the name and in the email", () => {
    expect(accountSearchWhere("50%_\\")).toEqual({
      OR: [
        { name: { contains: "50\\%\\_\\\\", mode: "insensitive" } },
        { email: { contains: "50\\%\\_\\\\", mode: "insensitive" } },
      ],
    });
  });
});
