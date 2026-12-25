import {
  defineContribution,
  type SlotContribution,
} from "@/shared/lib/modules/slots";

export const slots: SlotContribution[] = [
  defineContribution("account.sections", {
    id: "mcp.connected-apps",
    priority: 70,
    component: () => import("./components/connections-section"),
  }),
];
