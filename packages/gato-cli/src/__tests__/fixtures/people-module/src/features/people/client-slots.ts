import { defineColumnContribution } from "@/shared/lib/modules/column-slots";
import { defineContribution } from "@/shared/lib/modules/slots";

export const clientSlots = [
  defineColumnContribution("users.table.columns", {
    id: "people.contact",
    priority: 10,
    header: "column-contact",
    cell: () => import("./components/contact-cell"),
  }),
  defineContribution("users.table.row-actions", {
    id: "people.note",
    priority: 10,
    component: () => import("./components/note-action"),
  }),
];
