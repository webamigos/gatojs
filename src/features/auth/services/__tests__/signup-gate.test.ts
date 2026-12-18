import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));

import * as signupGate from "../signup-gate";

const { readBodyString } = signupGate;

describe("signup-gate exports", () => {
  it("no longer exports enforceSignupPolicy: the gate runs in the user creation hook", () => {
    expect(signupGate).not.toHaveProperty("enforceSignupPolicy");
  });
});

describe("readBodyString", () => {
  it("zwraca niepusty napis", () => {
    expect(readBodyString({ email: "a@b.pl" }, "email")).toBe("a@b.pl");
  });

  it.each([
    [{ email: "" }],
    [{ email: 5 }],
    [{ email: { equals: "a@b.pl" } }],
    [{ email: ["a@b.pl"] }],
    [{ email: null }],
    [{}],
    [null],
    ["email"],
  ])("body %j → undefined", (body) => {
    expect(readBodyString(body, "email")).toBeUndefined();
  });

  it.each([["toString"], ["constructor"], ["__proto__"]])(
    "nie czyta odziedziczonego klucza %s",
    (key) => {
      expect(readBodyString({}, key)).toBeUndefined();
    },
  );
});
