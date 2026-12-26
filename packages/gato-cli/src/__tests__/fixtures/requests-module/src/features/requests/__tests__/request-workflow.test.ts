import { describe, expect, it } from "vitest";
import { missingWorkflowMessages } from "@/features/workflows/testing";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";
import { requestWorkflow } from "../request-workflow";

describe("the workflow of requests", () => {
  it("is kept in Request.status and starts as a draft", () => {
    expect(requestWorkflow).toMatchObject({
      key: "requests.request",
      module: "requests",
      model: "Request",
      field: "status",
      initial: "draft",
    });
  });

  it("has four statuses, each with its label and badge", () => {
    expect(requestWorkflow.statuses).toEqual({
      draft: { labelKey: "status-draft", badge: "secondary" },
      submitted: { labelKey: "status-submitted", badge: "info" },
      approved: { labelKey: "status-approved", badge: "success" },
      cancelled: { labelKey: "status-cancelled", badge: "destructive" },
    });
  });

  it("has three transitions, each with its own permission", () => {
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
      "transition-cancel": "Anuluj wniosek",
    });
  });

  it("explain in both languages why a change did not happen", () => {
    expect(en.errors).toMatchObject({
      "own-request": "You cannot approve your own request",
      "transition-failed": "The status could not be changed",
      "delete-failed": "The request could not be deleted",
    });
    expect(pl.errors).toMatchObject({
      "own-request": "Nie możesz zatwierdzić własnego wniosku",
      "transition-failed": "Nie udało się zmienić statusu",
      "delete-failed": "Nie udało się usunąć wniosku",
    });
  });
});
