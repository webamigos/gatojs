import type {
  DevtoolsEntry,
  OverrideEntryData,
  SlotEntryData,
} from "@/shared/lib/devtools/kinds";
import type { Translate } from "./translate";

export type SlotRow = {
  key: number;
  kind: "slot" | "override";
  title: string;
  slotId: string | null;
  status: string | null;
  contributions: { id: string; status: string }[];
};

function overrideStatus(data: OverrideEntryData, t: Translate): string {
  switch (data.outcome) {
    case "fallback":
      return t("fellBack");
    case "applied":
      return t("applied", { source: data.source ?? t("unknownSource") });
    case "core":
      return t("core");
  }
}

function isRecord(value: unknown): boolean {
  return typeof value === "object" && value !== null;
}

function rowOf(entry: DevtoolsEntry, t: Translate): SlotRow | null {
  if (!isRecord(entry.data)) {
    return null;
  }
  if (entry.kind === "slot") {
    const data = entry.data as SlotEntryData;
    return {
      key: entry.seq,
      kind: "slot",
      title: data.slot,
      slotId: data.slot,
      status: null,
      contributions: data.contributions.map((contribution) => ({
        id: contribution.id,
        status: contribution.rendered
          ? t("rendered")
          : t("hidden", { reason: contribution.reason ?? "" }),
      })),
    };
  }
  if (entry.kind === "override") {
    const data = entry.data as OverrideEntryData;
    return {
      key: entry.seq,
      kind: "override",
      title: data.handle,
      slotId: null,
      status: overrideStatus(data, t),
      contributions: [],
    };
  }
  return null;
}

export function slotRows(entries: DevtoolsEntry[], t: Translate): SlotRow[] {
  return entries.flatMap((entry) => {
    const row = rowOf(entry, t);
    return row === null ? [] : [row];
  });
}
