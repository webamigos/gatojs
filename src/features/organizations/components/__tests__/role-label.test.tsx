import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { renderHook } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { buildRoleCatalog } from "@/shared/lib/auth/role-catalog";
import organizationsEn from "../../i18n/en.json";
import organizationsPl from "../../i18n/pl.json";

vi.mock("@/gato.config", async () => ({
  default: (await import("@/test/fixtures/organization-roles"))
    .ROLES_OF_F_ON_CORE,
}));
vi.mock("@/modules.data.generated", async () => {
  const fixture = await import("@/test/fixtures/organization-roles");
  return { modules: fixture.coreModulesUnder(fixture.ROLES_OF_F_ON_CORE) };
});

import { roleLabel } from "../role-label";
import { useRoleLabel } from "../use-role-label";

const MESSAGES = {
  en: { ...coreEn, organizations: organizationsEn },
  pl: { ...corePl, organizations: organizationsPl },
};

const DECLARED_NAMES = [
  "owner",
  "admin",
  "member",
  "accountant",
  "office-admin",
  "files-admin",
  "trusted-admin",
];

function labelIn(locale: "en" | "pl") {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      {children}
    </TestIntlProvider>
  );
  return renderHook(() => useRoleLabel(), { wrapper }).result.current;
}

describe("useRoleLabel", () => {
  it.each([
    ["owner", "Owner"],
    ["admin", "Admin"],
    ["member", "Member"],
    ["accountant", "Accountant"],
    ["office-admin", "Office admin"],
    ["files-admin", "Files admin"],
    ["trusted-admin", "Trusted admin"],
  ])("labels %s as %s in en", (role, expected) => {
    expect(labelIn("en")(role)).toBe(expected);
  });

  it.each([
    ["owner", "Właściciel"],
    ["admin", "Administrator"],
    ["member", "Członek"],
    ["accountant", "Księgowy"],
    ["office-admin", "Administrator biura"],
    ["files-admin", "Administrator plików"],
    ["trusted-admin", "Zaufany administrator"],
  ])("labels %s as %s in pl", (role, expected) => {
    expect(labelIn("pl")(role)).toBe(expected);
  });

  it("labels a removed role with the fallback text in en", () => {
    expect(labelIn("en")("gone")).toBe("gone (removed role, acts as Member)");
  });

  it("labels a removed role with the fallback text in pl", () => {
    expect(labelIn("pl")("gone")).toBe(
      "gone (usunięta rola, działa jak Członek)",
    );
  });

  test.prop(
    [
      fc
        .string({ minLength: 1, maxLength: 40 })
        .filter((name) => !DECLARED_NAMES.includes(name)),
    ],
    { numRuns: 50 },
  )(
    "any undeclared role name keeps its stored name and the fallback text",
    (name) => {
      expect(labelIn("en")(name)).toBe(
        `${name} (removed role, acts as Member)`,
      );
    },
  );
});

describe("roleLabel", () => {
  const catalog = buildRoleCatalog({
    config: {
      organizationRoles: {
        auditor: {
          base: "member",
          label: { pl: "Audytor" },
          permissions: [],
        },
        accountant: {
          base: "member",
          label: { en: "Accountant", pl: "Księgowy" },
          permissions: [],
        },
      },
    },
    modules: [],
  });
  const unusedTranslator = () => "translator was called";

  it("uses the label of the request locale when the role declares one", () => {
    expect(
      roleLabel({
        role: "accountant",
        locale: "en",
        defaultLocale: "pl",
        catalog,
        t: unusedTranslator,
      }),
    ).toBe("Accountant");
  });

  it("falls back to the label of the default locale", () => {
    expect(
      roleLabel({
        role: "auditor",
        locale: "en",
        defaultLocale: "pl",
        catalog,
        t: unusedTranslator,
      }),
    ).toBe("Audytor");
  });
});
