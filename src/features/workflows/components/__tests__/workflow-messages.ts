import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import workflowsEn from "../../i18n/en.json";
import workflowsPl from "../../i18n/pl.json";

export type WorkflowLocale = "en" | "pl";

const requestsEn = {
  "status-draft": "Draft",
  "status-submitted": "Submitted",
  "status-approved": "Approved",
  "status-cancelled": "Cancelled",
  "transition-submit": "Submit",
  "transition-approve": "Approve",
};

const requestsPl = {
  "status-draft": "Szkic",
  "status-submitted": "Złożony",
  "status-approved": "Zatwierdzony",
  "status-cancelled": "Anulowany",
  "transition-submit": "Złóż",
  "transition-approve": "Zatwierdź",
};

export const workflowMessages = {
  en: { ...coreEn, workflows: workflowsEn, requests: requestsEn },
  pl: { ...corePl, workflows: workflowsPl, requests: requestsPl },
};
