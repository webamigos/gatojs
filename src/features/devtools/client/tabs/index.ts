import type { ComponentType } from "react";
import { DatabaseTab } from "./database";
import { EmptyTab } from "./empty-tab";
import { LogsTab } from "./logs";
import { RequestsTab } from "./requests";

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

export type TabDefinition = { id: string; component: ComponentType };

const IMPLEMENTED_TABS: Partial<Record<CoreTabId, ComponentType>> = {
  database: DatabaseTab,
  requests: RequestsTab,
  logs: LogsTab,
};

export const CORE_TABS: readonly TabDefinition[] = CORE_TAB_IDS.map((id) => ({
  id,
  component: IMPLEMENTED_TABS[id] ?? EmptyTab,
}));
