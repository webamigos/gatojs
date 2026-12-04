import { describe, expect, it, vi } from "vitest";
import type { Redis } from "ioredis";
import {
  readWorkerHeartbeats,
  summarizeWorkers,
  WORKER_STALE_AFTER_MS,
} from "../worker-presence";

const NOW = 1_000_000;

describe("summarizeWorkers", () => {
  it("stales a heartbeat after 60 000 ms", () => {
    expect(WORKER_STALE_AFTER_MS).toBe(60_000);
  });

  it("reports no worker running when there are no heartbeats", () => {
    expect(summarizeWorkers([], NOW)).toEqual({
      live: [],
      noWorkerRunning: true,
    });
  });

  it("treats a recent heartbeat as live", () => {
    expect(summarizeWorkers([{ id: "a-1", lastBeatAt: 995_000 }], NOW)).toEqual(
      {
        live: [{ id: "a-1", lastBeatAt: 995_000 }],
        noWorkerRunning: false,
      },
    );
  });

  it("treats a heartbeat exactly 60 000 ms old as still live", () => {
    expect(summarizeWorkers([{ id: "a-1", lastBeatAt: 940_000 }], NOW)).toEqual(
      {
        live: [{ id: "a-1", lastBeatAt: 940_000 }],
        noWorkerRunning: false,
      },
    );
  });

  it("treats a heartbeat 60 001 ms old as stale", () => {
    expect(summarizeWorkers([{ id: "a-1", lastBeatAt: 939_999 }], NOW)).toEqual(
      {
        live: [],
        noWorkerRunning: true,
      },
    );
  });

  it("keeps only the fresh beat when one of two is stale", () => {
    expect(
      summarizeWorkers(
        [
          { id: "old", lastBeatAt: 100_000 },
          { id: "fresh", lastBeatAt: 999_000 },
        ],
        NOW,
      ),
    ).toEqual({
      live: [{ id: "fresh", lastBeatAt: 999_000 }],
      noWorkerRunning: false,
    });
  });

  it("reports no worker running when every beat is stale", () => {
    expect(
      summarizeWorkers(
        [
          { id: "old-1", lastBeatAt: 100_000 },
          { id: "old-2", lastBeatAt: 200_000 },
        ],
        NOW,
      ),
    ).toEqual({ live: [], noWorkerRunning: true });
  });

  it("keeps a heartbeat that is slightly in the future live", () => {
    expect(
      summarizeWorkers([{ id: "skew", lastBeatAt: 1_000_500 }], NOW),
    ).toEqual({
      live: [{ id: "skew", lastBeatAt: 1_000_500 }],
      noWorkerRunning: false,
    });
  });

  it("does not mutate the heartbeats it receives", () => {
    const beats = [
      { id: "old", lastBeatAt: 100_000 },
      { id: "fresh", lastBeatAt: 999_000 },
    ];
    summarizeWorkers(beats, NOW);
    expect(beats).toEqual([
      { id: "old", lastBeatAt: 100_000 },
      { id: "fresh", lastBeatAt: 999_000 },
    ]);
  });
});

function fakeClient(
  pages: Array<[string, string[]]>,
  values: Array<string | null>,
) {
  const scan = vi.fn();
  pages.forEach((page) => scan.mockResolvedValueOnce(page));
  const mget = vi.fn().mockResolvedValue(values);
  return { client: { scan, mget } as unknown as Redis, scan, mget };
}

describe("readWorkerHeartbeats with a scripted client", () => {
  it("skips a key whose value vanished between SCAN and MGET", async () => {
    const { client } = fakeClient(
      [["0", ["p:workers:a", "p:workers:b", "p:workers:c"]]],
      ["1000", null, "3000"],
    );

    expect(await readWorkerHeartbeats(client, "p")).toEqual([
      { id: "a", lastBeatAt: 1000 },
      { id: "c", lastBeatAt: 3000 },
    ]);
  });

  it("follows the SCAN cursor until it returns to 0 and passes the cursor on", async () => {
    const { client, scan } = fakeClient(
      [
        ["17", ["p:workers:a"]],
        ["0", ["p:workers:b"]],
      ],
      ["1000", "2000"],
    );

    const beats = await readWorkerHeartbeats(client, "p");

    expect(beats).toEqual([
      { id: "a", lastBeatAt: 1000 },
      { id: "b", lastBeatAt: 2000 },
    ]);
    expect(scan).toHaveBeenCalledTimes(2);
    expect(scan.mock.calls[0]?.[0]).toBe("0");
    expect(scan.mock.calls[1]?.[0]).toBe("17");
    expect(scan.mock.calls[0]?.slice(1, 3)).toEqual(["MATCH", "p:workers:*"]);
  });

  it("reads a key that SCAN returned on two pages only once", async () => {
    const { client, mget } = fakeClient(
      [
        ["9", ["p:workers:a"]],
        ["0", ["p:workers:a"]],
      ],
      ["1000"],
    );

    expect(await readWorkerHeartbeats(client, "p")).toEqual([
      { id: "a", lastBeatAt: 1000 },
    ]);
    expect(mget).toHaveBeenCalledWith("p:workers:a");
  });

  it("returns an empty list without an MGET when SCAN finds nothing", async () => {
    const { client, mget } = fakeClient([["0", []]], []);

    expect(await readWorkerHeartbeats(client, "p")).toEqual([]);
    expect(mget).not.toHaveBeenCalled();
  });
});
