import { describe, expect, it } from "vitest";
import { summarizeWorkers, WORKER_STALE_AFTER_MS } from "../worker-presence";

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
