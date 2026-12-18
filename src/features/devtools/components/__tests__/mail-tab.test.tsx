import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import clientEn from "@/features/devtools/client/messages/en.json";
import clientPl from "@/features/devtools/client/messages/pl.json";
import devtoolsEn from "@/features/devtools/i18n/en.json";
import devtoolsPl from "@/features/devtools/i18n/pl.json";
import type { DevtoolsEntry, MailEntryData } from "@/shared/lib/devtools/kinds";
import { TestIntlProvider } from "@/test/intl";
import MailTab from "../mail-tab";

function mailData(overrides: Partial<MailEntryData> = {}): MailEntryData {
  return {
    templateId: "test.greeting",
    to: "an*@example.com",
    subject: "Hello Ann",
    locale: "en",
    delivery: "console",
    organizationId: null,
    sensitive: false,
    html: "<p>Hello Ann</p>",
    attachments: [],
    error: null,
    transport: null,
    ...overrides,
  };
}

function mailEntry(seq: number, data: unknown): DevtoolsEntry {
  return {
    seq,
    at: "2026-12-14T10:00:00.000Z",
    session: "s1",
    requestId: "r1",
    page: "/en/dashboard",
    kind: "devtools.mail",
    module: "devtools",
    durationMs: null,
    data,
  };
}

function mount(entries: DevtoolsEntry[], locale: "en" | "pl" = "en") {
  const messages =
    locale === "en"
      ? { ...clientEn, devtools: devtoolsEn }
      : { ...clientPl, devtools: devtoolsPl };
  return render(
    <TestIntlProvider locale={locale} messages={messages}>
      <MailTab entries={entries} snapshot={null} />
    </TestIntlProvider>,
  );
}

describe("Mail tab rows", () => {
  it("shows the masked recipient, subject, template id and delivery of a mail", () => {
    const { container } = mount([
      mailEntry(1, mailData({ delivery: "queued", organizationId: "org-a" })),
    ]);

    const text = container.textContent ?? "";
    expect(text).toContain("an*@example.com");
    expect(text).toContain("Hello Ann");
    expect(text).toContain("test.greeting");
    expect(text).toContain("queued");
    expect(text).toContain("org-a");
  });

  it("shows the error code of a failed mail", () => {
    const { container } = mount([
      mailEntry(1, mailData({ error: "mail.provider-failed" })),
    ]);

    expect(container.textContent).toContain("mail.provider-failed");
  });

  it("shows attachment filenames", () => {
    const { container } = mount([
      mailEntry(
        1,
        mailData({
          attachments: [
            { filename: "invoice.pdf", contentType: "application/pdf" },
          ],
        }),
      ),
    ]);

    expect(container.textContent).toContain("invoice.pdf");
  });

  it("lists the newest mail first", () => {
    const { container } = mount([
      mailEntry(1, mailData({ subject: "First sent" })),
      mailEntry(2, mailData({ subject: "Second sent" })),
    ]);

    const text = container.textContent ?? "";
    expect(text.indexOf("Second sent")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("Second sent")).toBeLessThan(
      text.indexOf("First sent"),
    );
  });

  it("ignores entries whose data is not a mail entry", () => {
    const { container } = mount([
      mailEntry(1, null),
      mailEntry(2, "x"),
      mailEntry(3, mailData({ subject: "Real one" })),
    ]);

    expect(container.textContent).toContain("Real one");
    expect(container.textContent).not.toContain("No mail sent in this request");
  });
});

describe("Mail tab preview", () => {
  it("renders the html of a regular mail in an iframe with an empty sandbox attribute", () => {
    const { container } = mount([mailEntry(1, mailData())]);

    const frames = container.querySelectorAll("iframe");
    expect(frames).toHaveLength(1);
    expect(frames[0]?.getAttribute("sandbox")).toBe("");
    expect(frames[0]?.getAttribute("srcdoc")).toContain("Hello Ann");
  });

  it("gives every preview an empty sandbox, one iframe per regular mail", () => {
    const { container } = mount([
      mailEntry(1, mailData({ subject: "One" })),
      mailEntry(2, mailData({ subject: "Two", html: "<p>Two</p>" })),
    ]);

    const frames = Array.from(container.querySelectorAll("iframe"));
    expect(frames).toHaveLength(2);
    expect(frames.map((frame) => frame.getAttribute("sandbox"))).toEqual([
      "",
      "",
    ]);
  });

  it("keeps scripts in the html inert text of the srcdoc, never as a script element", () => {
    const { container } = mount([
      mailEntry(1, mailData({ html: "<p>Hi</p><script>alert(1)</script>" })),
    ]);

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("iframe")?.getAttribute("sandbox")).toBe("");
  });

  it("renders no iframe for a regular mail without html", () => {
    const { container } = mount([mailEntry(1, mailData({ html: null }))]);

    expect(container.querySelector("iframe")).toBeNull();
  });

  it("hides the content of a sensitive mail, keeps its row and says why in English", () => {
    const { container } = mount([
      mailEntry(
        1,
        mailData({
          sensitive: true,
          html: null,
          templateId: "auth.reset-password",
          subject: "Reset your password",
        }),
      ),
    ]);

    const text = container.textContent ?? "";
    expect(container.querySelector("iframe")).toBeNull();
    expect(text).toContain("Content hidden: the message carries a secret link");
    expect(text).toContain("an*@example.com");
    expect(text).toContain("Reset your password");
    expect(text).toContain("auth.reset-password");
  });

  it("renders no iframe and no secret for a sensitive mail even when the entry still carries html", () => {
    const { container } = mount([
      mailEntry(
        1,
        mailData({
          sensitive: true,
          html: '<a href="https://app.example.com/reset-password/tok123">Reset</a>',
        }),
      ),
    ]);

    expect(container.querySelector("iframe")).toBeNull();
    expect(container.innerHTML).not.toContain("tok123");
  });

  it("hides a sensitive mail's content in Polish", () => {
    const { container } = mount(
      [mailEntry(1, mailData({ sensitive: true, html: null }))],
      "pl",
    );

    expect(container.textContent).toContain(
      "Treść ukryta: wiadomość zawiera tajny link",
    );
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("previews the regular mail and hides the sensitive one when both are listed", () => {
    const { container } = mount([
      mailEntry(1, mailData({ subject: "Regular" })),
      mailEntry(
        2,
        mailData({ subject: "Secret", sensitive: true, html: null }),
      ),
    ]);

    expect(container.querySelectorAll("iframe")).toHaveLength(1);
    expect(container.querySelector("iframe")?.getAttribute("srcdoc")).toContain(
      "Hello Ann",
    );
  });
});

describe("Mail tab empty state", () => {
  it("says no mail was sent in this request in English", () => {
    const { container } = mount([]);

    expect(container.textContent).toContain("No mail sent in this request");
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("says no mail was sent in this request in Polish", () => {
    const { container } = mount([], "pl");

    expect(container.textContent).toContain("Brak wiadomości w tym żądaniu");
  });

  it("shows the empty state when no entry holds mail data", () => {
    const { container } = mount([mailEntry(1, null), mailEntry(2, "x")]);

    expect(container.textContent).toContain("No mail sent in this request");
  });
});

describe("Mail tab details", () => {
  function lineOf(container: HTMLElement, marker: string): string {
    const line = Array.from(container.querySelectorAll("p")).find((node) =>
      node.textContent?.includes(marker),
    );
    return line?.textContent ?? "";
  }

  it("appends the organization id after a separator", () => {
    const { container } = mount([
      mailEntry(1, mailData({ organizationId: "org_1" })),
    ]);

    expect(lineOf(container, "test.greeting")).toBe(
      "an*@example.com · test.greeting · console · org_1",
    );
  });

  it("has no trailing separator without an organization", () => {
    const { container } = mount([mailEntry(1, mailData())]);

    expect(lineOf(container, "test.greeting")).toBe(
      "an*@example.com · test.greeting · console",
    );
  });

  it("appends the transport id after the delivery", () => {
    const { container } = mount([
      mailEntry(
        1,
        mailData({
          templateId: "users.welcome",
          delivery: "direct",
          transport: "ses",
        }),
      ),
    ]);

    expect(lineOf(container, "users.welcome")).toBe(
      "an*@example.com · users.welcome · direct · ses",
    );
  });

  it("has no trailing separator without a transport", () => {
    const { container } = mount([
      mailEntry(
        1,
        mailData({ templateId: "users.welcome", delivery: "direct" }),
      ),
    ]);

    expect(lineOf(container, "users.welcome")).toBe(
      "an*@example.com · users.welcome · direct",
    );
  });

  it("puts the transport before the organization id", () => {
    const { container } = mount([
      mailEntry(
        1,
        mailData({
          templateId: "users.welcome",
          delivery: "direct",
          transport: "rec",
          organizationId: "org_1",
        }),
      ),
    ]);

    expect(lineOf(container, "users.welcome")).toBe(
      "an*@example.com · users.welcome · direct · rec · org_1",
    );
  });

  it("shows no alert for a mail without an error", () => {
    const { container } = mount([mailEntry(1, mailData())]);

    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("shows the error code in an alert", () => {
    const { container } = mount([
      mailEntry(1, mailData({ error: "smtp_failed" })),
    ]);

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "smtp_failed",
    );
  });

  it("lists attachment filenames under the Attachments label", () => {
    const { container } = mount([
      mailEntry(
        1,
        mailData({
          attachments: [
            { filename: "a.pdf", contentType: "application/pdf" },
            { filename: "b.png", contentType: "image/png" },
          ],
        }),
      ),
    ]);

    expect(container.textContent).toContain("Attachments: a.pdf, b.png");
  });

  it("shows no attachments label without attachments", () => {
    const { container } = mount([mailEntry(1, mailData())]);

    expect(container.textContent).not.toContain("Attachments");
  });

  it("replaces the rows when rerendered with different entries", () => {
    const messages = { ...clientEn, devtools: devtoolsEn };
    const view = (entries: DevtoolsEntry[]) => (
      <TestIntlProvider locale="en" messages={messages}>
        <MailTab entries={entries} snapshot={null} />
      </TestIntlProvider>
    );
    const { container, rerender } = render(
      view([mailEntry(1, mailData({ subject: "Old mail" }))]),
    );

    rerender(view([mailEntry(2, mailData({ subject: "New mail" }))]));

    expect(container.textContent).toContain("New mail");
    expect(container.textContent).not.toContain("Old mail");
  });
});
