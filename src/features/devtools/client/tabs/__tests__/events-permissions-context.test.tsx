import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import { messagesForLocale } from "../../messages";
import { ContextTab } from "../context";
import { entry, installTabEnvironment, mountTab } from "./tabs-core-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

installTabEnvironment();

const row = (name: RegExp) => screen.getByRole("button", { name });

const eventData = (overrides: Record<string, unknown> = {}) => ({
  id: "0190a000-0000-7000-8000-000000000001",
  name: "users.invited",
  organizationId: "org-1",
  actorUserId: "user-1",
  serviceMode: false,
  payload: { email: "a@example.com" },
  depth: 0,
  rejected: null,
  subscribers: [
    { id: "audit.log", module: "audit-logs", durationMs: 2, outcome: "ok" },
    {
      id: "mail.welcome",
      module: "mail",
      durationMs: 5,
      outcome: "error",
      error: { name: "SmtpError", message: "connection refused" },
    },
  ],
  ...overrides,
});

describe("events tab", () => {
  it("shows the empty state", () => {
    mountTab("events", []);

    expect(screen.getByText("No events recorded")).toBeTruthy();
  });

  it("shows the empty state in Polish", () => {
    mountTab("events", [], { locale: "pl" });

    expect(screen.getByText("Brak zarejestrowanych zdarzeń")).toBeTruthy();
  });

  it("shows the subscriber summary in the row", () => {
    mountTab("events", [entry("event", eventData())]);

    const item = row(/users\.invited/);
    expect(within(item).getByText("2 subscribers, 1 failed")).toBeTruthy();
    expect(within(item).getByText("failed")).toBeTruthy();
  });

  it.each([
    ["en", 1, 1, "1 subscriber, 1 failed"],
    ["en", 3, 0, "3 subscribers, 0 failed"],
    ["pl", 1, 1, "1 subskrybent, 1 błąd"],
    ["pl", 2, 2, "2 subskrybentów, 2 błędy"],
    ["pl", 5, 5, "5 subskrybentów, 5 błędów"],
    ["pl", 4, 0, "4 subskrybentów, 0 błędów"],
  ])(
    "formats the subscriber summary in %s for %i subscribers and %i failed",
    (locale, total, failed, expected) => {
      const subscribers = Array.from({ length: total }, (_, index) => ({
        id: `sub.${index}`,
        module: "m",
        durationMs: 1,
        outcome: index < failed ? "error" : "ok",
        ...(index < failed ? { error: { name: "E", message: "x" } } : {}),
      }));
      mountTab("events", [entry("event", eventData({ subscribers }))], {
        locale,
      });

      expect(within(row(/users\.invited/)).getByText(expected)).toBeTruthy();
    },
  );

  it("lists each subscriber with outcome and error message in the details", () => {
    mountTab("events", [entry("event", eventData())]);

    fireEvent.click(row(/users\.invited/));

    const panel = screen.getByLabelText("Details");
    expect(within(panel).getByText("audit.log")).toBeTruthy();
    expect(within(panel).getByText("mail.welcome")).toBeTruthy();
    expect(within(panel).getByText("connection refused")).toBeTruthy();
  });

  it("shows the rejected badge for a rejected event", () => {
    mountTab("events", [
      entry(
        "event",
        eventData({ rejected: "invalid-payload", subscribers: [] }),
      ),
    ]);

    expect(within(row(/users\.invited/)).getByText("rejected")).toBeTruthy();
  });

  it("shows the rejected badge in Polish", () => {
    mountTab(
      "events",
      [
        entry(
          "event",
          eventData({ rejected: "invalid-payload", subscribers: [] }),
        ),
      ],
      { locale: "pl" },
    );

    expect(within(row(/users\.invited/)).getByText("odrzucone")).toBeTruthy();
  });

  it("hides events of other pages when this page only is on", () => {
    mountTab(
      "events",
      [
        entry("event", eventData(), { page: "/dashboard" }),
        entry("event", eventData({ name: "files.deleted" }), {
          page: "/files",
        }),
      ],
      { settings: { thisPageOnly: true } },
    );

    expect(screen.queryByRole("button", { name: /files\.deleted/ })).toBeNull();
    expect(row(/users\.invited/)).toBeTruthy();
  });
});

const permissionData = (overrides: Record<string, unknown> = {}) => ({
  source: "can",
  key: "uploads.delete-others",
  userRole: "user",
  orgRole: "member",
  allowed: false,
  reason: "default-roles",
  ...overrides,
});

describe("permissions tab", () => {
  it("shows the empty state", () => {
    mountTab("permissions", []);

    expect(screen.getByText("No permission checks recorded")).toBeTruthy();
  });

  it("shows a refused check as denied with the reason text", () => {
    mountTab("permissions", [entry("permission", permissionData())]);

    expect(
      within(row(/uploads\.delete-others/)).getByText("denied"),
    ).toBeTruthy();
    fireEvent.click(row(/uploads\.delete-others/));
    expect(
      within(screen.getByLabelText("Details")).getByText(
        "Decided by the default roles of this permission",
      ),
    ).toBeTruthy();
  });

  it("shows the denial reason in Polish", () => {
    mountTab("permissions", [entry("permission", permissionData())], {
      locale: "pl",
    });

    expect(
      within(row(/uploads\.delete-others/)).getByText("odmowa"),
    ).toBeTruthy();
    fireEvent.click(row(/uploads\.delete-others/));
    expect(
      within(screen.getByLabelText("Szczegóły")).getByText(
        "Decydują domyślne role tego uprawnienia",
      ),
    ).toBeTruthy();
  });

  it("shows a granted check as allowed and not denied", () => {
    mountTab("permissions", [
      entry(
        "permission",
        permissionData({ allowed: true, reason: "global-admin" }),
      ),
    ]);

    const item = row(/uploads\.delete-others/);
    expect(within(item).getByText("allowed")).toBeTruthy();
    expect(within(item).queryByText("denied")).toBeNull();
  });
});

const contextData = (overrides: Record<string, unknown> = {}) => ({
  outcome: "ok",
  userId: "user-1",
  organizationId: "org-1",
  orgRole: "owner",
  userRole: "user",
  serviceMode: true,
  ...overrides,
});

describe("context tab", () => {
  it("shows the empty state", () => {
    mountTab("context", []);

    expect(screen.getByText("No context recorded")).toBeTruthy();
  });

  it("shows the roles and service mode of the latest context entry", () => {
    mountTab("context", [
      entry("context", contextData({ orgRole: "member", serviceMode: false })),
      entry("context", contextData()),
    ]);

    const text = screen.getByRole("tabpanel").textContent ?? "";
    expect(text).toContain("orgRole");
    expect(text).toContain("owner");
    expect(text).toContain("userRole");
    expect(text).toContain("serviceMode");
    expect(text).toContain("yes");
    expect(text).not.toContain("member");
  });

  it("shows env presence as text badges, never a value", () => {
    const snapshot = {
      flags: { MULTI_ORG: true, AUTH_PUBLIC_SIGNUP: false },
      modules: [
        {
          env: [
            { name: "UPLOADS_BUCKET", present: true },
            { name: "UPLOADS_SECRET", present: false },
          ],
        },
      ],
    };

    render(
      <TestIntlProvider locale="en" messages={messagesForLocale("en")}>
        <ContextTab status="ready" snapshot={snapshot as never} />
      </TestIntlProvider>,
    );

    const present = screen.getByText("UPLOADS_BUCKET").closest("tr");
    const missing = screen.getByText("UPLOADS_SECRET").closest("tr");
    expect(within(present as HTMLElement).getByText("present")).toBeTruthy();
    expect(within(missing as HTMLElement).getByText("missing")).toBeTruthy();
  });

  it("labels env presence in Polish", () => {
    const snapshot = {
      flags: {},
      modules: [{ env: [{ name: "UPLOADS_BUCKET", present: true }] }],
    };

    render(
      <TestIntlProvider locale="pl" messages={messagesForLocale("pl")}>
        <ContextTab status="ready" snapshot={snapshot as never} />
      </TestIntlProvider>,
    );

    expect(screen.getByText("ustawiona")).toBeTruthy();
  });
});
