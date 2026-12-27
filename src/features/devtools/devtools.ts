import { defineDevtoolsTab } from "@/features/devtools/contracts/devtools-tabs";

export const devtoolsTabs = [
  defineDevtoolsTab({
    id: "devtools.mail",
    priority: 60,
    label: "Mail",
    labelKey: "devtools.mail.title",
    kinds: ["devtools.mail"],
    component: () => import("./components/mail-tab"),
  }),
  defineDevtoolsTab({
    id: "devtools.services",
    priority: 70,
    label: "Services",
    labelKey: "devtools.services.title",
    kinds: ["devtools.service-call"],
    component: () => import("./components/services-tab"),
  }),
];
