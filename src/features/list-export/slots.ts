import {
  defineContribution,
  type SlotContribution,
} from "@/shared/lib/modules/slots";

export const slots: SlotContribution[] = [
  defineContribution("app.list.actions", {
    id: "list-export.button",
    priority: 50,
    component: () => import("./components/list-slot-button"),
  }),
];
