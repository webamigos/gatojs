import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import clientEn from "@/features/devtools/client/messages/en.json";
import clientPl from "@/features/devtools/client/messages/pl.json";
import devtoolsEn from "@/features/devtools/i18n/en.json";
import devtoolsPl from "@/features/devtools/i18n/pl.json";
import type {
  DevtoolsEntry,
  ServiceCallEntryData,
} from "@/shared/lib/devtools/kinds";
import { TestIntlProvider } from "@/test/intl";
import ServicesTab from "../services-tab";

function serviceData(
  overrides: Partial<ServiceCallEntryData> = {},
): ServiceCallEntryData {
  return {
    service: "reports",
    method: "GET",
    path: "/v1/reports/{reportId}",
    status: 200,
    code: null,
    problem: null,
    attempts: 1,
    durationMs: 12,
    requestId: "request-a",
    organizationId: "org-a",
    actorUserId: "user-a",
    ...overrides,
  };
}

function serviceEntry(seq: number, data: unknown): DevtoolsEntry {
  return {
    seq,
    at: "2026-12-22T09:00:00.000Z",
    session: "s1",
    requestId: "r1",
    page: "/en/dashboard",
    kind: "devtools.service-call",
    module: "devtools",
    durationMs: null,
    data,
  };
}

function view(entries: DevtoolsEntry[], locale: "en" | "pl" = "en") {
  const messages =
    locale === "en"
      ? { ...clientEn, devtools: devtoolsEn }
      : { ...clientPl, devtools: devtoolsPl };
  return (
    <TestIntlProvider locale={locale} messages={messages}>
      <ServicesTab entries={entries} snapshot={null} />
    </TestIntlProvider>
  );
}

describe("Services tab rows", () => {
  it("shows what was called, how it ended and for whom", () => {
    render(
      view([
        serviceEntry(
          1,
          serviceData({ status: 201, attempts: 3, durationMs: 1234 }),
        ),
      ]),
    );

    const row = screen.getByRole("listitem");
    expect(row).toHaveTextContent("reports");
    expect(row).toHaveTextContent("GET");
    expect(row).toHaveTextContent("/v1/reports/{reportId}");
    expect(row).toHaveTextContent("201");
    expect(row).toHaveTextContent("Attempts: 3");
    expect(row).toHaveTextContent("1234 ms");
    expect(row).toHaveTextContent("Organization: org-a");
    expect(row).toHaveTextContent("User: user-a");
    expect(row).toHaveTextContent("Request: request-a");
  });

  it("lists one item per call, the newest first", () => {
    render(
      view([
        serviceEntry(1, serviceData({ path: "/v1/first" })),
        serviceEntry(2, serviceData({ path: "/v1/second" })),
      ]),
    );

    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("/v1/second");
    expect(rows[1]).toHaveTextContent("/v1/first");
  });

  it("shows the error code of a failed call in an alert, next to its status", () => {
    render(
      view([
        serviceEntry(
          1,
          serviceData({ status: 429, code: "core.external-busy" }),
        ),
      ]),
    );

    expect(screen.getByRole("alert").textContent).toBe("core.external-busy");
    expect(screen.getByRole("listitem")).toHaveTextContent("429");
  });

  it("shows the problem next to the code in the alert", () => {
    render(
      view([
        serviceEntry(
          1,
          serviceData({
            status: null,
            code: "core.external-unavailable",
            problem: "not-configured",
          }),
        ),
      ]),
    );

    expect(screen.getByRole("alert").textContent).toMatch(
      /^core\.external-unavailable\W+not-configured$/,
    );
  });

  it("ends the heading of a call without a status with the path", () => {
    render(
      view([
        serviceEntry(
          1,
          serviceData({
            status: null,
            code: "core.external-unavailable",
            problem: "not-configured",
          }),
        ),
      ]),
    );

    expect(screen.getByText(/^reports · GET/).textContent).toBe(
      "reports · GET /v1/reports/{reportId}",
    );
  });

  it("shows no alert for a successful call", () => {
    render(view([serviceEntry(1, serviceData())]));

    expect(screen.getByRole("listitem")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not print missing values", () => {
    const { container } = render(
      view([
        serviceEntry(
          1,
          serviceData({
            status: null,
            code: "core.external-unavailable",
            attempts: 0,
            requestId: null,
            organizationId: null,
            actorUserId: null,
          }),
        ),
      ]),
    );

    expect(screen.getByRole("listitem")).toHaveTextContent("Attempts: 0");
    expect(container.textContent).not.toMatch(/null|undefined/);
    expect(container.textContent).not.toMatch(/Organization|User|Request/);
  });

  it("replaces the rows when it gets other entries", () => {
    const { rerender } = render(
      view([serviceEntry(1, serviceData({ path: "/v1/old" }))]),
    );

    rerender(view([serviceEntry(2, serviceData({ path: "/v1/new" }))]));

    expect(screen.getByRole("listitem")).toHaveTextContent("/v1/new");
    expect(screen.queryByText(/\/v1\/old/)).toBeNull();
  });
});

describe("Services tab and the caller", () => {
  it.each([
    ["en", "System call"],
    ["pl", "Wywołanie systemowe"],
  ] as const)("marks a system call in %s", (locale, text) => {
    render(
      view(
        [
          serviceEntry(
            1,
            serviceData({ organizationId: null, actorUserId: null }),
          ),
        ],
        locale,
      ),
    );

    expect(screen.getByRole("listitem")).toHaveTextContent(text);
  });

  it("does not mark a call of a user as a system call", () => {
    render(view([serviceEntry(1, serviceData())]));

    expect(screen.getByRole("listitem")).not.toHaveTextContent("System call");
  });

  it("shows the organization of a call without a user, not a system call", () => {
    render(view([serviceEntry(1, serviceData({ actorUserId: null }))]));

    const row = screen.getByRole("listitem");
    expect(row).toHaveTextContent("Organization: org-a");
    expect(row).toHaveTextContent("Request: request-a");
    expect(row).not.toHaveTextContent("User");
    expect(row).not.toHaveTextContent("System call");
    expect(row).not.toHaveTextContent("null");
  });

  it("keeps the label of the request of a system call", () => {
    render(
      view([
        serviceEntry(
          1,
          serviceData({ organizationId: null, actorUserId: null }),
        ),
      ]),
    );

    const row = screen.getByRole("listitem");
    expect(row).toHaveTextContent("Request: request-a");
    expect(row).not.toHaveTextContent(/Organization|User/);
  });

  it("labels the attempts and the ids in Polish", () => {
    render(view([serviceEntry(1, serviceData({ attempts: 2 }))], "pl"));

    const row = screen.getByRole("listitem");
    expect(row).toHaveTextContent("Próby: 2");
    expect(row).toHaveTextContent("Organizacja: org-a");
    expect(row).toHaveTextContent("Użytkownik: user-a");
    expect(row).toHaveTextContent("Żądanie: request-a");
  });
});

describe("Services tab empty state", () => {
  it.each([
    ["en", "No service calls in this request"],
    ["pl", "Brak wywołań usług w tym żądaniu"],
  ] as const)("says in %s that there was no call", (locale, text) => {
    render(view([], locale));

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("is shown when no entry holds a service call", () => {
    render(view([serviceEntry(1, null), serviceEntry(2, "x")]));

    expect(
      screen.getByText("No service calls in this request"),
    ).toBeInTheDocument();
  });

  it("is not shown when one of the entries is a service call", () => {
    render(view([serviceEntry(1, null), serviceEntry(2, serviceData())]));

    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText("No service calls in this request")).toBeNull();
  });
});
