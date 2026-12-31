import type { Flag } from "./define-flag";

export const APP_STATES = ["on", "off-for-everybody"] as const;

export type AppState = (typeof APP_STATES)[number];

export function isAppState(state: string): state is AppState {
  return APP_STATES.some((known) => known === state);
}

export interface SavedValue {
  app: AppState | "default" | undefined;
  organization: boolean | undefined;
}

export type ValueSource = "off-for-everybody" | "organization" | "app" | "code";

export interface ExplainedValue {
  isOn: boolean;
  source: ValueSource;
}

export function explainValue(
  flag: Pick<Flag, "default">,
  { app, organization }: SavedValue,
): ExplainedValue {
  if (app === "off-for-everybody") {
    return { isOn: false, source: "off-for-everybody" };
  }
  if (organization !== undefined) {
    return { isOn: organization, source: "organization" };
  }
  return app === "on"
    ? { isOn: true, source: "app" }
    : { isOn: flag.default, source: "code" };
}

export function effectiveValue(
  flag: Pick<Flag, "default">,
  saved: SavedValue,
): boolean {
  return explainValue(flag, saved).isOn;
}
