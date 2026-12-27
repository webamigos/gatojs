import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { TestIntlProvider } from "@/test/intl";
import McpTab from "../devtools-tab";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";

const CALL = {
  tool: "account.report",
  client: "client-1",
  scope: "mcp:read",
  outcome: "ok",
  organizationId: "org-1",
  durationMs: 12,
};

const entry = (seq: number, data: unknown): DevtoolsEntry => ({
  seq,
  at: "2026-12-27T10:00:00.000Z",
  session: "s1",
  requestId: "r1",
  page: null,
  kind: "mcp.tool-call",
  module: "mcp",
  durationMs: null,
  data,
});

const tab = (data: unknown[], locale: "en" | "pl" = "en") => (
  <TestIntlProvider
    locale={locale}
    messages={{ mcp: locale === "en" ? en : pl }}
  >
    <McpTab
      entries={data.map((item, index) => entry(index + 1, item))}
      snapshot={null}
    />
  </TestIntlProvider>
);

const mount = (data: unknown[], locale?: "en" | "pl") =>
  render(tab(data, locale));

describe("the MCP tab", () => {
  it("shows the tool, the app, its scope, the organization, the outcome and the time of a call", () => {
    const { container } = mount([CALL]);

    for (const text of [
      "account.report",
      "client-1",
      "mcp:read",
      "org-1",
      "ok",
      "12 ms",
    ]) {
      expect(container.textContent).toContain(text);
    }
  });

  it.each([
    ["en", "ok", "ok"],
    ["en", "error", "error"],
    ["en", "unknown-tool", "unknown tool"],
    ["en", "refused", "refused"],
    ["pl", "ok", "ok"],
    ["pl", "error", "błąd"],
    ["pl", "unknown-tool", "nieznane narzędzie"],
    ["pl", "refused", "odmowa"],
  ] as const)("in %s names the outcome %s as %s", (locale, outcome, text) => {
    mount([{ ...CALL, outcome }], locale);

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("shows no time for a call without one", () => {
    const { container } = mount([
      { ...CALL, outcome: "refused", durationMs: null },
    ]);

    expect(container.textContent).toContain("account.report");
    expect(container.textContent).not.toMatch(/null|\bms\b/);
  });

  it("shows a call that arrives while it is open", () => {
    const { rerender } = mount([CALL]);

    rerender(tab([CALL, { ...CALL, tool: "account.later" }]));

    expect(screen.getByText("account.later")).toBeInTheDocument();
    expect(screen.getByText("account.report")).toBeInTheDocument();
  });

  it("lists the newest call first", () => {
    const { container } = mount([
      { ...CALL, tool: "account.older" },
      { ...CALL, tool: "account.newer" },
    ]);

    expect(container.textContent).toMatch(/account\.newer[^]*account\.older/);
  });

  it.each([
    ["en", "No tool calls recorded yet"],
    ["pl", "Nie ma jeszcze wywołań narzędzi"],
  ] as const)("says in %s that there is no call", (locale, text) => {
    mount([], locale);

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("passes over an entry that holds no call", () => {
    mount([null, "x", { truncated: true, bytes: 1, preview: "{" }]);

    expect(screen.getByText("No tool calls recorded yet")).toBeInTheDocument();
  });
});
