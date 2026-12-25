// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  bytes,
  closedSource,
  describeObjectStreams,
  openSource,
  outcomeOf,
  readBytes,
  storedText,
  text,
} from "../../services/__tests__/object-stream-contract";
import { describeIfAbsentWrites } from "../../services/__tests__/if-absent-contract";
import { createInMemoryStorage } from "../in-memory-storage";

describeObjectStreams({
  label: "memory",
  open: () => createInMemoryStorage(),
  storedContentType: "text/plain",
});

describeIfAbsentWrites({
  label: "memory",
  open: () => createInMemoryStorage(),
  refusesBeforeTheEnd: true,
  letsOthersWriteMeanwhile: true,
  raceRounds: 10,
});

describe("in-memory storage streams", () => {
  it("shows a streamed key in keys only after the write has finished", async () => {
    const storage = createInMemoryStorage();
    const source = openSource();
    source.push("abc");
    const outcome = outcomeOf(
      storage.putStream("orgs/org1/exports/a.txt", source.stream, text(6)),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(storage.keys()).toEqual([]);

    source.push("def");
    source.close();
    expect(await outcome).toBe("stored");
    expect(storage.keys()).toEqual(["orgs/org1/exports/a.txt"]);
  });

  it("does not share memory with the chunks of the writer or the reader", async () => {
    const storage = createInMemoryStorage();
    const written = bytes("abcdef");
    await storage.putStream("a.txt", closedSource(written), text(6));
    written.fill(0);

    const stored = await storage.getStream("a.txt");
    const first = await stored!.body.getReader().read();
    first.value!.fill(0);

    expect(await storedText(storage, "a.txt")).toBe("abcdef");
  });

  it("reads a seeded object as an empty stream without a content type", async () => {
    const storage = createInMemoryStorage();
    storage.seed("a.txt", new Date("2026-01-01T00:00:00.000Z"));

    const stored = await storage.getStream("a.txt");

    expect(stored!.contentType).toBeUndefined();
    expect(stored!.contentLength).toBe(0);
    expect(await readBytes(stored!.body)).toEqual([]);
  });
});
