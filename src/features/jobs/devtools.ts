import { defineDevtoolsTab } from "@/features/devtools/contracts/devtools-tabs";

export const devtoolsTabs = [
  defineDevtoolsTab({
    id: "jobs.queues",
    priority: 50,
    label: "Jobs",
    kinds: ["jobs.enqueue"],
    component: () => import("./devtools-tab"),
  }),
];
