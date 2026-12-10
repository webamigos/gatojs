import {
  defineContribution,
  type SlotContribution,
} from "@/shared/lib/modules/slots";

export const slots: SlotContribution[] = [
  defineContribution("app.root", {
    id: "devtools.console",
    priority: 900,
    component: () => import("./components/console-slot"),
  }),
];
