import type { Flag } from "./define-flag";

export const APP_STATES = ["on", "off-for-everybody"] as const;

export type AppState = (typeof APP_STATES)[number];

export interface SavedValue {
  app: AppState | undefined;
  organization: boolean | undefined;
}

export function effectiveValue(
  flag: Pick<Flag, "default">,
  { app, organization }: SavedValue,
): boolean {
  if (app === "off-for-everybody") {
    return false;
  }
  return organization ?? (app === "on" || flag.default);
}
