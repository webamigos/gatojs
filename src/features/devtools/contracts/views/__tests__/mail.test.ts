// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { DevtoolsEntry, MailEntryData } from "@/shared/lib/devtools/kinds";
import { buildMailRows } from "../mail";

function mailData(overrides: Partial<MailEntryData> = {}): MailEntryData {
  return {
    templateId: "test.greeting",
    to: "an*@example.com",
    subject: "A",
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

describe("buildMailRows", () => {
  it("lists the newest entry first", () => {
    const rows = buildMailRows([
      mailEntry(1, mailData({ subject: "A" })),
      mailEntry(
        2,
        mailData({ subject: "B", to: "bo*@example.com", delivery: "queued" }),
      ),
    ]);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      seq: 2,
      to: "bo*@example.com",
      subject: "B",
      delivery: "queued",
    });
    expect(rows[1]).toMatchObject({
      seq: 1,
      to: "an*@example.com",
      subject: "A",
      delivery: "console",
    });
  });

  it("orders rows newest first whatever the input order", () => {
    const rows = buildMailRows([
      mailEntry(5, mailData({ subject: "five" })),
      mailEntry(9, mailData({ subject: "nine" })),
      mailEntry(7, mailData({ subject: "seven" })),
    ]);

    expect(rows.map((row) => row.subject)).toEqual(["nine", "seven", "five"]);
  });

  it("keeps template, locale, organization, error, attachments and html on the row", () => {
    const [row] = buildMailRows([
      mailEntry(
        1,
        mailData({
          templateId: "auth.reset-password",
          locale: "pl",
          organizationId: "org-a",
          error: "mail.provider-failed",
          html: "<p>Cześć</p>",
          attachments: [{ filename: "a.pdf", contentType: "application/pdf" }],
        }),
      ),
    ]);

    expect(row).toMatchObject({
      templateId: "auth.reset-password",
      locale: "pl",
      organizationId: "org-a",
      error: "mail.provider-failed",
      html: "<p>Cześć</p>",
      attachments: [{ filename: "a.pdf", contentType: "application/pdf" }],
    });
  });

  it("keeps a sensitive row with a null html", () => {
    const [row] = buildMailRows([
      mailEntry(1, mailData({ sensitive: true, html: null })),
    ]);

    expect(row).toMatchObject({ sensitive: true, html: null });
  });

  it("skips entries whose data is not a mail entry", () => {
    const rows = buildMailRows([
      mailEntry(1, null),
      mailEntry(2, "x"),
      mailEntry(3, 42),
      mailEntry(4, []),
      mailEntry(5, {}),
      mailEntry(6, { subject: "only a subject" }),
      mailEntry(7, mailData({ subject: "real" })),
    ]);

    expect(rows.map((row) => row.seq)).toEqual([7]);
  });

  it("keeps the transport id on the row", () => {
    const [row] = buildMailRows([mailEntry(1, mailData({ transport: "ses" }))]);

    expect(row?.transport).toBe("ses");
  });

  it("gives an entry without a transport field a null transport", () => {
    const withoutTransport: Record<string, unknown> = { ...mailData() };
    delete withoutTransport.transport;

    const rows = buildMailRows([mailEntry(1, withoutTransport)]);

    expect(rows).toHaveLength(1);
    expect(rows[0]?.transport).toBeNull();
  });

  it("returns no rows for no entries", () => {
    expect(buildMailRows([])).toEqual([]);
  });

  it("does not reorder the entries it is given", () => {
    const entries = [mailEntry(1, mailData()), mailEntry(2, mailData())];

    buildMailRows(entries);

    expect(entries.map((entry) => entry.seq)).toEqual([1, 2]);
  });

  test.prop([fc.uniqueArray(fc.integer({ min: 1, max: 10_000 }))])(
    "returns one row per mail entry with strictly descending seq",
    (seqs) => {
      const rows = buildMailRows(seqs.map((seq) => mailEntry(seq, mailData())));

      expect(rows).toHaveLength(seqs.length);
      rows.slice(1).forEach((row, index) => {
        expect(rows[index].seq).toBeGreaterThan(row.seq);
      });
    },
  );
});

describe("buildMailRows validation", () => {
  it.each(["direct", "queued", "console"] as const)(
    "keeps a row with delivery %s",
    (delivery) => {
      const rows = buildMailRows([mailEntry(1, mailData({ delivery }))]);

      expect(rows.map((row) => row.delivery)).toEqual([delivery]);
    },
  );

  it.each([
    ["templateId", 5],
    ["to", 1],
    ["subject", 1],
    ["locale", 1],
    ["delivery", "smtp"],
    ["organizationId", 5],
    ["sensitive", "no"],
    ["html", 5],
    ["error", 5],
    ["transport", 5],
    ["attachments", "x"],
  ])("drops a row whose %s has the wrong type", (field, value) => {
    const rows = buildMailRows([
      mailEntry(1, { ...mailData(), [field]: value }),
    ]);

    expect(rows).toEqual([]);
  });

  it.each([
    ["null", [null]],
    ["a string", ["x"]],
    ["a file without a content type", [{ filename: "a" }]],
    ["a file without a filename", [{ contentType: "t" }]],
  ])("drops the whole entry when an attachment is %s", (_name, attachments) => {
    const rows = buildMailRows([mailEntry(1, { ...mailData(), attachments })]);

    expect(rows).toEqual([]);
  });

  it("keeps a valid attachment", () => {
    const rows = buildMailRows([
      mailEntry(
        1,
        mailData({
          attachments: [{ filename: "a.pdf", contentType: "application/pdf" }],
        }),
      ),
    ]);

    expect(rows[0]?.attachments).toEqual([
      { filename: "a.pdf", contentType: "application/pdf" },
    ]);
  });
});
