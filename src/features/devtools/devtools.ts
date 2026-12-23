import { defineDevtoolsTab } from "@/features/devtools/contracts/devtools-tabs";

export const devtoolsTabs = [
  defineDevtoolsTab({
    id: "devtools.mail",
    priority: 60,
    label: "Mail",
    kinds: ["devtools.mail"],
    component: () => import("./components/mail-tab"),
  }),
  defineDevtoolsTab({
    id: "devtools.services",
    priority: 70,
    label: "Services",
    kinds: ["devtools.service-call"],
    component: () => import("./components/services-tab"),
  }),
];
