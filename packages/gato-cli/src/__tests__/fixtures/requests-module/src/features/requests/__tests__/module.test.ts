import { describe, expect, it } from "vitest";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";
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
    ["requests.approve-department", ["owner", "admin"]],
    ["requests.approve-finance", ["owner", "admin"]],
    ["requests.mark-paid", ["owner", "admin"]],
    ["requests.cancel", ["owner", "admin", "member"]],
    ["requests.archive", ["owner", "admin"]],
  ])("gives %s to %j by default", (permission, defaultRoles) => {
    expect(requestsModule.permissions).toMatchObject({
      [permission]: { defaultRoles },
    });
  });

  it("has different texts for the two approvals in both languages", () => {
    expect(requestsModule.permissions).toMatchObject({
      "requests.approve-department": {
        labelKey: "permission-approve-department",
      },
      "requests.approve-finance": { labelKey: "permission-approve-finance" },
    });
    expect(en).toMatchObject({
      "field-amount": "Amount",
      "permission-approve-department": "Approve requests for the department",
      "permission-approve-finance": "Approve requests for finance",
    });
    expect(pl).toMatchObject({
      "field-amount": "Kwota",
      "permission-approve-department":
        "Zatwierdzanie wniosków w imieniu działu",
      "permission-approve-finance": "Zatwierdzanie wniosków w imieniu finansów",
    });
  });
});
