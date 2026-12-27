import { describe, expect, it } from "vitest";
import requestsModule from "../module";

describe("the requests module", () => {
  it("needs workflows and numbering and declares its commands", () => {
    expect(requestsModule).toMatchObject({
      key: "requests",
      requires: ["workflows", "numbering"],
      roles: ["owner", "admin", "member"],
      routePrefixes: ["/requests"],
      commands: [
        "requests.create",
        "requests.update",
        "requests.transition",
        "requests.archive",
        "requests.restore",
        "requests.delete",
      ],
    });
  });

  it.each([
    ["requests.set-number", ["owner", "admin"]],
    ["requests.submit", ["owner", "admin", "member"]],
    ["requests.approve", ["owner", "admin"]],
    ["requests.cancel", ["owner", "admin", "member"]],
    ["requests.archive", ["owner", "admin"]],
  ])("gives %s to %j by default", (permission, defaultRoles) => {
    expect(requestsModule.permissions).toMatchObject({
      [permission]: { defaultRoles },
    });
  });
});
