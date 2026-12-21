import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { entry, installTabEnvironment, mountTab } from "./tabs-core-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

installTabEnvironment();

const permissionData = (overrides: Record<string, unknown> = {}) => ({
  source: "can",
  key: "uploads.delete-others",
  userRole: "user",
  orgRole: "member",
  memberRole: "accountant",
  allowed: true,
  reason: "role-grant",
  ...overrides,
});

const openDetails = (label: string) => {
  fireEvent.click(
    screen.getByRole("button", { name: /uploads\.delete-others/ }),
  );
  return within(screen.getByLabelText(label));
};

describe("permissions tab role grants", () => {
  it("explains a role-grant check and names the member role", () => {
    mountTab("permissions", [entry("permission", permissionData())]);

    const details = openDetails("Details");
    expect(details.getByText("Granted by the member's role")).toBeTruthy();
    expect(details.getByText("Member role")).toBeTruthy();
    expect(details.getByText("accountant")).toBeTruthy();
  });

  it("explains a role-grant check and names the member role in Polish", () => {
    mountTab("permissions", [entry("permission", permissionData())], {
      locale: "pl",
    });

    const details = openDetails("Szczegóły");
    expect(details.getByText("Nadane przez rolę członka")).toBeTruthy();
    expect(details.getByText("Rola członka")).toBeTruthy();
    expect(details.getByText("accountant")).toBeTruthy();
  });

  it("explains an allowed default-roles check as decided by the default roles", () => {
    mountTab("permissions", [
      entry(
        "permission",
        permissionData({
          memberRole: "admin",
          orgRole: "admin",
          reason: "default-roles",
        }),
      ),
    ]);

    expect(
      openDetails("Details").getByText(
        "Decided by the default roles of this permission",
      ),
    ).toBeTruthy();
  });

  it("explains an allowed default-roles check in Polish", () => {
    mountTab(
      "permissions",
      [
        entry(
          "permission",
          permissionData({
            memberRole: "admin",
            orgRole: "admin",
            reason: "default-roles",
          }),
        ),
      ],
      { locale: "pl" },
    );

    expect(
      openDetails("Szczegóły").getByText(
        "Decydują domyślne role tego uprawnienia",
      ),
    ).toBeTruthy();
  });

  it("hides the member role line when the entry has a null member role", () => {
    mountTab("permissions", [
      entry(
        "permission",
        permissionData({
          memberRole: null,
          orgRole: "admin",
          reason: "default-roles",
        }),
      ),
    ]);

    expect(openDetails("Details").queryByText("Member role")).toBeNull();
  });

  it("hides the member role line when the entry has no member role field", () => {
    mountTab(
      "permissions",
      [
        entry("permission", {
          source: "can",
          key: "uploads.delete-others",
          userRole: "user",
          orgRole: "admin",
          allowed: true,
          reason: "default-roles",
        }),
      ],
      { locale: "pl" },
    );

    expect(openDetails("Szczegóły").queryByText("Rola członka")).toBeNull();
  });
});
