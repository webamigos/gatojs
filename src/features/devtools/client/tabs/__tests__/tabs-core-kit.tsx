import { render } from "@testing-library/react";
import { beforeEach, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { DevConsole } from "../../dev-console";
import { devtoolsEntryStore } from "../../entry-store-instance";
import {
  installConsoleEnvironment,
  seedSettings,
} from "../../__tests__/console-test-kit";

export const CURRENT_PATH = "/pl/dashboard";

export const resetStore = () => {
  devtoolsEntryStore.reset("test-epoch");
  devtoolsEntryStore.clear();
};

export const installTabEnvironment = () => {
  installConsoleEnvironment();
  beforeEach(() => {
    resetStore();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
};

let nextSeq = 1;

export const entry = (
  kind: string,
  data: unknown,
  overrides: Partial<DevtoolsEntry> = {},
): DevtoolsEntry => {
  const seq = nextSeq++;
  return {
    seq,
    at: `2026-12-11T10:00:${String(seq % 60).padStart(2, "0")}.000Z`,
    session: "s1",
    requestId: "r1",
    page: "/dashboard",
    kind,
    module: null,
    durationMs: 12.4,
    data,
    ...overrides,
  };
};

export const commandData = (overrides: Record<string, unknown> = {}) => ({
  key: "users.invite",
  module: "users",
  access: "module",
  permission: null,
  input: { email: "a@example.com" },
  confirmationPassed: true,
  serviceMode: false,
  steps: [
    { name: "run", durationMs: 12.4 },
    { name: "hook:audit.after", durationMs: 0.3 },
    { name: "commit", durationMs: 0.2 },
  ],
  success: true,
  code: null,
  error: null,
  thrown: null,
  failedAt: null,
  organizationId: "org-1",
  userId: "user-1",
  ...overrides,
});

export const mountTab = (
  tab: string,
  entries: DevtoolsEntry[],
  options: { locale?: string; settings?: Record<string, unknown> } = {},
) => {
  devtoolsEntryStore.append(entries);
  seedSettings({
    open: true,
    height: 400,
    activeTab: tab,
    ...options.settings,
  });
  return render(
    <DevConsole targetEnv="local" locale={options.locale ?? "en"} />,
  );
};
