import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { filterEntries } from "./entry-store";

export const PUPIL_NARROW_MS = 300;

export interface ConsoleView {
  frozen: DevtoolsEntry[] | null;
  thisPageOnly: boolean;
}

export const LIVE_VIEW: ConsoleView = { frozen: null, thisPageOnly: false };

export function entriesForView(
  live: DevtoolsEntry[],
  view: ConsoleView,
  options: { kind?: string; pathname?: string } = {},
): DevtoolsEntry[] {
  return filterEntries(view.frozen ?? live, {
    kind: options.kind,
    text: "",
    page: view.thisPageOnly ? (options.pathname ?? null) : null,
  });
}
