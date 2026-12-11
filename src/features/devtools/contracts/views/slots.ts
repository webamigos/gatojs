import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import type { Translate } from "./translate";

export type SlotRow = {
  kind: "slot" | "override";
  title: string;
  slotId: string | null;
  status: string | null;
  contributions: { id: string; status: string }[];
};

export function slotRows(_entries: DevtoolsEntry[], _t: Translate): SlotRow[] {
  throw new Error("not implemented");
}
