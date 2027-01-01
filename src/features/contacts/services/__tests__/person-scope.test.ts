import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      contacts: { permissions: { "contacts.view": ["owner", "admin"] } },
    },
    organizationRoles: {
      reader: {
        base: "member",
        label: { en: "Reader", pl: "Czytelnik" },
        permissions: ["contacts.view"],
      },
    },
  },
}));

import type { PersonContext } from "@/shared/lib/auth/data-scope";
import { personScope } from "../person-scope";

const ORGANIZATION = "0190a000-0000-7000-8000-00000000000a";
const MAREK = "0190a000-0000-7000-8000-0000000000a1";
const EWA = "0190a000-0000-7000-8000-0000000000a2";

const memberWithoutView: PersonContext = {
  userId: MAREK,
  organizationId: ORGANIZATION,
  userRole: "user",
  orgRole: "member",
  memberRole: "member",
};
const memberWithView: PersonContext = {
  userId: EWA,
  organizationId: ORGANIZATION,
  userRole: "user",
  orgRole: "member",
  memberRole: "reader",
};

describe("personScope", () => {
  it("narrows a member without contacts.view to the people of companies they own", () => {
    expect(
      personScope.where(memberWithoutView, { organizationId: ORGANIZATION }),
    ).toStrictEqual({
      AND: [
        { organizationId: "0190a000-0000-7000-8000-00000000000a" },
        {
          companies: {
            some: {
              company: { ownerId: "0190a000-0000-7000-8000-0000000000a1" },
            },
          },
        },
      ],
    });
  });

  it("adds no condition for a member with contacts.view", () => {
    expect(
      personScope.where(memberWithView, { organizationId: ORGANIZATION }),
    ).toStrictEqual({
      AND: [{ organizationId: "0190a000-0000-7000-8000-00000000000a" }],
    });
  });
});
