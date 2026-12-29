import { defineDevtoolsTab } from "@/features/devtools/contracts/devtools-tabs";

export const devtoolsTabs = [
  defineDevtoolsTab({
    id: "partners.tab",
    priority: 60,
    label: "Partners",
    labelKey: "partners.nav",
    kinds: ["partners.joined"],
    component: () => import("./components/partner-devtools-tab"),
  }),
];
