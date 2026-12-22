import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import auditLogsEn from "../../i18n/en.json";
import auditLogsPl from "../../i18n/pl.json";

vi.mock("@/i18n/routing", () => ({
  Link: ({
    href,
    children,
    ...props
  }: React.ComponentProps<"a"> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { AuditLogTabs } from "../audit-log-tabs";

function renderTabs(locale: "en" | "pl", active: "organization" | "accounts") {
  return render(
    <TestIntlProvider
      locale={locale}
      messages={{ "audit-logs": locale === "en" ? auditLogsEn : auditLogsPl }}
    >
      <AuditLogTabs active={active} />
    </TestIntlProvider>,
  );
}

describe("AuditLogTabs", () => {
  it.each([
    ["en", "Organization", "Accounts"],
    ["pl", "Organizacja", "Konta"],
  ] as const)(
    "links to both views in %s as %s and %s",
    (locale, organization, accounts) => {
      renderTabs(locale, "organization");

      expect(screen.getAllByRole("link")).toHaveLength(2);
      expect(screen.getByRole("link", { name: organization })).toHaveAttribute(
        "href",
        "/audit-log",
      );
      expect(screen.getByRole("link", { name: accounts })).toHaveAttribute(
        "href",
        "/audit-log?tab=accounts",
      );
    },
  );

  it("marks only the organization link as current on the organization view", () => {
    renderTabs("en", "organization");

    expect(screen.getByRole("link", { name: "Organization" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Accounts" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("marks only the accounts link as current on the accounts view", () => {
    renderTabs("en", "accounts");

    expect(screen.getByRole("link", { name: "Accounts" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      screen.getByRole("link", { name: "Organization" }),
    ).not.toHaveAttribute("aria-current");
  });
});
