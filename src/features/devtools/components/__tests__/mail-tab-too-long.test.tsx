import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import en from "@/features/devtools/i18n/en.json";
import pl from "@/features/devtools/i18n/pl.json";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { TestIntlProvider } from "@/test/intl";
import MailTab from "../mail-tab";

const TOO_LONG = "This mail is too long for the preview";

const mail = (html: string, sensitive = false) => ({
  templateId: "test.report",
  to: "an*@example.com",
  subject: "Monthly report",
  locale: "en",
  delivery: "console",
  transport: null,
  organizationId: null,
  sensitive,
  html,
  attachments: [],
  error: null,
});

const CUT = `<p>${"h".repeat(23_997)}[TRUNCATED 1]`;
const OVER_THE_ENTRY_LIMIT = {
  truncated: true,
  bytes: 60_000,
  preview: '{"templateId":"test.report","to":"an*@example.com"',
};

const entry = (seq: number, data: unknown): DevtoolsEntry => ({
  seq,
  at: "2026-12-27T10:00:00.000Z",
  session: "s1",
  requestId: "r1",
  page: null,
  kind: "devtools.mail",
  module: "devtools",
  durationMs: null,
  data,
});

const mount = (data: unknown[], locale: "en" | "pl" = "en") =>
  render(
    <TestIntlProvider
      locale={locale}
      messages={{ devtools: locale === "en" ? en : pl }}
    >
      <MailTab
        entries={data.map((item, index) => entry(index + 1, item))}
        snapshot={null}
      />
    </TestIntlProvider>,
  );

describe("a mail whose html was cut", () => {
  it("shows a sentence instead of a preview and keeps its row", () => {
    const { container } = mount([mail(CUT)]);

    expect(screen.getByText(TOO_LONG)).toBeInTheDocument();
    expect(screen.getByText("Monthly report")).toBeInTheDocument();
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("shows the sentence for a cut of more than nine characters too", () => {
    const { container } = mount([mail("<p>Report[TRUNCATED 913]")]);

    expect(screen.getByText(TOO_LONG)).toBeInTheDocument();
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("says so in Polish", () => {
    mount([mail(CUT)], "pl");

    expect(
      screen.getByText("Ten mail jest za długi na podgląd"),
    ).toBeInTheDocument();
  });

  it("does not take the preview of a whole mail next to it", () => {
    const { container } = mount([mail("<p>Whole</p>"), mail(CUT)]);

    expect(screen.getAllByText(TOO_LONG)).toHaveLength(1);
    expect(container.querySelectorAll("iframe")).toHaveLength(1);
    expect(container.querySelector("iframe")?.getAttribute("srcdoc")).toBe(
      "<p>Whole</p>",
    );
  });

  it("says that its content is hidden, not that it is long, when it carries a secret link", () => {
    mount([mail(CUT, true)]);

    expect(screen.queryByText(TOO_LONG)).toBeNull();
    expect(
      screen.getByText("Content hidden: the message carries a secret link"),
    ).toBeInTheDocument();
  });
});

describe("a whole mail", () => {
  it("is previewed when its text names a cut in the middle", () => {
    const { container } = mount([mail("<p>[TRUNCATED 5] rows</p>")]);

    expect(screen.queryByText(TOO_LONG)).toBeNull();
    expect(container.querySelectorAll("iframe")).toHaveLength(1);
  });
});

describe("a mail entry over the limit of an entry", () => {
  it("shows the same sentence and not the empty state", () => {
    const { container } = mount([OVER_THE_ENTRY_LIMIT]);

    expect(screen.getByText(TOO_LONG)).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText(en.mail.empty)).toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("stands in its place among the other mails, the newest first", () => {
    mount([mail("<p>Old</p>"), OVER_THE_ENTRY_LIMIT]);

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(TOO_LONG);
    expect(rows[1]).toHaveTextContent("Monthly report");
  });
});
