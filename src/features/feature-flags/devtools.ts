import { defineDevtoolsTab } from "@/features/devtools/contracts/devtools-tabs";

export const devtoolsTabs = [
  defineDevtoolsTab({
    id: "feature-flags.flags",
    priority: 55,
    label: "Flags",
    labelKey: "feature-flags.devtools-tab",
    kinds: ["feature-flags.question"],
    component: () => import("./devtools-tab"),
  }),
];
