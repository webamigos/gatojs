import type { ComponentType } from "react";
import { EmptyTab } from "./empty-tab";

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

export const CORE_TABS: readonly TabDefinition[] = CORE_TAB_IDS.map((id) => ({
  id,
  component: EmptyTab,
}));
