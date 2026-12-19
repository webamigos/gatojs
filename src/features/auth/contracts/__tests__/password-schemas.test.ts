import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  changePasswordSchema,
  initialAccountSchema,
  passwordSchemas,
  resetPasswordSchema,
  signUpSchema,
} from "../auth.schemas";

const identity = { name: "Ada", email: "ada@example.com" };

function failedPaths(result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[] }[] };
}): string[] {
  return result.error?.issues.map((issue) => issue.path.join(".")) ?? [];
}

describe("passwordSchemas(12).signUpSchema", () => {
  const { signUpSchema: schema } = passwordSchemas(12);

  it("refuses an 11-character password on the password field", () => {
    const result = schema.safeParse({ ...identity, password: "elevenchars" });

    expect(result.success).toBe(false);
    expect(failedPaths(result)).toEqual(["password"]);
  });

  it("accepts a 12-character password", () => {
    expect(
      schema.safeParse({ ...identity, password: "twelve chars" }).success,
    ).toBe(true);
  });

  it("still refuses an invalid email next to a long enough password", () => {
    const result = schema.safeParse({
      name: "Ada",
      email: "not-an-email",
      password: "twelve chars",
    });

    expect(failedPaths(result)).toEqual(["email"]);
  });
});

describe("passwordSchemas(8).signUpSchema", () => {
  const { signUpSchema: schema } = passwordSchemas(8);

  it("refuses a 7-character password", () => {
    expect(schema.safeParse({ ...identity, password: "seven77" }).success).toBe(
      false,
    );
  });

  it("accepts an 8-character password", () => {
    expect(
      schema.safeParse({ ...identity, password: "eight888" }).success,
    ).toBe(true);
  });
});

describe("passwordSchemas(12).resetPasswordSchema", () => {
  const { resetPasswordSchema: schema } = passwordSchemas(12);

  it("refuses matching 11-character passwords on the password field", () => {
    const result = schema.safeParse({
      password: "elevenchars",
      confirm: "elevenchars",
    });

    expect(result.success).toBe(false);
    expect(failedPaths(result)).toContain("password");
  });

  it("accepts matching 12-character passwords", () => {
    expect(
      schema.safeParse({ password: "twelve chars", confirm: "twelve chars" })
        .success,
    ).toBe(true);
  });

  it("refuses a 12-character password confirmed with an 11-character one", () => {
    const result = schema.safeParse({
      password: "twelve chars",
      confirm: "elevenchars",
    });

    expect(result.success).toBe(false);
    expect(failedPaths(result)).toContain("confirm");
  });

  it("reports passwords_mismatch on confirm for two different 12-character passwords", () => {
    const result = schema.safeParse({
      password: "twelve chars",
      confirm: "twelve charz",
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ["confirm"],
        message: "passwords_mismatch",
      }),
    ]);
  });
});

describe("passwordSchemas(12).changePasswordSchema", () => {
  const { changePasswordSchema: schema } = passwordSchemas(12);

  it("refuses an 11-character new password on newPassword", () => {
    const result = schema.safeParse({
      currentPassword: "x",
      newPassword: "elevenchars",
      confirmPassword: "elevenchars",
    });

    expect(result.success).toBe(false);
    expect(failedPaths(result)).toContain("newPassword");
  });

  it("accepts matching 12-character new passwords", () => {
    expect(
      schema.safeParse({
        currentPassword: "x",
        newPassword: "twelve chars",
        confirmPassword: "twelve chars",
      }).success,
    ).toBe(true);
  });

  it("does not apply the minimum to the current password", () => {
    expect(
      schema.safeParse({
        currentPassword: "old",
        newPassword: "twelve chars",
        confirmPassword: "twelve chars",
      }).success,
    ).toBe(true);
  });

  it("reports passwords_mismatch on confirmPassword for two different 12-character passwords", () => {
    const result = schema.safeParse({
      currentPassword: "x",
      newPassword: "twelve chars",
      confirmPassword: "twelve charz",
    });

    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ["confirmPassword"],
        message: "passwords_mismatch",
      }),
    ]);
  });
});

describe("passwordSchemas(12).initialAccountSchema", () => {
  const { initialAccountSchema: schema } = passwordSchemas(12);

  it("refuses matching 11-character passwords", () => {
    expect(
      schema.safeParse({
        ...identity,
        password: "elevenchars",
        confirmPassword: "elevenchars",
      }).success,
    ).toBe(false);
  });

  it("accepts matching 12-character passwords", () => {
    expect(
      schema.safeParse({
        ...identity,
        password: "twelve chars",
        confirmPassword: "twelve chars",
      }).success,
    ).toBe(true);
  });

  it("refuses differing passwords with the mismatch message on confirmPassword", () => {
    const result = schema.safeParse({
      ...identity,
      password: "twelve chars",
      confirmPassword: "twelve chaRs",
    });

    expect(result.success).toBe(false);
    expect(
      result.error?.issues.map((issue) => ({
        path: issue.path,
        message: issue.message,
      })),
    ).toEqual([{ path: ["confirmPassword"], message: "passwords_mismatch" }]);
  });
});

describe("exported schemas built from the default configuration", () => {
  it("signUpSchema refuses 7 characters and accepts 8", () => {
    expect(
      signUpSchema.safeParse({ ...identity, password: "seven77" }).success,
    ).toBe(false);
    expect(
      signUpSchema.safeParse({ ...identity, password: "eight888" }).success,
    ).toBe(true);
  });

  it("resetPasswordSchema refuses 7 characters and accepts 8", () => {
    expect(
      resetPasswordSchema.safeParse({ password: "seven77", confirm: "seven77" })
        .success,
    ).toBe(false);
    expect(
      resetPasswordSchema.safeParse({
        password: "eight888",
        confirm: "eight888",
      }).success,
    ).toBe(true);
  });

  it("changePasswordSchema refuses a 7-character new password and accepts 8", () => {
    expect(
      changePasswordSchema.safeParse({
        currentPassword: "x",
        newPassword: "seven77",
        confirmPassword: "seven77",
      }).success,
    ).toBe(false);
    expect(
      changePasswordSchema.safeParse({
        currentPassword: "x",
        newPassword: "eight888",
        confirmPassword: "eight888",
      }).success,
    ).toBe(true);
  });

  it("initialAccountSchema refuses 7 characters and accepts 8", () => {
    expect(
      initialAccountSchema.safeParse({
        ...identity,
        password: "seven77",
        confirmPassword: "seven77",
      }).success,
    ).toBe(false);
    expect(
      initialAccountSchema.safeParse({
        ...identity,
        password: "eight888",
        confirmPassword: "eight888",
      }).success,
    ).toBe(true);
  });
});

describe("password length boundary for every allowed minimum", () => {
  test.prop([fc.integer({ min: 8, max: 128 })])(
    "a password one character short is refused by every schema",
    (min) => {
      const short = "a".repeat(min - 1);
      const schemas = passwordSchemas(min);

      expect(
        schemas.signUpSchema.safeParse({ ...identity, password: short })
          .success,
      ).toBe(false);
      expect(
        schemas.resetPasswordSchema.safeParse({
          password: short,
          confirm: short,
        }).success,
      ).toBe(false);
      expect(
        schemas.changePasswordSchema.safeParse({
          currentPassword: "x",
          newPassword: short,
          confirmPassword: short,
        }).success,
      ).toBe(false);
      expect(
        schemas.initialAccountSchema.safeParse({
          ...identity,
          password: short,
          confirmPassword: short,
        }).success,
      ).toBe(false);
    },
  );

  test.prop([fc.integer({ min: 8, max: 128 })])(
    "a password of exactly the minimum is accepted by every schema",
    (min) => {
      const exact = "a".repeat(min);
      const schemas = passwordSchemas(min);

      expect(
        schemas.signUpSchema.safeParse({ ...identity, password: exact })
          .success,
      ).toBe(true);
      expect(
        schemas.resetPasswordSchema.safeParse({
          password: exact,
          confirm: exact,
        }).success,
      ).toBe(true);
      expect(
        schemas.changePasswordSchema.safeParse({
          currentPassword: "x",
          newPassword: exact,
          confirmPassword: exact,
        }).success,
      ).toBe(true);
      expect(
        schemas.initialAccountSchema.safeParse({
          ...identity,
          password: exact,
          confirmPassword: exact,
        }).success,
      ).toBe(true);
    },
  );
});
