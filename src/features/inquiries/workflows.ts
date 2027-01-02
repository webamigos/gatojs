import { defineWorkflows, registered } from "@/features/workflows/register";
import { senderName } from "./contracts/inquiry-sender";
import { inquiryWorkflow } from "./inquiry-workflow";

export const workflows = defineWorkflows([
  registered({
    workflow: inquiryWorkflow,
    labelKey: "workflow-inquiry",
    event: "inquiries.status-changed",
    describe: (inquiry) => ({
      label: senderName(inquiry) ?? "–",
      href: `/inquiries/${inquiry.id}`,
    }),
  }),
]);
