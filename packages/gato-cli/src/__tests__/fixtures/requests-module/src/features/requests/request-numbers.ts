import { defineNumbering } from "@/features/numbering/define-numbering";

export const requestNumbers = defineNumbering({
  key: "requests.request",
  model: "Request",
  field: "number",
  format: "REQ/{n}/{MM}/{YYYY}",
  reset: "monthly",
  manual: "format",
});
