import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "jobs",
  nav: [
    {
      id: "jobs.admin",
      href: "/admin/jobs",
      labelKey: "nav",
      icon: "list-checks",
      order: 95,
    },
  ],
  routePrefixes: ["/admin/jobs"],
  adminOnly: true,
  commands: ["jobs.retry", "jobs.run-now"],
  auditActions: [
    { action: "job.retried", labelKey: "action-job-retried" },
    { action: "job.triggered", labelKey: "action-job-triggered" },
  ],
});
