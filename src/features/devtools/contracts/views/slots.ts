import {
  isTruncatedData,
  type DevtoolsEntry,
  type OverrideEntryData,
  type SlotEntryData,
} from "@/shared/lib/devtools/kinds";
import type { Translate } from "./translate";

export type SlotRow = {
  key: number;
  kind: "slot" | "override";
  title: string;
  slotId: string | null;
  status: string | null;
  contributions: { id: string; status: string }[];
  truncated?: true;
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

function isSlotKind(kind: string): kind is SlotRow["kind"] {
  return kind === "slot" || kind === "override";
}

function dedupeKey(entry: DevtoolsEntry): string {
  const scope =
    entry.requestId === null
      ? `page:${String(entry.page)}`
      : `request:${entry.requestId}`;
  if (isTruncatedData(entry.data)) {
    return `truncated:${entry.seq}`;
  }
  const data = entry.data as SlotEntryData & OverrideEntryData;
  const name = entry.kind === "slot" ? data.slot : data.handle;
  return `${entry.kind}:${scope}:${name}`;
}

function rowOf(entry: DevtoolsEntry, t: Translate): SlotRow | null {
  if (!isSlotKind(entry.kind)) {
    return null;
  }
  if (isTruncatedData(entry.data)) {
    return {
      key: entry.seq,
      kind: entry.kind,
      title: entry.data.preview,
      slotId: null,
      status: null,
      contributions: [],
      truncated: true,
    };
  }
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
  const latest = new Map<string, DevtoolsEntry>();
  for (const entry of entries) {
    if (!isSlotKind(entry.kind) || !isRecord(entry.data)) {
      continue;
    }
    const key = dedupeKey(entry);
    const kept = latest.get(key);
    if (kept === undefined || entry.seq > kept.seq) {
      latest.set(key, entry);
    }
  }
  const keptEntries = new Set(latest.values());
  return entries
    .filter((entry) => keptEntries.has(entry))
    .flatMap((entry) => {
      const row = rowOf(entry, t);
      return row === null ? [] : [row];
    });
}
