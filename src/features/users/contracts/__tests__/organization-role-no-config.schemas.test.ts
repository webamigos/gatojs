import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import { inviteUserSchema } from "../user-account.schemas";

function invite(role: string) {
  return inviteUserSchema.safeParse({
    name: "New User",
    email: "new@example.com",
    role,
  });
}

describe("inviteUserSchema without organization roles in the config", () => {
  it.each(["admin", "member"])("accepts %s as before", (role) => {
    expect(invite(role).data?.role).toBe(role);
  });

  it.each(["owner", "accountant"])(
    "refuses %s with the message users.role-not-assignable",
    (role) => {
      const result = invite(role);

      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe(
        "users.role-not-assignable",
      );
    },
  );
});
