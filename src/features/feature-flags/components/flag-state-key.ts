import type { FlagOverview } from "../contracts/flag-pages.types";

export function flagStateKey({
  state,
  default: isOnByDefault,
}: Pick<FlagOverview, "state" | "default">) {
  if (state !== "default") {
    return `state-${state}` as const;
  }
  return isOnByDefault ? "state-default-on" : "state-default-off";
}
