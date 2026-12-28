import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { addStatusFields } from "../prisma-models.js";
import {
  CREDIT_NOTE_BLOCK,
  INVOICE_BLOCK,
  INVOICE_WITH_STATUS_BLOCK,
  withWindowsLineEnds,
} from "./workflow-project.js";

const STATUS = '  status         String   @default("draft")\n';
const SINCE =
  '  statusSince    DateTime @default(now()) @map("status_since") @db.Timestamptz\n';
const INDEX = "  @@index([organizationId, status, statusSince])\n";
const AFTER_FIELDS = "\n  organization Organization";

function withField(line: string): string {
  return INVOICE_BLOCK.replace(AFTER_FIELDS, `${line}${AFTER_FIELDS}`);
}

function nextOf(source: string, model = "Invoice"): string {
  const result = addStatusFields(source, model);
  if (!("next" in result)) {
    throw new Error(`expected an edit, got: ${result.problem}`);
  }
  return result.next;
}

function squashed(source: string): string {
  return source.replaceAll(/[ \t]+/g, " ");
}

function occurrences(text: string, part: string): number {
  return text.split(part).length - 1;
}

describe("addStatusFields", () => {
  it("adds the status, the date and the index to a model without a status", () => {
    expect(nextOf(INVOICE_BLOCK)).toBe(INVOICE_WITH_STATUS_BLOCK);
  });

  it("adds only the date and the index next to a text status that starts as draft", () => {
    const next = squashed(nextOf(withField(STATUS)));

    expect(occurrences(next, "\n status ")).toBe(1);
    expect(next).toContain(
      '\n statusSince DateTime @default(now()) @map("status_since") @db.Timestamptz\n',
    );
    expect(next).toContain(
      "\n @@index([organizationId, status, statusSince])\n",
    );
  });

  it("keeps a mapped status that starts as draft", () => {
    const line = '  status String @default("draft") @map("invoice_status")\n';

    expect(nextOf(withField(line))).toContain(line);
  });

  it("adds only the index when both fields are there", () => {
    const source = INVOICE_WITH_STATUS_BLOCK.replace(INDEX, "");

    expect(nextOf(source)).toBe(INVOICE_WITH_STATUS_BLOCK);
  });

  it("changes nothing in a model that has everything", () => {
    expect(nextOf(INVOICE_WITH_STATUS_BLOCK)).toBe(INVOICE_WITH_STATUS_BLOCK);
  });

  it.each([
    ["before", `${CREDIT_NOTE_BLOCK}\n`, ""],
    ["after", "", `\n${CREDIT_NOTE_BLOCK}`],
  ])("leaves a model %s it alone", (_where, before, after) => {
    expect(nextOf(`${before}${INVOICE_BLOCK}${after}`)).toBe(
      `${before}${INVOICE_WITH_STATUS_BLOCK}${after}`,
    );
  });

  it("does not take the status of a model whose name starts the same", () => {
    const line = INVOICE_WITH_STATUS_BLOCK.replace(
      "model Invoice {",
      "model InvoiceLine {",
    ).replace('"invoices"', '"invoice_lines"');

    expect(nextOf(`${line}\n${INVOICE_BLOCK}`)).toBe(
      `${line}\n${INVOICE_WITH_STATUS_BLOCK}`,
    );
  });

  it("does not take a commented field for a status", () => {
    const next = nextOf(withField('  // status String @default("open")\n'));

    expect(next).toContain('  // status String @default("open")\n');
    expect(squashed(next)).toContain('\n status String @default("draft")\n');
  });

  it.each([
    ["a text without a default", "  status String\n"],
    ["an optional text", "  status String?\n"],
    [
      "an optional text with the default",
      '  status String? @default("draft")\n',
    ],
    ["a text with another default", '  status String @default("open")\n'],
    ["an enum", "  status InvoiceStatus @default(draft)\n"],
    ["a number", "  status Int @default(0)\n"],
  ])("refuses %s and names what the workflow needs", (_name, line) => {
    const result = addStatusFields(withField(line), "Invoice");

    expect(result).toEqual({
      problem: expect.stringContaining('status String @default("draft")'),
    });
    expect(result).toEqual({ problem: expect.stringContaining("Invoice") });
  });

  it.each(["  statusSince DateTime?\n", "  statusSince String\n"])(
    "refuses the date %j and names what the workflow needs",
    (line) => {
      expect(addStatusFields(withField(`${STATUS}${line}`), "Invoice")).toEqual(
        {
          problem: expect.stringContaining(
            "statusSince DateTime @default(now())",
          ),
        },
      );
    },
  );

  it("keeps the line ends of a Windows file", () => {
    expect(nextOf(withWindowsLineEnds(INVOICE_BLOCK))).toBe(
      withWindowsLineEnds(INVOICE_WITH_STATUS_BLOCK),
    );
  });

  test.prop([
    fc.uniqueArray(
      fc
        .stringMatching(/^[a-z][a-zA-Z]{1,20}$/)
        .filter((name) => !name.startsWith("status")),
      { maxLength: 6 },
    ),
    fc.constantFrom("", STATUS, `${STATUS}${SINCE}`),
  ])(
    "keeps every line, adds each part once and a second call changes nothing",
    (names, status) => {
      const fields = names.map((name) => `  ${name} String?\n`).join("");
      const source = withField(`${fields}${status}`);
      const once = nextOf(source);

      for (const line of source.split("\n")) {
        expect(once.split("\n")).toContain(line);
      }
      expect(occurrences(squashed(once), "\n status String ")).toBe(1);
      expect(occurrences(squashed(once), "\n statusSince DateTime ")).toBe(1);
      expect(occurrences(once, INDEX)).toBe(1);
      expect(nextOf(once)).toBe(once);
    },
  );
});
