// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    modules: { requests: { enabled: false }, reports: { enabled: true } },
  },
}));
vi.mock("@/modules.data.generated", () => ({ modules: [] }));

import { defineDataScope } from "../data-scope";
import { UnknownPermissionError } from "../permissions";

const ORG_A = "0190a000-0000-7000-8000-00000000000a";
const MAREK = "0190a000-0000-7000-8000-0000000000a2";

const scopeOf = (everyRecord: string) =>
  defineDataScope({
    model: "Invitation",
    everyRecord,
    own: ({ userId }) => ({ inviterId: userId }),
  });

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("a data scope with a permission of a disabled module", () => {
  it("does not stop the app when the definition loads", () => {
    expect(scopeOf("requests.view-all").model).toBe("Invitation");
  });

  it.each(["user", "admin"] as const)(
    "gives no condition to an owner with the global role %s",
    (userRole) => {
      const scope = scopeOf("requests.view-all");

      const error = thrownBy(() =>
        scope.where(
          {
            userId: MAREK,
            organizationId: ORG_A,
            userRole,
            orgRole: "owner",
            memberRole: "owner",
          },
          { organizationId: ORG_A },
        ),
      );

      expect(error).toBeInstanceOf(UnknownPermissionError);
      expect(error).toMatchObject({
        name: "UnknownPermissionError",
        message: "unknown permission: requests.view-all",
      });
    },
  );

  it.each([
    [
      "an enabled module",
      "reports.view-all",
      "unknown permission: reports.view-all",
    ],
    [
      "a module that is not configured",
      "requestz.view-all",
      "unknown permission: requestz.view-all",
    ],
    ["no module", "view-all", "unknown permission: view-all"],
    ["no name", "", "unknown permission: "],
  ])(
    "does not excuse an unknown permission of %s",
    (_name, everyRecord, message) => {
      const error = thrownBy(() => scopeOf(everyRecord));

      expect(error).toBeInstanceOf(UnknownPermissionError);
      expect(error).toMatchObject({ name: "UnknownPermissionError", message });
    },
  );
});
