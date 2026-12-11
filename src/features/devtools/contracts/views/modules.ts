import type {
  DevtoolsSnapshot,
  ModuleSnapshot,
  SnapshotHint,
} from "../snapshot.types";
import type { Translate } from "./translate";

export type Badge = { label: string; tone: "neutral" | "warning" };

export type ModuleRow = { title: string; subtitle: string; badges: Badge[] };

export type EnvRow = { name: string; status: string };

export type HintRow = { severity: "warning"; text: string };

export function moduleRow(_module: ModuleSnapshot, _t: Translate): ModuleRow {
  throw new Error("not implemented");
}

export function envRows(_env: ModuleSnapshot["env"], _t: Translate): EnvRow[] {
  throw new Error("not implemented");
}

export function snapshotHeader(
  _snapshot: DevtoolsSnapshot,
  _t: Translate,
): string {
  throw new Error("not implemented");
}

export function providerBadges(
  _providers: DevtoolsSnapshot["providers"],
  _t: Translate,
): Badge[] {
  throw new Error("not implemented");
}

export function hintRow(_hint: SnapshotHint, _t: Translate): HintRow {
  throw new Error("not implemented");
}
