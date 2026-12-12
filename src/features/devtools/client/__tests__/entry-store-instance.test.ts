import { beforeEach, describe, expect, it } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { devtoolsEntryStore } from "../entry-store-instance";

const entryAt = (seq: number): DevtoolsEntry => ({
  seq,
  at: new Date(Date.UTC(2026, 11, 11, 10, 0, 0, seq)).toISOString(),
  session: "s1",
  requestId: null,
  page: null,
  kind: "command",
  module: null,
  durationMs: null,
  data: {},
});

beforeEach(() => {
  devtoolsEntryStore.reset("t1");
  devtoolsEntryStore.clear();
});

describe("shared devtools entry store", () => {
  it("keeps 2000 entries and drops the oldest past that", () => {
    const entries = Array.from({ length: 2001 }, (_unused, index) =>
      entryAt(index + 1),
    );

    devtoolsEntryStore.append(entries);

    const kept = devtoolsEntryStore.snapshot().entries;
    expect(kept).toHaveLength(2000);
    expect(kept[0].seq).toBe(2);
    expect(kept[1999].seq).toBe(2001);
  });

  it("keeps all 2000 entries when exactly 2000 arrive", () => {
    const entries = Array.from({ length: 2000 }, (_unused, index) =>
      entryAt(index + 1),
    );

    devtoolsEntryStore.append(entries);

    expect(devtoolsEntryStore.snapshot().entries).toHaveLength(2000);
    expect(devtoolsEntryStore.snapshot().entries[0].seq).toBe(1);
  });
});
