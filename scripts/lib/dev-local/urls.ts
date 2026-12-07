import type { Ports } from "./ports";

export function urlLines(
  ports: Ports,
  appUrl: string,
  modules: string[],
): string[] {
  const lines = [
    `App: ${appUrl}`,
    `Mailpit: http://localhost:${ports.MAILPIT_UI_PORT}`,
  ];
  return modules.includes("jobs")
    ? [...lines, `Jobs admin: ${appUrl}/admin/jobs`]
    : lines;
}
