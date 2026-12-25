import { describe, expect, it } from "vitest";
import requestsModule from "../module";

describe("the requests module", () => {
  it("needs numbering and declares its command", () => {
    expect(requestsModule).toMatchObject({
      key: "requests",
      requires: ["numbering"],
      roles: ["owner", "admin", "member"],
      routePrefixes: ["/requests"],
      commands: ["requests.create"],
    });
  });

  it("lets owners and admins set a number by default, not members", () => {
    expect(requestsModule.permissions).toMatchObject({
      "requests.set-number": { defaultRoles: ["owner", "admin"] },
    });
  });
});
