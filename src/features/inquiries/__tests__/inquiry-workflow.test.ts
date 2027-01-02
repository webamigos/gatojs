import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { missingWorkflowMessages } from "@/features/workflows/testing";
import { inquiryWorkflow } from "../inquiry-workflow";
import { workflows } from "../workflows";

const INQUIRY = {
  id: "0190a000-0000-7000-8000-000000000001",
  name: "Anna Nowak",
  email: "anna@example.com",
};

function described(fields: object) {
  return workflows.map(({ describe: tell }) =>
    tell({ ...INQUIRY, ...fields } as unknown as Parameters<typeof tell>[0]),
  );
}

describe("the statuses of an inquiry", () => {
  it("start with new and have five changes, each for people who may edit", () => {
    expect(inquiryWorkflow).toMatchObject({
      key: "inquiries.inquiry",
      model: "Inquiry",
      field: "status",
      since: "statusSince",
      initial: "new",
    });
    expect(Object.keys(inquiryWorkflow.statuses)).toEqual([
      "new",
      "in_progress",
      "done",
      "spam",
    ]);
    expect(
      Object.entries(inquiryWorkflow.transitions).map(
        ([name, { from, to, permission }]) => [name, from, to, permission],
      ),
    ).toEqual([
      ["start", ["new"], "in_progress", "inquiries.edit"],
      ["finish", ["new", "in_progress"], "done", "inquiries.edit"],
      ["mark-spam", ["new", "in_progress"], "spam", "inquiries.edit"],
      ["not-spam", ["spam"], "new", "inquiries.edit"],
      ["reopen", ["done"], "in_progress", "inquiries.edit"],
    ]);
  });

  it.each(["en", "pl"])("have all their texts in %s", (locale) => {
    const messages = JSON.parse(
      readFileSync(
        path.join(__dirname, "..", "i18n", `${locale}.json`),
        "utf8",
      ),
    ) as Record<string, unknown>;

    expect(missingWorkflowMessages(inquiryWorkflow, messages)).toEqual([]);
  });
});

describe("an inquiry in the registry of workflows", () => {
  it("tells of its changes by its own event", () => {
    expect(workflows).toMatchObject([
      {
        workflow: { key: "inquiries.inquiry" },
        labelKey: "workflow-inquiry",
        event: "inquiries.status-changed",
      },
    ]);
  });

  it("is called by its sender and has a link to its page", () => {
    const href = "/inquiries/0190a000-0000-7000-8000-000000000001";

    expect(described({})).toEqual([{ label: "Anna Nowak", href }]);
    expect(described({ name: null })).toEqual([
      { label: "anna@example.com", href },
    ]);
    expect(described({ name: null, email: null })).toEqual([
      { label: "–", href },
    ]);
  });
});
