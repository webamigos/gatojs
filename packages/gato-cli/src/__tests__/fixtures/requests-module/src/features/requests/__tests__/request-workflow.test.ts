import { describe, expect, it } from "vitest";
import { missingWorkflowMessages } from "@/features/workflows/testing";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";
import { requestWorkflow } from "../request-workflow";

describe("the workflow of requests", () => {
  it("is kept in Request.status, starts as a draft and knows since when", () => {
    expect(requestWorkflow).toMatchObject({
      key: "requests.request",
      module: "requests",
      model: "Request",
      field: "status",
      since: "statusSince",
      initial: "draft",
    });
  });

  it("has five statuses, each with its label and badge", () => {
    expect(requestWorkflow.statuses).toEqual({
      draft: { labelKey: "status-draft", badge: "secondary" },
      submitted: { labelKey: "status-submitted", badge: "info" },
      approved: { labelKey: "status-approved", badge: "success" },
      paid: { labelKey: "status-paid", badge: "violet" },
      cancelled: { labelKey: "status-cancelled", badge: "destructive" },
    });
  });

  it("has four transitions, each with its own permission", () => {
    expect(requestWorkflow.transitions).toEqual({
      submit: {
        from: ["draft"],
        to: "submitted",
        permission: "requests.submit",
        labelKey: "transition-submit",
      },
      approve: {
        from: ["submitted"],
        to: "approved",
        permission: "requests.approve",
        labelKey: "transition-approve",
        refuse: expect.any(Function),
        approvals: { covers: ["amount"], needs: expect.any(Function) },
      },
      "mark-paid": {
        from: ["approved"],
        to: "paid",
        permission: "requests.mark-paid",
        labelKey: "transition-mark-paid",
        input: {
          schema: expect.anything(),
          fields: {
            paidOn: { labelKey: "field-paid-on" },
            method: {
              labelKey: "field-method",
              options: { transfer: "method-transfer", card: "method-card" },
            },
            note: { labelKey: "field-note", multiline: true },
          },
          keep: ["paidOn", "method"],
        },
        check: expect.any(Function),
      },
      cancel: {
        from: ["draft", "submitted", "approved"],
        to: "cancelled",
        permission: "requests.cancel",
        labelKey: "transition-cancel",
        reason: "required",
        destructive: true,
      },
    });
  });
});

const AUTHOR_ID = "0190a000-0000-7000-8000-00000000000a";
const OTHER_ID = "0190a000-0000-7000-8000-00000000000b";

const DESK = {
  id: "0190a000-0000-7000-8000-000000000001",
  organizationId: "0190a000-0000-7000-8000-0000000000aa",
  number: "REQ/1/01/2027",
  title: "Desk",
  amount: 500,
  status: "submitted",
  statusSince: new Date("2027-01-06T10:00:00.000Z"),
  createdById: AUTHOR_ID,
  createdAt: new Date("2027-01-05T10:00:00.000Z"),
  updatedAt: new Date("2027-01-06T10:00:00.000Z"),
  archivedAt: null,
  archivedById: null,
  archiveReason: null,
};

describe("the people who must approve a request", () => {
  it.each([
    [0, ["requests.approve-department"]],
    [10_000, ["requests.approve-department"]],
    [10_001, ["requests.approve-department", "requests.approve-finance"]],
  ])("for the amount %i are %j", (amount, needs) => {
    expect(
      requestWorkflow.transitions.approve.approvals?.needs({ ...DESK, amount }),
    ).toEqual(needs);
  });
});

describe("the approval of an own request", () => {
  it.each([
    ["refused to the author", AUTHOR_ID, AUTHOR_ID, "requests.own-request"],
    ["allowed to another person", AUTHOR_ID, OTHER_ID, null],
    ["allowed to the system", AUTHOR_ID, null, null],
    ["allowed to a person when the author is unknown", null, OTHER_ID, null],
    ["allowed to the system when the author is unknown", null, null, null],
  ])("is %s", (_what, createdById, userId, refusal) => {
    expect(
      requestWorkflow.transitions.approve.refuse?.(
        { ...DESK, createdById },
        { userId },
      ),
    ).toBe(refusal);
  });
});

describe("the texts of the workflow", () => {
  it.each([
    ["pl", pl],
    ["en", en],
  ])("are complete in %s", (_locale, messages) => {
    expect(missingWorkflowMessages(requestWorkflow, messages)).toEqual([]);
  });

  it("name the statuses and the transitions in English", () => {
    expect(en).toMatchObject({
      "status-draft": "Draft",
      "status-submitted": "Submitted",
      "status-approved": "Approved",
      "status-cancelled": "Cancelled",
      "transition-submit": "Submit",
      "transition-approve": "Approve",
      "status-paid": "Paid",
      "transition-mark-paid": "Mark as paid",
      "transition-cancel": "Cancel request",
    });
  });

  it("name the statuses and the transitions in Polish", () => {
    expect(pl).toMatchObject({
      "status-draft": "Szkic",
      "status-submitted": "Złożony",
      "status-approved": "Zatwierdzony",
      "status-cancelled": "Anulowany",
      "transition-submit": "Złóż",
      "transition-approve": "Zatwierdź",
      "status-paid": "Opłacony",
      "transition-mark-paid": "Oznacz jako opłacony",
      "transition-cancel": "Anuluj wniosek",
    });
  });

  it("explain in both languages why a change did not happen", () => {
    expect(en.errors).toMatchObject({
      "own-request": "You cannot approve your own request",
      "amount-locked": "The amount can no longer change",
      "open-items": "This request still has open items",
      "transition-failed": "The status could not be changed",
      "delete-failed": "The request could not be deleted",
    });
    expect(pl.errors).toMatchObject({
      "own-request": "Nie możesz zatwierdzić własnego wniosku",
      "amount-locked": "Nie można już zmienić kwoty",
      "open-items": "Ten wniosek ma jeszcze otwarte pozycje",
      "transition-failed": "Nie udało się zmienić statusu",
      "delete-failed": "Nie udało się usunąć wniosku",
    });
  });
});
