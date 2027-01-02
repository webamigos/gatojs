import { defineNumbering } from "@/features/numbering/define-numbering";

export const quoteNumbering = defineNumbering({
  key: "quotes.quote",
  model: "Quote",
  field: "number",
  format: "Q/{n}/{YYYY}",
  reset: "yearly",
});
