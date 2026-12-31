import { defineFlag } from "../define-flag";

export const aiSummary = defineFlag({
  key: "projects.ai-summary",
  label: { en: "AI summary", pl: "Podsumowanie AI" },
  default: false,
  removeBy: "2027-06-30",
});

export const pdfExport = defineFlag({
  key: "projects.pdf-export",
  label: { en: "PDF export", pl: "Eksport do PDF" },
  default: true,
  permanent: "Emergency stop of the PDF service",
});
