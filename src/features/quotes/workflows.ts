import { defineWorkflows, registered } from "@/features/workflows/register";
import { quoteWorkflow } from "./quote-workflow";

export const workflows = defineWorkflows([
  registered({
    workflow: quoteWorkflow,
    labelKey: "workflow-version",
    event: "quotes.status-changed",
    describe: ({ quoteId, quoteNumber }) => ({
      label: quoteNumber,
      href: `/quotes/${quoteId}`,
    }),
  }),
]);
