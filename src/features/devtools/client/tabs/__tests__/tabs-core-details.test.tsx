import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import { devtoolsEntryStore } from "../../entry-store-instance";
import { messagesForLocale } from "../../messages";
import { ContextTab } from "../context";
import {
  commandData,
  entry,
  installTabEnvironment,
  mountTab,
} from "./tabs-core-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

installTabEnvironment();

const row = (name: RegExp) => screen.getByRole("button", { name });
const rows = () =>
  screen
    .getAllByRole("button")
    .filter(
      (button) =>
        button.hasAttribute("aria-pressed") &&
        !button.hasAttribute("aria-label"),
    );
const detailsIn = (label: string) => screen.getByLabelText(label);
const items = (label: string) =>
  within(detailsIn(label))
    .getAllByRole("listitem")
    .map((item) => item.textContent);

const eventData = (overrides: Record<string, unknown> = {}) => ({
  id: "0190a000-0000-7000-8000-000000000001",
  name: "users.invited",
  organizationId: "org-1",
  actorUserId: "user-1",
  serviceMode: false,
  payload: {},
  depth: 0,
  rejected: null,
  subscribers: [],
  ...overrides,
});

const permissionData = (overrides: Record<string, unknown> = {}) => ({
  source: "canAccessModule",
  key: "uploads.delete-others",
  userRole: "user",
  orgRole: "member",
  allowed: false,
  reason: "default-roles",
  ...overrides,
});

describe("entry browser", () => {
  it("lists the newest entry first", () => {
    mountTab("commands", [
      entry("command", commandData({ key: "first.one" })),
      entry("command", commandData({ key: "second.two" })),
      entry("command", commandData({ key: "third.three" })),
    ]);

    expect(rows().map((button) => button.textContent)).toEqual([
      expect.stringContaining("third.three"),
      expect.stringContaining("second.two"),
      expect.stringContaining("first.one"),
    ]);
  });

  it("marks only the selected row as pressed", () => {
    mountTab("commands", [
      entry("command", commandData({ key: "first.one" })),
      entry("command", commandData({ key: "second.two" })),
    ]);
    expect(rows().map((button) => button.getAttribute("aria-pressed"))).toEqual(
      ["false", "false"],
    );

    fireEvent.click(row(/first\.one/));

    expect(row(/first\.one/).getAttribute("aria-pressed")).toBe("true");
    expect(row(/second\.two/).getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(row(/second\.two/));

    expect(row(/first\.one/).getAttribute("aria-pressed")).toBe("false");
    expect(row(/second\.two/).getAttribute("aria-pressed")).toBe("true");
  });

  it("asks to select an entry before one is selected", () => {
    mountTab("commands", [entry("command", commandData())]);

    expect(screen.getByText("Select an entry to see its details")).toBeTruthy();
  });

  it("asks to select an entry in Polish", () => {
    mountTab("commands", [entry("command", commandData())], { locale: "pl" });

    expect(
      screen.getByText("Wybierz wpis, aby zobaczyć szczegóły"),
    ).toBeTruthy();
  });

  it("shows the filter placeholder in English", () => {
    mountTab("commands", [entry("command", commandData())]);

    expect(screen.getByPlaceholderText("Filter entries")).toBe(
      screen.getByLabelText("Filter entries"),
    );
  });

  it("shows the filter placeholder in Polish", () => {
    mountTab("commands", [entry("command", commandData())], { locale: "pl" });

    expect(screen.getByPlaceholderText("Filtruj wpisy")).toBe(
      screen.getByLabelText("Filtruj wpisy"),
    );
  });

  it("says nothing matches when the filter excludes every entry", () => {
    mountTab("commands", [entry("command", commandData())]);

    fireEvent.change(screen.getByLabelText("Filter entries"), {
      target: { value: "zzz-no-such-text" },
    });

    expect(screen.getByText("No entries match the filter")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /users\.invite/ })).toBeNull();
  });

  it("says nothing matches in Polish", () => {
    mountTab("commands", [entry("command", commandData())], { locale: "pl" });

    fireEvent.change(screen.getByLabelText("Filtruj wpisy"), {
      target: { value: "zzz-no-such-text" },
    });

    expect(screen.getByText("Żaden wpis nie pasuje do filtra")).toBeTruthy();
  });

  it("shows the duration on command rows and none on event rows", () => {
    mountTab("commands", [entry("command", commandData())]);
    expect(row(/users\.invite/).querySelectorAll(".tabular-nums")).toHaveLength(
      1,
    );
  });

  it("shows no trailing value on event rows", () => {
    mountTab("events", [entry("event", eventData())]);

    expect(
      row(/users\.invited/).querySelectorAll(".tabular-nums"),
    ).toHaveLength(0);
  });
});

describe("json tree", () => {
  const selectWithInput = () => {
    mountTab("commands", [
      entry(
        "command",
        commandData({
          input: { a: { b: { c: 1 } }, list: [1, 2, 3], note: null },
        }),
      ),
    ]);
    fireEvent.click(row(/users\.invite/));
    return detailsIn("Details");
  };

  const summaryNamed = (container: HTMLElement, label: string) =>
    Array.from(container.querySelectorAll("summary")).find((summary) =>
      (summary.textContent ?? "").startsWith(label),
    ) as HTMLElement;

  it("labels objects and arrays with their size", () => {
    const panel = selectWithInput();

    expect(summaryNamed(panel, '"input"').textContent).toBe('"input": {3}');
    expect(summaryNamed(panel, '"list"').textContent).toBe('"list": [3]');
    expect(summaryNamed(panel, '"steps"').textContent).toBe('"steps": [3]');
    expect(summaryNamed(panel, '"a"').textContent).toBe('"a": {1}');
  });

  it("has an unnamed root summary with the key count", () => {
    const panel = selectWithInput();

    const summaries = panel.querySelectorAll("summary");
    expect(summaries[0].textContent).toBe("{15}");
  });

  it("shows primitives as JSON with their key", () => {
    const panel = selectWithInput();
    const text = panel.textContent ?? "";

    expect(text).toContain('"key": "users.invite"');
    expect(text).toContain('"success": true');
    expect(text).toContain('"code": null');
    expect(text).toContain('"note": null');
    expect(text).toContain('"serviceMode": false');
  });

  it("opens the first two levels and closes deeper ones", () => {
    const panel = selectWithInput();
    const isOpen = (label: string) =>
      (summaryNamed(panel, label).parentElement as HTMLDetailsElement).open;

    expect(
      (panel.querySelectorAll("details")[0] as HTMLDetailsElement).open,
    ).toBe(true);
    expect(isOpen('"input"')).toBe(true);
    expect(isOpen('"steps"')).toBe(true);
    expect(isOpen('"a"')).toBe(false);
    expect(isOpen('"list"')).toBe(false);
    expect(isOpen('"0"')).toBe(false);
  });

  it("nests children inside their parent", () => {
    const panel = selectWithInput();

    const input = summaryNamed(panel, '"input"').parentElement as HTMLElement;
    expect(input.textContent).toContain('"a": {1}');
    expect(input.textContent).toContain('"c": 1');
    expect(input.textContent).not.toContain('"key"');
  });
});

describe("commands tab details", () => {
  it("lists steps in order with changed and failed markers", () => {
    mountTab("commands", [
      entry(
        "command",
        commandData({
          success: false,
          code: "acme.blocked",
          error: "Blocked",
          failedAt: "hook:acme.rename",
          steps: [
            { name: "permission", durationMs: 0.4 },
            { name: "run", durationMs: 12.4, changed: true },
            { name: "hook:acme.rename", durationMs: 2 },
          ],
        }),
      ),
    ]);
    fireEvent.click(row(/users\.invite/));

    expect(items("Details")).toEqual([
      "permission0 ms",
      "runchanged12 ms",
      "hook:acme.renamefailed2 ms",
    ]);
    expect(within(detailsIn("Details")).getByText("Steps")).toBeTruthy();
  });

  it("labels steps in Polish", () => {
    mountTab(
      "commands",
      [
        entry(
          "command",
          commandData({
            success: false,
            code: "acme.blocked",
            error: "Blocked",
            failedAt: "hook:acme.rename",
            steps: [
              { name: "run", durationMs: 12.4, changed: true },
              { name: "hook:acme.rename", durationMs: 2 },
            ],
          }),
        ),
      ],
      { locale: "pl" },
    );
    fireEvent.click(row(/users\.invite/));

    expect(items("Szczegóły")).toEqual([
      "runzmieniono12 ms",
      "hook:acme.renamebłąd2 ms",
    ]);
    expect(within(detailsIn("Szczegóły")).getByText("Kroki")).toBeTruthy();
  });

  it("shows the thrown error text when there is no error text", () => {
    mountTab("commands", [
      entry(
        "command",
        commandData({
          success: false,
          code: "x.crashed",
          error: null,
          thrown: { name: "TypeError", message: "boom" },
          failedAt: "run",
        }),
      ),
    ]);
    fireEvent.click(row(/users\.invite/));

    expect(
      within(detailsIn("Details")).getByText("TypeError: boom"),
    ).toBeTruthy();
  });

  it("renders no empty line when a failure recorded no text", () => {
    mountTab("commands", [
      entry(
        "command",
        commandData({
          success: false,
          code: "x.crashed",
          error: null,
          thrown: null,
          failedAt: "run",
        }),
      ),
    ]);
    fireEvent.click(row(/users\.invite/));

    const lines = Array.from(detailsIn("Details").querySelectorAll("p"));
    expect(lines.every((line) => line.textContent !== "")).toBe(true);
    expect(
      within(detailsIn("Details")).getByText("code: x.crashed"),
    ).toBeTruthy();
  });

  it.each([
    ["en", "ok", "ok"],
    ["pl", "ok", "ok"],
    ["en", "failed", "failed"],
    ["pl", "failed", "błąd"],
  ])("labels the %s %s badge as %s", (locale, kind, label) => {
    mountTab(
      "commands",
      [
        entry(
          "command",
          kind === "ok"
            ? commandData()
            : commandData({ success: false, code: "a.b", error: "e" }),
        ),
      ],
      { locale },
    );

    expect(within(row(/users\.invite/)).getByText(label)).toBeTruthy();
  });
});

describe("events tab details", () => {
  const subscribers = [
    { id: "audit.log", module: "audit-logs", durationMs: 2, outcome: "ok" },
    { id: "jobs.index", module: "jobs", durationMs: 3, outcome: "queued" },
    {
      id: "mail.welcome",
      module: "mail",
      durationMs: 5,
      outcome: "error",
      error: { name: "SmtpError", message: "connection refused" },
    },
  ];

  it("lists subscribers with module, queued label, duration and error line", () => {
    mountTab("events", [entry("event", eventData({ subscribers }))]);
    fireEvent.click(row(/users\.invited/));

    expect(items("Details")).toEqual([
      "audit.logaudit-logs2 ms",
      "jobs.indexjobsqueued3 ms",
      "mail.welcomemail5 msconnection refused",
    ]);
    expect(within(detailsIn("Details")).getByText("Subscribers")).toBeTruthy();
  });

  it("renders only the header line for a subscriber without an error", () => {
    mountTab("events", [
      entry("event", eventData({ subscribers: subscribers.slice(0, 1) })),
    ]);
    fireEvent.click(row(/users\.invited/));

    const [item] = within(detailsIn("Details")).getAllByRole("listitem");
    expect(item.children).toHaveLength(1);
  });

  it("lists subscribers in Polish", () => {
    mountTab("events", [entry("event", eventData({ subscribers }))], {
      locale: "pl",
    });
    fireEvent.click(row(/users\.invited/));

    expect(items("Szczegóły")).toEqual([
      "audit.logaudit-logs2 ms",
      "jobs.indexjobsw kolejce3 ms",
      "mail.welcomemail5 msconnection refused",
    ]);
    expect(
      within(detailsIn("Szczegóły")).getByText("Subskrybenci"),
    ).toBeTruthy();
  });

  it.each([
    ["en", "unknown-event", "The event is not declared by any module"],
    ["en", "invalid-payload", "The payload does not match the event schema"],
    ["en", "depth-exceeded", "The event chain went too deep"],
    [
      "pl",
      "unknown-event",
      "Zdarzenie nie jest zadeklarowane przez żaden moduł",
    ],
    ["pl", "invalid-payload", "Dane zdarzenia nie pasują do jego schematu"],
    ["pl", "depth-exceeded", "Łańcuch zdarzeń jest zbyt głęboki"],
  ])("explains a %s rejection %s", (locale, rejected, text) => {
    mountTab("events", [entry("event", eventData({ rejected }))], { locale });
    fireEvent.click(row(/users\.invited/));

    const panel = detailsIn(locale === "en" ? "Details" : "Szczegóły");
    expect(within(panel).getByText(text)).toBeTruthy();
  });

  it("shows no rejection text for an accepted event", () => {
    mountTab("events", [entry("event", eventData({ subscribers }))]);
    fireEvent.click(row(/users\.invited/));

    const text = detailsIn("Details").textContent ?? "";
    expect(text).not.toContain("not declared");
    expect(text).not.toContain("does not match");
    expect(text).not.toContain("too deep");
    expect(detailsIn("Details").querySelectorAll("p")).toHaveLength(2);
  });

  it("shows no queued label for non-queued subscribers", () => {
    mountTab("events", [
      entry("event", eventData({ subscribers: subscribers.slice(0, 1) })),
    ]);
    fireEvent.click(row(/users\.invited/));

    expect(within(detailsIn("Details")).queryByText("queued")).toBeNull();
  });

  it("shows the empty-state hints in en and pl", () => {
    mountTab("events", []);
    expect(
      screen.getByText(
        "Events appear here when a command or a module emits one.",
      ),
    ).toBeTruthy();
  });

  it("shows the Polish empty-state hint", () => {
    mountTab("events", [], { locale: "pl" });
    expect(
      screen.getByText(
        "Zdarzenia pojawiają się tutaj, gdy komenda lub moduł je wyemituje.",
      ),
    ).toBeTruthy();
  });
});

describe("permissions tab details", () => {
  const REASONS_EN: [string, string][] = [
    ["global-admin", "Global administrator"],
    ["default-roles", "Decided by the default roles of this permission"],
    ["role-grant", "Granted by the member's role"],
    ["no-org-role", "The user has no role in the organization"],
    ["module-public", "The module is public"],
    ["module-roles", "Decided by the roles allowed in the module"],
    ["admin-only", "The module is for administrators only"],
    [
      "multi-org-roles",
      "Decided by the organization roles in multi-organization mode",
    ],
    ["unknown-permission", "The permission is not declared by any module"],
    ["module-unknown", "The module is not registered"],
  ];
  const REASONS_PL: [string, string][] = [
    ["global-admin", "Administrator globalny"],
    ["default-roles", "Decydują domyślne role tego uprawnienia"],
    ["role-grant", "Nadane przez rolę członka"],
    ["no-org-role", "Użytkownik nie ma roli w organizacji"],
    ["module-public", "Moduł jest publiczny"],
    ["module-roles", "Decydują role dopuszczone w module"],
    ["admin-only", "Moduł jest tylko dla administratorów"],
    [
      "multi-org-roles",
      "Decydują role w organizacji w trybie wielu organizacji",
    ],
    [
      "unknown-permission",
      "Uprawnienie nie jest zadeklarowane przez żaden moduł",
    ],
    ["module-unknown", "Moduł nie jest zarejestrowany"],
  ];

  it.each(REASONS_EN)("explains the English reason %s", (reason, text) => {
    mountTab("permissions", [entry("permission", permissionData({ reason }))]);
    fireEvent.click(row(/uploads\.delete-others/));

    expect(within(detailsIn("Details")).getByText(text)).toBeTruthy();
    expect(within(detailsIn("Details")).getByText("Reason")).toBeTruthy();
  });

  it.each(REASONS_PL)("explains the Polish reason %s", (reason, text) => {
    mountTab("permissions", [entry("permission", permissionData({ reason }))], {
      locale: "pl",
    });
    fireEvent.click(row(/uploads\.delete-others/));

    expect(within(detailsIn("Szczegóły")).getByText(text)).toBeTruthy();
    expect(within(detailsIn("Szczegóły")).getByText("Powód")).toBeTruthy();
  });

  it("shows the checking source in the row", () => {
    mountTab("permissions", [entry("permission", permissionData())]);

    expect(
      within(row(/uploads\.delete-others/)).getByText("canAccessModule"),
    ).toBeTruthy();
  });

  it("labels an allowed check in Polish", () => {
    mountTab(
      "permissions",
      [entry("permission", permissionData({ allowed: true }))],
      { locale: "pl" },
    );

    expect(
      within(row(/uploads\.delete-others/)).getByText("dozwolone"),
    ).toBeTruthy();
  });

  it("shows the empty-state hint in en and pl", () => {
    mountTab("permissions", []);
    expect(
      screen.getByText(
        "Checks appear here when the app asks whether someone may do something.",
      ),
    ).toBeTruthy();
  });

  it("shows the Polish empty state", () => {
    mountTab("permissions", [], { locale: "pl" });
    expect(
      screen.getByText("Brak zarejestrowanych sprawdzeń uprawnień"),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Sprawdzenia pojawiają się tutaj, gdy aplikacja pyta, czy ktoś może coś zrobić.",
      ),
    ).toBeTruthy();
  });
});

describe("tab error badge with the page filter", () => {
  it("counts only failed commands of the current page when this page only is on", () => {
    const failed = (key: string, page: string) =>
      entry(
        "command",
        commandData({ key, success: false, code: "a.b", error: "e" }),
        { page },
      );
    mountTab(
      "commands",
      [
        failed("a.one", "/dashboard"),
        failed("b.two", "/files"),
        failed("c.three", "/files"),
      ],
      { settings: { thisPageOnly: true } },
    );

    expect(screen.getByRole("tab", { name: /Commands/ }).textContent).toBe(
      "Commands1",
    );
  });
});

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

const renderContext = (
  locale: string,
  status: "loading" | "failed" | "ready",
  value: unknown,
  seed: ReturnType<typeof entry>[] = [],
) => {
  devtoolsEntryStore.append(seed);
  return render(
    <TestIntlProvider locale={locale} messages={messagesForLocale(locale)}>
      <ContextTab status={status} snapshot={value as never} />
    </TestIntlProvider>,
  );
};

const rowOf = (name: string) =>
  screen.getByText(name).closest("tr") as HTMLElement;

describe("context tab content", () => {
  it("shows the empty state with its hint and nothing else", () => {
    renderContext("en", "loading", null);

    expect(screen.getByText("No context recorded")).toBeTruthy();
    expect(
      screen.getByText(
        "The context appears after a page or an action reads the organization context.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText("Flags")).toBeNull();
  });

  it("shows the Polish empty state", () => {
    renderContext("pl", "loading", null);

    expect(screen.getByText("Brak zarejestrowanego kontekstu")).toBeTruthy();
    expect(
      screen.getByText(
        "Kontekst pojawia się, gdy strona lub akcja odczyta kontekst organizacji.",
      ),
    ).toBeTruthy();
  });

  it("lists flags with on and off text badges", () => {
    renderContext("en", "ready", snapshot);

    expect(within(rowOf("MULTI_ORG")).getByText("on")).toBeTruthy();
    expect(within(rowOf("AUTH_PUBLIC_SIGNUP")).getByText("off")).toBeTruthy();
    expect(screen.getByText("Flags")).toBeTruthy();
    expect(screen.getByText("Environment variables")).toBeTruthy();
    expect(screen.getByText("Latest context")).toBeTruthy();
    expect(screen.getByText("No context recorded")).toBeTruthy();
  });

  it("lists flags and env in Polish", () => {
    renderContext("pl", "ready", snapshot);

    expect(within(rowOf("MULTI_ORG")).getByText("włączona")).toBeTruthy();
    expect(
      within(rowOf("AUTH_PUBLIC_SIGNUP")).getByText("wyłączona"),
    ).toBeTruthy();
    expect(within(rowOf("UPLOADS_BUCKET")).getByText("ustawiona")).toBeTruthy();
    expect(within(rowOf("UPLOADS_SECRET")).getByText("brak")).toBeTruthy();
    expect(screen.getByText("Flagi")).toBeTruthy();
    expect(screen.getByText("Zmienne środowiskowe")).toBeTruthy();
    expect(screen.getByText("Ostatni kontekst")).toBeTruthy();
  });

  it("renders null context values as none and others as text", () => {
    renderContext("en", "loading", null, [
      entry("context", {
        outcome: "no-organization",
        userId: "user-1",
        organizationId: null,
        orgRole: null,
        userRole: "admin",
        serviceMode: false,
      }),
    ]);

    expect(within(rowOf("organizationId")).getByText("none")).toBeTruthy();
    expect(within(rowOf("orgRole")).getByText("none")).toBeTruthy();
    expect(within(rowOf("userRole")).getByText("admin")).toBeTruthy();
    expect(within(rowOf("serviceMode")).getByText("no")).toBeTruthy();
    expect(within(rowOf("outcome")).getByText("no-organization")).toBeTruthy();
  });

  it("renders null context values in Polish", () => {
    renderContext("pl", "loading", null, [
      entry("context", {
        outcome: "ok",
        userId: "user-1",
        organizationId: null,
        orgRole: "owner",
        userRole: "user",
        serviceMode: true,
      }),
    ]);

    expect(within(rowOf("organizationId")).getByText("brak")).toBeTruthy();
  });
});
