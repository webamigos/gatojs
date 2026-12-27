import type { ComponentType } from "react";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import {
  failedCommandCount,
  failedRequestCount,
} from "../../contracts/views/error-counts";
import { CommandsTab } from "./commands";
import { ContextTabRoute } from "./context";
import { DatabaseTab } from "./database";
import { EmptyTab } from "./empty-tab";
import { EventsTab } from "./events";
import { LogsTab } from "./logs";
import { ModulesTab } from "./modules";
import { PermissionsTab } from "./permissions";
import { RequestsTab } from "./requests";
import { SlotsTab } from "./slots";

export const CORE_TAB_IDS = [
  "commands",
  "events",
  "context",
  "permissions",
  "database",
  "requests",
  "logs",
  "modules",
  "slots",
] as const;

export type CoreTabId = (typeof CORE_TAB_IDS)[number];

export type TabDefinition = {
  id: string;
  component: ComponentType;
  errorCount?: (entries: DevtoolsEntry[]) => number;
};

const TABS_BY_ID: Partial<Record<CoreTabId, Omit<TabDefinition, "id">>> = {
  commands: { component: CommandsTab, errorCount: failedCommandCount },
  events: { component: EventsTab },
  context: { component: ContextTabRoute },
  permissions: { component: PermissionsTab },
  database: { component: DatabaseTab },
  requests: { component: RequestsTab, errorCount: failedRequestCount },
  logs: { component: LogsTab },
  modules: { component: ModulesTab },
  slots: { component: SlotsTab },
};

export const CORE_TABS: readonly TabDefinition[] = CORE_TAB_IDS.map((id) => ({
  id,
  component: EmptyTab,
  ...TABS_BY_ID[id],
}));
